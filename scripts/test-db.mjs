// Aplica todas as migrations de supabase/migrations num Postgres em memória (PGlite)
// e testa as regras que não podem quebrar. Não conecta em nenhum banco real.
//
//   npm run test:db
//
// O ambiente do Supabase (auth, papéis anon/authenticated) é simulado com o mínimo
// que as migrations usam.
import { PGlite } from '@electric-sql/pglite';
import fs from 'fs';
import path from 'path';

const dir = path.resolve('supabase/migrations');
const db = new PGlite();
const q = (sql, params) => db.query(sql, params);
const ex = (sql) => db.exec(sql);
const one = async (sql, params) => (await q(sql, params)).rows[0];

let fails = 0;
const ok = (cond, msg) => {
  console.log((cond ? '  ok    ' : '  FALHA ') + msg);
  if (!cond) fails++;
};

// Executa como um papel do Supabase, com auth.uid() = uid. Devolve { rows } ou { err }.
async function as(role, uid, sql, params) {
  await ex(`SELECT set_config('request.jwt.claim.sub', '${uid ?? ''}', false); SELECT set_config('request.jwt.claim.role', '${role}', false); SET ROLE ${role}`);
  try {
    return { rows: (await q(sql, params)).rows };
  } catch (e) {
    return { err: e.message };
  } finally {
    await ex('RESET ROLE');
  }
}

await ex(`
  CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;
  CREATE SCHEMA auth;
  CREATE TABLE auth.users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text, raw_user_meta_data jsonb DEFAULT '{}');
  CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE
    AS $f$ SELECT nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $f$;
  CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE
    AS $f$ SELECT nullif(current_setting('request.jwt.claim.role', true), '') $f$;
  GRANT USAGE ON SCHEMA public, auth TO anon, authenticated;
  GRANT EXECUTE ON FUNCTION auth.uid(), auth.role() TO anon, authenticated;
  ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated;
`);

console.log('Migrations:');
const files = fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort();
for (const file of files) {
  const sql = fs
    .readFileSync(path.join(dir, file), 'utf8')
    .replace(/^﻿/, '')
    .replace(/create extension if not exists "uuid-ossp";/i, ''); // não usado; o PGlite não traz
  try {
    await ex(sql);
    console.log('  ok    ' + file);
  } catch (e) {
    console.log('  FALHA ' + file + ': ' + e.message);
    process.exit(1);
  }
}

// ── Dados ─────────────────────────────────────────────────────────────
const A = 'aaaaaaaa-0000-0000-0000-000000000001';
const B = 'bbbbbbbb-0000-0000-0000-000000000002';
const C = 'cccccccc-0000-0000-0000-000000000003';
await q(`INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, 'a@teste.dev', '{"org_name":"Estúdio A"}')`, [A]);
await q(`INSERT INTO auth.users (id, email) VALUES ($1, 'b@teste.dev')`, [B]);

console.log('Cadastro:');
const orgA = (await one('SELECT org_id FROM public.organization_members WHERE user_id = $1', [A]))?.org_id;
ok(orgA, 'conta nova ganha organização');
ok((await one('SELECT role FROM public.organization_members WHERE user_id = $1', [A]))?.role === 'owner', 'e é dona dela');
ok((await one('SELECT name FROM public.organizations WHERE id = $1', [orgA]))?.name === 'Estúdio A', 'com o nome informado no cadastro');

console.log('Organizações:');
let r = await as('authenticated', B, `INSERT INTO public.organization_members (org_id, user_id, role) VALUES ($1, $2, 'owner')`, [orgA, B]);
ok(r.err, 'ninguém entra sozinho na organização de outra pessoa');
r = await as('authenticated', B, `INSERT INTO public.organizations (name, slug) VALUES ('X', 'x')`);
ok(r.err, 'ninguém cria organização direto pela API');
r = await as('authenticated', A, `UPDATE public.organizations SET plan = 'enterprise' WHERE id = $1`, [orgA]);
ok(r.err, 'a dona não muda o próprio plano');
r = await as('authenticated', A, `UPDATE public.organizations SET name = 'Estúdio A2' WHERE id = $1 RETURNING name`, [orgA]);
ok(r.rows?.[0]?.name === 'Estúdio A2', 'a dona muda o nome');
r = await as('authenticated', B, `UPDATE public.organizations SET name = 'invadido' WHERE id = $1 RETURNING id`, [orgA]);
ok(!r.err && r.rows.length === 0, 'outra pessoa não muda o nome');

console.log('ensure_my_org:');
r = await as('authenticated', A, 'SELECT public.ensure_my_org() AS id');
ok(r.rows?.[0]?.id === orgA, 'devolve a organização que já existe');
await ex(`ALTER TABLE auth.users DISABLE TRIGGER on_auth_user_created`);
await q(`INSERT INTO auth.users (id, email) VALUES ($1, 'c@teste.dev')`, [C]);
await ex(`ALTER TABLE auth.users ENABLE TRIGGER on_auth_user_created`);
r = await as('authenticated', C, 'SELECT public.ensure_my_org() AS id');
const orgC = r.rows?.[0]?.id;
ok(orgC && orgC !== orgA, 'cria uma organização para quem não tem');
ok((await one('SELECT role FROM public.organization_members WHERE user_id = $1 AND org_id = $2', [C, orgC]))?.role === 'owner', 'e a pessoa vira dona');
r = await as('anon', null, 'SELECT public.ensure_my_org() AS id');
ok(r.err, 'visitante não executa');

console.log('Projetos:');
r = await as('authenticated', A, `INSERT INTO public.projects (org_id, title) VALUES ($1, 'Filme A') RETURNING id`, [orgA]);
const projA = r.rows?.[0]?.id;
ok(projA, 'membro cria projeto na própria organização');
r = await as('authenticated', B, `INSERT INTO public.projects (org_id, title) VALUES ($1, 'Intruso') RETURNING id`, [orgA]);
ok(r.err, 'não cria projeto em organização alheia');
r = await as('authenticated', B, 'SELECT id FROM public.projects');
ok(!r.err && r.rows.length === 0, 'não vê projetos de outra organização');
r = await as('authenticated', B, `INSERT INTO public.scenes (project_id, number, int_ext, location_name, time_of_day, synopsis, pages) VALUES ($1, '1', 'INT', 'Casa', 'DIA', 'x', 8) RETURNING id`, [projA]);
ok(r.err, 'não cria cena em projeto alheio');
r = await as('anon', null, 'SELECT id FROM public.projects');
ok(!r.err && r.rows.length === 0, 'visitante não vê projetos');

console.log('Reordenar dias:');
const day = async (n) => (await as('authenticated', A, `INSERT INTO public.shooting_days (project_id, day_number, date) VALUES ($1, $2, current_date + $2::int) RETURNING id`, [projA, n])).rows[0].id;
const d1 = await day(1);
const d2 = await day(2);
const d3 = await day(3);
r = await as('authenticated', A, 'SELECT public.reorder_shooting_days($1, $2)', [projA, [d3, d1, d2]]);
ok(!r.err, 'reordena sem esbarrar no unique' + (r.err ? ': ' + r.err : ''));
const order = (await q('SELECT id FROM public.shooting_days WHERE project_id = $1 ORDER BY day_number', [projA])).rows.map((x) => x.id);
ok(JSON.stringify(order) === JSON.stringify([d3, d1, d2]), 'na ordem pedida');
r = await as('authenticated', A, 'SELECT public.reorder_shooting_days($1, $2)', [projA, [d1, d1, d2]]);
ok(r.err, 'recusa lista com dia repetido');
r = await as('authenticated', A, 'SELECT public.reorder_shooting_days($1, $2)', [projA, [d1, d2]]);
ok(r.err, 'recusa lista incompleta');
r = await as('authenticated', B, 'SELECT public.reorder_shooting_days($1, $2)', [projA, [d1, d2, d3]]);
ok(r.err, 'quem não é membro não reordena');

console.log('Perfil do criador:');
r = await as('authenticated', A, `INSERT INTO public.creator_profiles (niche, platforms) VALUES ('treino em casa', '{reels,tiktok}') RETURNING user_id`);
ok(r.rows?.[0]?.user_id === A, 'criador cria o próprio perfil');
r = await as('authenticated', B, `INSERT INTO public.creator_profiles (user_id, niche) VALUES ($1, 'invasão')`, [A]);
ok(r.err, 'ninguém cria perfil no nome de outra pessoa');
r = await as('authenticated', B, 'SELECT * FROM public.creator_profiles');
ok(!r.err && r.rows.length === 0, 'ninguém lê o perfil de outra pessoa');
r = await as('authenticated', A, `UPDATE public.creator_profiles SET platforms = '{orkut}'`);
ok(r.err, 'plataforma fora da lista é recusada');

console.log('Vídeos e ideias:');
r = await as('authenticated', A, `INSERT INTO public.videos (objective, platform, duration_s, resources) VALUES ('crescer', 'reels', 30, '{sozinho,em_casa}') RETURNING id, stage`);
const vidA = r.rows?.[0]?.id;
ok(vidA && r.rows[0].stage === 'ideia', 'vídeo nasce na etapa ideia');
r = await as('authenticated', B, 'SELECT id FROM public.videos');
ok(!r.err && r.rows.length === 0, 'ninguém vê o vídeo de outra pessoa');
r = await as('authenticated', B, `UPDATE public.videos SET title = 'invadido' WHERE id = $1 RETURNING id`, [vidA]);
ok(!r.err && r.rows.length === 0, 'ninguém edita o vídeo de outra pessoa');
r = await as('authenticated', B, `INSERT INTO public.videos (owner_id) VALUES ($1)`, [A]);
ok(r.err, 'ninguém cria vídeo no nome de outra pessoa');
r = await as('authenticated', A, `UPDATE public.videos SET script_reading = $2::jsonb WHERE id = $1 RETURNING script_reading->>'tone' AS tone`, [vidA, JSON.stringify({ tone: 'humor', items: [] })]);
ok(!r.err && r.rows[0]?.tone === 'humor', 'dono guarda a leitura do roteiro colado' + (r.err ? ': ' + r.err : ''));
r = await as('authenticated', A, `UPDATE public.videos SET script_reading = '["lista"]'::jsonb WHERE id = $1`, [vidA]);
ok(r.err, 'leitura do roteiro precisa ser um objeto');

const idea = async (uid, title, extra = '') =>
  as('authenticated', uid, `INSERT INTO public.video_ideas (video_id, title, hook, format_slug ${extra ? ', chosen' : ''}) VALUES ($1, $2, 'Gancho', 'tres-erros' ${extra ? ', ' + extra : ''}) RETURNING id`, [vidA, title]);
r = await idea(A, 'Ideia 1');
const idea1 = r.rows?.[0]?.id;
const idea2 = (await idea(A, 'Ideia 2')).rows?.[0]?.id;
ok(idea1 && idea2, 'dono guarda ideias no vídeo');
r = await idea(B, 'Intrusa');
ok(r.err, 'ninguém guarda ideia no vídeo de outra pessoa');
r = await idea(A, 'Já escolhida', 'true');
ok(r.err, 'ideia não nasce escolhida (só pelo choose_idea)');
r = await as('authenticated', B, 'SELECT id FROM public.video_ideas');
ok(!r.err && r.rows.length === 0, 'ninguém vê as ideias de outra pessoa');
r = await as('anon', null, 'SELECT id FROM public.video_ideas');
ok(!r.err && r.rows.length === 0, 'visitante não vê ideias');

r = await as('authenticated', B, 'SELECT public.choose_idea($1)', [idea1]);
ok(r.err, 'ninguém escolhe ideia do vídeo de outra pessoa');
r = await as('authenticated', A, 'SELECT public.choose_idea($1)', [idea1]);
ok(!r.err, 'dono escolhe uma ideia' + (r.err ? ': ' + r.err : ''));
let v = await one('SELECT title, hook, format_slug, stage FROM public.videos WHERE id = $1', [vidA]);
ok(v.title === 'Ideia 1' && v.hook === 'Gancho' && v.format_slug === 'tres-erros' && v.stage === 'roteiro', 'o vídeo recebe a ideia e avança para o roteiro');
r = await as('authenticated', A, 'SELECT public.choose_idea($1)', [idea2]);
const chosen = (await q('SELECT id FROM public.video_ideas WHERE video_id = $1 AND chosen', [vidA])).rows.map((x) => x.id);
ok(!r.err && chosen.length === 1 && chosen[0] === idea2, 'trocar de ideia deixa só uma escolhida');

console.log('Roteiro:');
const blocos = JSON.stringify([
  { kind: 'gancho', speech: 'Você erra isso.', on_screen: '3 ERROS', heading: 'INT. ACADEMIA – DIA' },
  { kind: 'conteudo', label: 'Erro 1', speech: 'Primeiro erro.', action: 'Mostra o agachamento', same_scene: true },
  { kind: 'chamada', speech: 'Segue para mais.' },
]);
r = await as('authenticated', A, 'SELECT id, position, kind, label FROM public.replace_script($1, $2::jsonb) ORDER BY position', [vidA, blocos]);
ok(!r.err && r.rows.length === 3 && r.rows.map((x) => x.kind).join() === 'gancho,conteudo,chamada', 'dono grava o roteiro em blocos, na ordem' + (r.err ? ': ' + r.err : ''));
ok(r.rows?.[1]?.label === 'Erro 1' && r.rows?.[0]?.label === null, 'rótulo opcional por bloco');
{
  const cab = (await q('SELECT heading FROM public.script_blocks WHERE video_id = $1 ORDER BY position', [vidA])).rows.map((x) => x.heading);
  ok(cab[0] === 'INT. ACADEMIA – DIA' && cab[1] === null, 'o rascunho guarda o cabeçalho de cada cena, e cena sem cabeçalho fica vazia');
  const cont = (await q('SELECT same_scene FROM public.script_blocks WHERE video_id = $1 ORDER BY position', [vidA])).rows.map((x) => x.same_scene);
  ok(cont.join() === 'false,true,false', 'o rascunho guarda se a parte continua a cena anterior');
}
const bloco1 = r.rows?.[0]?.id;
r = await as('authenticated', A, 'SELECT id FROM public.replace_script($1, $2::jsonb)', [vidA, JSON.stringify([{ kind: 'gancho', speech: 'Novo' }])]);
const total = (await one('SELECT count(*)::int AS n FROM public.script_blocks WHERE video_id = $1', [vidA])).n;
ok(!r.err && total === 1, 'um rascunho novo substitui o anterior inteiro');
r = await as('authenticated', A, 'SELECT id FROM public.replace_script($1, $2::jsonb)', [vidA, JSON.stringify([{ kind: 'gancho' }, { kind: 'monologo' }])]);
const depois = (await one('SELECT count(*)::int AS n FROM public.script_blocks WHERE video_id = $1', [vidA])).n;
ok(r.err && depois === 1, 'bloco inválido cancela tudo e mantém o roteiro anterior');
r = await as('authenticated', A, 'SELECT public.replace_script($1, $2::jsonb)', [vidA, '[]']);
ok(r.err, 'roteiro vazio é recusado');
r = await as('authenticated', B, 'SELECT public.replace_script($1, $2::jsonb)', [vidA, blocos]);
ok(r.err, 'ninguém grava roteiro no vídeo de outra pessoa');
r = await as('authenticated', B, 'SELECT id FROM public.script_blocks');
ok(!r.err && r.rows.length === 0, 'ninguém lê o roteiro de outra pessoa');
const atual = (await one('SELECT id FROM public.script_blocks WHERE video_id = $1', [vidA])).id;
r = await as('authenticated', B, `UPDATE public.script_blocks SET speech = 'invadido' WHERE id = $1 RETURNING id`, [atual]);
ok(!r.err && r.rows.length === 0, 'ninguém edita o roteiro de outra pessoa');
r = await as('authenticated', A, `UPDATE public.script_blocks SET speech = 'Editado à mão' WHERE id = $1 RETURNING speech`, [atual]);
ok(r.rows?.[0]?.speech === 'Editado à mão', 'dono edita um bloco');
r = await as('authenticated', A, `UPDATE public.script_blocks SET speech = repeat('a', 1501) WHERE id = $1`, [atual]);
ok(r.err, 'fala com mais de 1500 caracteres é recusada');
ok(bloco1 !== atual, 'blocos do rascunho antigo não ficam para trás');

console.log('Planos:');
const blocosA = (await as('authenticated', A, 'SELECT id FROM public.replace_script($1, $2::jsonb) ORDER BY position', [vidA, blocos])).rows.map((x) => x.id);
const plano = (blockId, extra = {}) => ({ block_id: blockId, framing: 'close', angle: 'altura_olhos', movement: 'parado', description: 'Rosto', location: 'Sala', ...extra });
r = await as('authenticated', A, 'SELECT id, position, orientation FROM public.replace_shots($1, $2::jsonb) ORDER BY position', [
  vidA,
  JSON.stringify([plano(blocosA[0]), plano(blocosA[1], { framing: 'aberto', location: 'Quarto' }), plano(blocosA[2], { orientation: 'horizontal' })]),
]);
ok(!r.err && r.rows.length === 3 && r.rows[0].orientation === 'vertical' && r.rows[2].orientation === 'horizontal', 'dono grava a decupagem' + (r.err ? ': ' + r.err : ''));
const planos = r.rows.map((x) => x.id);
r = await as('authenticated', A, 'SELECT public.replace_shots($1, $2::jsonb)', [vidA, JSON.stringify([plano(blocosA[0], { framing: 'super_close' })])]);
ok(r.err && (await one('SELECT count(*)::int AS n FROM public.shots WHERE video_id = $1', [vidA])).n === 3, 'enquadramento inválido cancela tudo e mantém a decupagem anterior');

const vidB = (await as('authenticated', B, `INSERT INTO public.videos (objective) VALUES ('crescer') RETURNING id`)).rows[0].id;
const blocoB = (await as('authenticated', B, 'SELECT id FROM public.replace_script($1, $2::jsonb)', [vidB, blocos])).rows[0].id;
r = await as('authenticated', A, 'SELECT public.replace_shots($1, $2::jsonb)', [vidA, JSON.stringify([plano(blocoB)])]);
ok(r.err, 'plano não pode apontar para bloco de outro vídeo');
r = await as('authenticated', B, 'SELECT public.replace_shots($1, $2::jsonb)', [vidA, JSON.stringify([plano(blocosA[0])])]);
ok(r.err, 'ninguém grava planos no vídeo de outra pessoa');
r = await as('authenticated', B, 'SELECT id FROM public.shots');
ok(!r.err && r.rows.length === 0, 'ninguém lê os planos de outra pessoa');
r = await as('authenticated', B, `UPDATE public.shots SET recorded = true WHERE id = $1 RETURNING id`, [planos[0]]);
ok(!r.err && r.rows.length === 0, 'ninguém marca plano de outra pessoa');

r = await as('authenticated', A, 'SELECT public.set_shoot_order($1, $2)', [vidA, [planos[1], planos[0], planos[2]]]);
const ordem = (await q('SELECT id FROM public.shots WHERE video_id = $1 ORDER BY shoot_order', [vidA])).rows.map((x) => x.id);
ok(!r.err && JSON.stringify(ordem) === JSON.stringify([planos[1], planos[0], planos[2]]), 'grava a ordem de gravação' + (r.err ? ': ' + r.err : ''));
r = await as('authenticated', A, 'SELECT public.set_shoot_order($1, $2)', [vidA, [planos[0], planos[0], planos[1]]]);
ok(r.err, 'ordem com plano repetido é recusada');
r = await as('authenticated', B, 'SELECT public.set_shoot_order($1, $2)', [vidA, planos]);
ok(r.err, 'ninguém mexe na ordem de outra pessoa');

console.log('Modo set:');
r = await as('authenticated', A, `UPDATE public.shots SET recorded = true, takes = takes + 1, good_take = true WHERE id = $1 RETURNING takes, good_take, recorded`, [planos[0]]);
ok(r.rows?.[0]?.takes === 1 && r.rows[0].good_take && r.rows[0].recorded, 'dono marca take gravado e take bom');
r = await as('authenticated', A, `UPDATE public.shots SET takes = 100 WHERE id = $1`, [planos[0]]);
ok(r.err, 'mais de 99 takes é recusado');
r = await as('authenticated', B, `UPDATE public.shots SET good_take = false WHERE id = $1 RETURNING id`, [planos[0]]);
ok(!r.err && r.rows.length === 0, 'ninguém mexe nos takes de outra pessoa');

console.log('Pessoas e link sem login:');
const pessoa = async (uid, name, role) =>
  as('authenticated', uid, `INSERT INTO public.video_people (video_id, name, role) VALUES ($1, $2, $3) RETURNING id, share_token`, [vidA, name, role]);
const eu = (await pessoa(A, 'Ana', 'eu')).rows[0];
r = await pessoa(A, 'Ana de novo', 'eu');
ok(r.err, 'só existe um "eu" por vídeo');
const ator = (await pessoa(A, 'Bruno', 'ator')).rows[0];
const filma = (await pessoa(A, 'Carla', 'filma')).rows[0];
ok(ator?.share_token && filma?.share_token, 'dono adiciona ator e quem filma, cada um com seu código');
r = await pessoa(B, 'Intruso', 'ator');
ok(r.err, 'ninguém adiciona pessoa no vídeo de outra pessoa');
r = await as('authenticated', B, 'SELECT id FROM public.video_people');
ok(!r.err && r.rows.length === 0, 'ninguém vê as pessoas do vídeo de outra pessoa');
r = await as('anon', null, 'SELECT id FROM public.video_people');
ok(r.err || r.rows.length === 0, 'visitante não lê a tabela de pessoas');

await as('authenticated', A, `UPDATE public.script_blocks SET person_id = $1 WHERE id = $2`, [ator.id, blocosA[1]]);
await as('authenticated', A, `UPDATE public.script_blocks SET person_id = $1 WHERE id = $2`, [eu.id, blocosA[0]]);
r = await as('authenticated', B, 'SELECT id FROM public.video_people WHERE video_id = $1', [vidB]);
const pessoaB = (await as('authenticated', B, `INSERT INTO public.video_people (video_id, name, role) VALUES ($1, 'Outro', 'ator') RETURNING id`, [vidB])).rows[0];
r = await as('authenticated', A, `UPDATE public.script_blocks SET person_id = $1 WHERE id = $2`, [pessoaB.id, blocosA[2]]);
ok(r.err, 'bloco não pode apontar para pessoa de outro vídeo');

r = await as('anon', null, 'SELECT public.shared_part($1) AS p', [ator.share_token]);
const parteAtor = r.rows?.[0]?.p;
ok(parteAtor?.person?.name === 'Bruno' && parteAtor.blocks.length === 3 && parteAtor.blocks.filter((b) => b.mine).length === 1, 'o ator vê o roteiro inteiro, com a parte dele marcada' + (r.err ? ': ' + r.err : ''));
ok(parteAtor?.blocks?.find((b) => b.mine)?.cue === 'Você erra isso.', 'com a última fala da parte anterior, como deixa');
ok(parteAtor?.shots?.length === 3 && parteAtor.shots.filter((s) => s.mine).length === 1 && parteAtor.shots.every((s) => typeof s.recorded === 'boolean' && typeof s.number === 'number'), 'e a lista de planos com o estado, marcando os dele');
ok((await one('SELECT roles FROM public.video_people WHERE id = $1', [ator.id]))?.roles?.join() === 'ator', 'quem chega só com o papel principal ganha a lista de papéis');
await as('authenticated', A, `UPDATE public.script_blocks SET speech = 'Bruno: segue aí que tem mais' WHERE id = $1`, [blocosA[2]]);
r = await as('anon', null, 'SELECT public.shared_part($1) AS p', [ator.share_token]);
ok(r.rows?.[0]?.p?.blocks?.filter((b) => b.mine).length === 2, 'a parte em que tem fala com o nome dele também é dele');
r = await as('authenticated', A, `INSERT INTO public.video_people (video_id, name, role, roles) VALUES ($1, 'Duda', 'ator', '{ator,filma}') RETURNING share_token`, [vidA]);
r = await as('anon', null, 'SELECT public.shared_part($1) AS p', [r.rows?.[0]?.share_token]);
ok(r.rows?.[0]?.p?.person?.roles?.join() === 'ator,filma' && r.rows[0].p.blocks.length === 3, 'quem atua e filma vê o roteiro inteiro e os dois papéis');
r = await as('authenticated', A, `INSERT INTO public.video_people (video_id, name, role, roles) VALUES ($1, 'Eva', 'ator', '{diretor}')`, [vidA]);
ok(r.err, 'papel fora da lista é recusado');
r = await as('anon', null, 'SELECT public.shared_part($1) AS p', [filma.share_token]);
const parteFilma = r.rows?.[0]?.p;
ok(parteFilma?.blocks.length === 3 && parteFilma.shots.length === 3, 'quem filma vê o roteiro e os planos');
ok(!JSON.stringify(parteFilma).includes(A) && !JSON.stringify(parteFilma).includes('share_token'), 'o link não expõe ids de conta nem códigos');
r = await as('anon', null, 'SELECT public.shared_part($1) AS p', [eu.share_token]);
ok(r.rows?.[0]?.p === null, 'o código do "eu" não abre nada');
r = await as('anon', null, 'SELECT public.shared_part(gen_random_uuid()) AS p');
ok(r.rows?.[0]?.p === null, 'código inventado não abre nada');

console.log('Quem está no plano:');
const planosAgora = (await q('SELECT id FROM public.shots WHERE video_id = $1 ORDER BY position', [vidA])).rows.map((x) => x.id);
const gil = (await pessoa(A, 'Gil Souza', 'ator')).rows[0];
r = await as('authenticated', A, 'UPDATE public.shots SET person_ids = $1 WHERE id = $2 RETURNING person_ids', [[gil.id, eu.id], planosAgora[0]]);
ok(r.rows?.[0]?.person_ids?.length === 2, 'dono marca quem está no plano' + (r.err ? ': ' + r.err : ''));
r = await as('authenticated', B, 'UPDATE public.shots SET person_ids = $1 WHERE id = $2 RETURNING id', [[gil.id], planosAgora[1]]);
ok(!r.err && r.rows.length === 0, 'ninguém marca gente no plano de outra pessoa');
r = await as('anon', null, 'SELECT public.shared_part($1) AS p', [gil.share_token]);
const parteGil = r.rows?.[0]?.p;
ok(parteGil?.shots?.filter((s) => s.mine).length === 1 && parteGil.blocks.every((b) => !b.mine), 'o plano marcado diz que a pessoa aparece, mesmo sem fala' + (r.err ? ': ' + r.err : ''));
ok(parteGil?.blocks?.filter((b) => b.in_scene).length === 1, 'e o roteiro marca a cena desse plano como dela');
ok(parteGil?.shots?.find((s) => s.mine)?.people?.join() === 'Ana,Gil', 'o link mostra só o primeiro nome de quem está no plano');
ok(!JSON.stringify(parteGil).includes(gil.id) && !JSON.stringify(parteGil).includes(eu.id), 'o link não expõe ids das pessoas');
const falaAntes = (await one('SELECT speech FROM public.script_blocks WHERE id = $1', [blocosA[0]])).speech;
await as('authenticated', A, `UPDATE public.script_blocks SET speech = 'Bruno: agora eu' WHERE id = $1`, [blocosA[0]]);
r = await as('anon', null, 'SELECT public.shared_part($1) AS p', [ator.share_token]);
const noPrimeiro = r.rows?.[0]?.p?.shots?.find((s) => s.block === 1);
ok(noPrimeiro?.mine === false, 'com gente marcada, quem só fala na cena não aparece nesse plano');
ok(r.rows?.[0]?.p?.shots?.find((s) => s.block === 3)?.mine === true, 'plano sem ninguém marcado continua seguindo quem fala na cena');
await as('authenticated', A, 'UPDATE public.script_blocks SET speech = $1 WHERE id = $2', [falaAntes, blocosA[0]]);
r = await as('authenticated', A, 'DELETE FROM public.video_people WHERE id = $1 RETURNING id', [gil.id]);
ok(r.rows?.length === 1 && (await one('SELECT person_ids FROM public.shots WHERE id = $1', [planosAgora[0]]))?.person_ids?.join() === eu.id, 'quem sai do vídeo sai dos planos' + (r.err ? ': ' + r.err : ''));
await as('authenticated', A, 'UPDATE public.shots SET person_ids = $1 WHERE id = $2', [[], planosAgora[0]]);
const salvos = (await q('SELECT block_id, framing, angle, movement, orientation, description, location, wardrobe, why, recorded, good_take, takes, shoot_order FROM public.shots WHERE video_id = $1 ORDER BY position', [vidA])).rows;
r = await as('authenticated', A, 'SELECT person_ids FROM public.replace_shots($1, $2::jsonb) ORDER BY position', [vidA, JSON.stringify([plano(blocosA[0], { person_ids: [eu.id, pessoaB.id] }), plano(blocosA[1])])]);
ok(r.rows?.[0]?.person_ids?.join() === eu.id && r.rows?.[1]?.person_ids?.length === 0, 'a decupagem guarda só gente deste vídeo' + (r.err ? ': ' + r.err : ''));
await q('DELETE FROM public.shots WHERE video_id = $1', [vidA]);
for (const [i, s] of salvos.entries()) {
  await q('INSERT INTO public.shots (id, video_id, block_id, position, framing, angle, movement, orientation, description, location, wardrobe, why, recorded, good_take, takes, shoot_order) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)', [planosAgora[i], vidA, s.block_id, i, s.framing, s.angle, s.movement, s.orientation, s.description, s.location, s.wardrobe, s.why, s.recorded, s.good_take, s.takes, s.shoot_order]);
}

console.log('Quem cria o vídeo também tem funções:');
r = await as('authenticated', A, 'SELECT roles FROM public.video_people WHERE id = $1', [eu.id]);
ok(r.rows?.[0]?.roles?.join() === 'ator', 'quem cria começa aparecendo' + (r.err ? ': ' + r.err : ''));
await as('authenticated', A, 'UPDATE public.shots SET person_ids = $1 WHERE id = $2', [[eu.id], planosAgora[0]]);
r = await as('authenticated', A, `UPDATE public.video_people SET roles = '{filma}' WHERE id = $1 RETURNING roles, role`, [eu.id]);
ok(!r.err && r.rows?.[0]?.roles?.join() === 'filma' && r.rows[0].role === 'eu', 'quem cria pode só filmar, e continua sendo quem cria' + (r.err ? ': ' + r.err : ''));
ok((await one('SELECT person_ids FROM public.shots WHERE id = $1', [planosAgora[0]]))?.person_ids?.length === 0, 'quem deixa de aparecer sai dos planos');
r = await as('authenticated', A, `UPDATE public.video_people SET roles = '{}' WHERE id = $1 RETURNING roles`, [eu.id]);
ok(!r.err && r.rows?.[0]?.roles?.length === 0, 'quem cria pode não ter função nenhuma: só escreve');
r = await as('authenticated', A, `UPDATE public.video_people SET roles = '{diretor}' WHERE id = $1`, [eu.id]);
ok(r.err, 'função fora da lista continua recusada');
r = await as('authenticated', B, `UPDATE public.video_people SET roles = '{ator}' WHERE id = $1 RETURNING id`, [eu.id]);
ok(!r.err && r.rows.length === 0, 'ninguém mexe nas funções de quem cria em outro vídeo');
r = await as('authenticated', A, `UPDATE public.video_people SET roles = '{}' WHERE id = $1 RETURNING roles`, [ator.id]);
ok(r.rows?.[0]?.roles?.join() === 'ator', 'convidado continua precisando de uma função');
await as('authenticated', A, `UPDATE public.video_people SET roles = '{ator}' WHERE id = $1`, [eu.id]);

r = await as('anon', null, 'SELECT public.confirm_presence($1) AS ok', [ator.share_token]);
ok(r.rows?.[0]?.ok === true, 'a pessoa confirma presença pelo link');
r = await as('authenticated', A, `UPDATE public.video_people SET confirmed_at = now() WHERE id = $1`, [filma.id]);
ok(r.err, 'o dono não confirma no lugar da pessoa');
r = await as('authenticated', A, `UPDATE public.video_people SET share_token = gen_random_uuid() WHERE id = $1`, [filma.id]);
ok(r.err, 'o dono não troca o código à mão');

r = await as('anon', null, `SELECT public.accept_image_use($1, 'Bruno Souza', 'imagem-v1') AS ok`, [ator.share_token]);
ok(r.err, 'sem o nome de quem convidou, o termo não pode ser aceito');
ok(parteAtor.creator === null, 'o link avisa que falta o nome de quem convidou');
await as('authenticated', A, `UPDATE public.creator_profiles SET display_name = 'Ana Lima'`);
r = await as('anon', null, `SELECT public.accept_image_use($1, 'Bruno Souza', 'imagem-v1') AS ok`, [ator.share_token]);
ok(r.rows?.[0]?.ok === true, 'a pessoa aceita o uso de imagem pelo link');
ok((await one('SELECT creator_name FROM public.image_consents WHERE person_id = $1', [ator.id]))?.creator_name === 'Ana Lima', 'o aceite guarda o nome de quem recebeu a autorização');
{
  // O mesmo texto de consentText (src/lib/pessoas.ts, testado em tests/pessoas.test.ts).
  const aceite = await one('SELECT accepted_text, video_title FROM public.image_consents WHERE person_id = $1', [ator.id]);
  const esperado = [
    `Autorizo Ana Lima a usar, sem cobrar nada, a minha imagem e a minha voz gravadas para o vídeo “${aceite?.video_title}”.`,
    'O vídeo pode ser publicado em redes sociais e plataformas de vídeo, inteiro ou em trechos, inclusive em divulgação do próprio vídeo.',
    'Posso pedir a qualquer momento para não aparecer em publicações novas. O que já foi publicado antes do pedido pode continuar no ar.',
    'Declaro que tenho 18 anos ou mais.',
  ].join('\n');
  ok(aceite?.accepted_text === esperado, 'o aceite guarda o texto exato que a pessoa autorizou');
  r = await as('authenticated', A, `UPDATE public.image_consents SET accepted_text = 'outro' WHERE person_id = $1 RETURNING id`, [ator.id]);
  ok(r.err || r.rows.length === 0, 'ninguém troca o texto aceito');
}
await as('anon', null, `SELECT public.accept_image_use($1, 'Bruno Souza', 'imagem-v1')`, [ator.share_token]);
ok((await one('SELECT count(*)::int AS n FROM public.image_consents WHERE person_id = $1', [ator.id])).n === 1, 'aceitar de novo não duplica');
r = await as('anon', null, `SELECT public.accept_image_use($1, 'Bruno', 'qualquer')`, [ator.share_token]);
ok(r.err, 'versão de termo inválida é recusada');
r = await as('authenticated', A, 'SELECT accepted_name, video_title FROM public.image_consents');
ok(r.rows?.length === 1 && r.rows[0].accepted_name === 'Bruno Souza', 'o dono vê o aceite');
r = await as('authenticated', B, 'SELECT id FROM public.image_consents');
ok(!r.err && r.rows.length === 0, 'ninguém vê os aceites de outra pessoa');
r = await as('anon', null, 'SELECT id FROM public.image_consents');
ok(r.err || r.rows.length === 0, 'visitante não lê os aceites');
r = await as('authenticated', A, `INSERT INTO public.image_consents (owner_id, video_title, accepted_name, text_version) VALUES ($1, 'x', 'Falso Nome', 'imagem-v1')`, [A]);
ok(r.err, 'o dono não cria aceite falso');
r = await as('authenticated', A, 'DELETE FROM public.image_consents RETURNING id');
ok(!r.err && r.rows.length === 0, 'aceite não é apagado');

await as('authenticated', A, `UPDATE public.video_people SET share_enabled = false WHERE id = $1`, [filma.id]);
r = await as('anon', null, 'SELECT public.shared_part($1) AS p', [filma.share_token]);
ok(r.rows?.[0]?.p === null, 'link desligado não abre mais');
r = await as('anon', null, 'SELECT public.confirm_presence($1) AS ok', [filma.share_token]);
ok(r.rows?.[0]?.ok === false, 'link desligado não confirma presença');

await as('authenticated', A, 'DELETE FROM public.video_people WHERE id = $1', [ator.id]);
ok((await one('SELECT count(*)::int AS n FROM public.image_consents WHERE accepted_name = $1', ['Bruno Souza'])).n === 1, 'tirar a pessoa do vídeo mantém o aceite');

await as('authenticated', A, 'SELECT id FROM public.replace_script($1, $2::jsonb)', [vidA, JSON.stringify([{ kind: 'gancho', speech: 'Novo roteiro' }])]);
ok((await one('SELECT count(*)::int AS n FROM public.shots WHERE video_id = $1', [vidA])).n === 0, 'roteiro novo apaga os planos dos blocos antigos');

console.log('Lugares:');
r = await as('authenticated', A, `UPDATE public.videos SET resources = '{com_alguem,outro_lugar}' WHERE id = $1 RETURNING resources`, [vidA]);
ok(r.rows?.[0]?.resources?.includes('outro_lugar'), 'dá para gravar em outro lugar' + (r.err ? ': ' + r.err : ''));
r = await as('authenticated', A, `UPDATE public.videos SET resources = '{marte}' WHERE id = $1`, [vidA]);
ok(r.err, 'lugar fora da lista continua recusado');

console.log('Convites na conta:');
const convite = (await pessoa(A, 'Bia', 'ator')).rows[0].share_token;
const estado = async (role, uid) => (await as(role, uid, 'SELECT public.invite_state($1) AS s', [convite])).rows?.[0]?.s;
const salvar = async (uid) => as('authenticated', uid, 'SELECT public.claim_invite($1) AS s', [convite]);
const convitesDe = async (uid) => (await as('authenticated', uid, 'SELECT * FROM public.my_invites()')).rows ?? [];
ok((await estado('anon', null)) === 'anon', 'quem não entrou vê o convite como visitante');
ok((await estado('authenticated', B)) === 'free' && (await estado('authenticated', A)) === 'owner', 'quem entrou pode salvar, e o dono é reconhecido');
ok((await convitesDe(B)).length === 0, 'abrir o link não salva nada');
r = await as('anon', null, 'SELECT public.claim_invite($1)', [convite]);
ok(r.err, 'visitante não salva');
r = await salvar(A);
ok(r.rows?.[0]?.s === 'owner' && (await convitesDe(A)).length === 0, 'o dono não salva o próprio convite');
r = await salvar(B);
ok(r.rows?.[0]?.s === 'mine', 'a pessoa salva o convite na conta' + (r.err ? ': ' + r.err : ''));
ok((await salvar(B)).rows?.[0]?.s === 'mine', 'salvar de novo não muda nada');
r = await salvar(C);
ok(r.rows?.[0]?.s === 'taken' && (await estado('authenticated', C)) === 'taken' && (await convitesDe(C)).length === 0, 'cada convite fica em uma conta só');
const salvo = (await convitesDe(B))[0];
ok(salvo?.token === convite && typeof salvo.stage === 'string' && 'updated_at' in salvo, 'o vídeo aparece na lista de quem salvou' );
ok(!JSON.stringify(salvo).includes(A) && !('owner_id' in salvo) && !('hook' in salvo), 'a lista traz só o que aparece no cartão');
r = await as('authenticated', B, 'SELECT id FROM public.videos WHERE id = $1', [vidA]);
ok(!r.err && r.rows.length === 0, 'salvar não libera a leitura do vídeo');
r = await as('authenticated', B, `UPDATE public.videos SET title = 'invadido' WHERE id = $1 RETURNING id`, [vidA]);
ok(!r.err && r.rows.length === 0, 'nem a edição do vídeo');
r = await as('authenticated', B, 'UPDATE public.video_people SET claimed_by = $1 WHERE share_token = $2', [C, convite]);
ok(r.err, 'o convidado não passa o convite para outra conta direto');
r = await as('authenticated', A, 'UPDATE public.video_people SET claimed_by = $1 WHERE share_token = $2', [C, convite]);
ok(r.err, 'o dono não troca a conta que salvou');
r = await as('authenticated', A, `INSERT INTO public.video_people (video_id, name, role, claimed_by) VALUES ($1, 'Forçado', 'ator', $2)`, [vidA, C]);
ok(r.err, 'o dono não coloca o convite na conta de ninguém');
r = await as('authenticated', A, 'SELECT * FROM public.invite_claims($1)', [vidA]);
ok(r.rows?.length === 1 && r.rows[0].name === 'Conta sem nome' && !JSON.stringify(r.rows).includes('@'), 'o dono vê qual conta salvou, sem o e-mail' + (r.err ? ': ' + r.err : ''));
await as('authenticated', B, `INSERT INTO public.creator_profiles (display_name) VALUES ('Bia Costa') ON CONFLICT (user_id) DO UPDATE SET display_name = excluded.display_name`);
r = await as('authenticated', A, 'SELECT * FROM public.invite_claims($1)', [vidA]);
ok(r.rows?.[0]?.name === 'Bia Costa', 'pelo nome da conta');
r = await as('authenticated', B, 'SELECT * FROM public.invite_claims($1)', [vidA]);
ok(!r.err && r.rows.length === 0, 'quem não é dono não vê isso');
r = await as('anon', null, 'SELECT * FROM public.invite_claims($1)', [vidA]);
ok(r.err, 'nem visitante');
await as('authenticated', A, 'UPDATE public.video_people SET share_enabled = false WHERE share_token = $1', [convite]);
ok((await convitesDe(B)).length === 0 && (await estado('authenticated', B)) === null && (await salvar(C)).rows?.[0]?.s === null, 'link desligado some da lista e não salva');
await as('authenticated', A, 'UPDATE public.video_people SET share_enabled = true WHERE share_token = $1', [convite]);
ok((await convitesDe(B)).length === 1, 'religou, volta para a lista');
r = await as('authenticated', C, 'SELECT public.release_invite($1) AS ok', [convite]);
ok(r.rows?.[0]?.ok === false && (await convitesDe(B)).length === 1, 'só quem salvou tira da lista');
r = await as('authenticated', B, 'SELECT public.release_invite($1) AS ok', [convite]);
ok(r.rows?.[0]?.ok === true && (await convitesDe(B)).length === 0, 'a pessoa tira da própria lista');
ok(!(await as('anon', null, 'SELECT public.shared_part($1) AS p', [convite])).err, 'o link continua abrindo depois');
ok((await salvar(C)).rows?.[0]?.s === 'mine', 'e outra conta pode salvar');
await q('DELETE FROM auth.users WHERE id = $1', [C]);
ok((await one('SELECT claimed_by FROM public.video_people WHERE share_token = $1', [convite]))?.claimed_by === null, 'excluir a conta libera o convite');
await q(`INSERT INTO auth.users (id, email) VALUES ($1, 'c@teste.dev')`, [C]);

console.log('Publicar e radar:');
r = await as('authenticated', A, `INSERT INTO public.video_posts (video_id, platform, caption, hashtags) VALUES ($1, 'reels', 'Legenda', '{"#treino"}') RETURNING video_id`, [vidA]);
ok(!r.err, 'dono guarda a publicação' + (r.err ? ': ' + r.err : ''));
r = await as('authenticated', A, `INSERT INTO public.video_posts (video_id, platform, caption) VALUES ($1, 'tiktok', 'Legenda do TikTok') RETURNING video_id`, [vidA]);
ok(!r.err, 'uma publicação para cada plataforma' + (r.err ? ': ' + r.err : ''));
r = await as('authenticated', A, `INSERT INTO public.video_posts (video_id, platform) VALUES ($1, 'orkut')`, [vidA]);
ok(r.err, 'plataforma desconhecida é recusada');
r = await as('authenticated', A, `DELETE FROM public.video_posts WHERE video_id = $1 AND platform = 'tiktok' RETURNING platform`, [vidA]);
ok(r.rows?.length === 1, 'dono apaga o texto de uma plataforma');
r = await as('authenticated', A, `UPDATE public.videos SET platforms = '{tiktok,reels}' WHERE id = $1 RETURNING platform, platforms`, [vidA]);
ok(r.rows?.[0]?.platforms?.length === 2, 'vídeo guarda várias plataformas' + (r.err ? ': ' + r.err : ''));
r = await as('authenticated', A, `UPDATE public.videos SET platform = 'youtube' WHERE id = $1 RETURNING platforms`, [vidA]);
ok(JSON.stringify(r.rows?.[0]?.platforms) === '["youtube"]', 'trocar só a principal acerta a lista');
r = await as('authenticated', A, `UPDATE public.videos SET platforms = '{tiktok,kwai}' WHERE id = $1`, [vidA]);
ok(r.err, 'plataforma desconhecida na lista é recusada');
r = await as('authenticated', A, `UPDATE public.video_posts SET title = repeat('x', 101) WHERE video_id = $1`, [vidA]);
ok(r.err, 'título com mais de 100 caracteres é recusado');
r = await as('authenticated', B, 'SELECT video_id FROM public.video_posts');
ok(!r.err && r.rows.length === 0, 'ninguém vê a publicação de outra pessoa');
r = await as('authenticated', B, `INSERT INTO public.video_posts (video_id, platform) VALUES ($1, 'youtube')`, [vidA]);
ok(r.err, 'ninguém escreve a publicação de outra pessoa');
r = await as('authenticated', A, `UPDATE public.videos SET published_at = now() WHERE id = $1 RETURNING published_at`, [vidA]);
ok(r.rows?.[0]?.published_at, 'dono marca o vídeo como publicado');

await q(`SELECT public.admin_add_radar(current_date, 'POV de segunda', 'Vídeos POV sobre a segunda-feira.', 'Mostre a sua segunda no seu nicho.', 'pov')`);
r = await as('authenticated', B, 'SELECT title FROM public.trend_radar');
ok(r.rows?.length === 1, 'quem está logado lê o radar');
r = await as('anon', null, 'SELECT title FROM public.trend_radar');
ok(r.err || r.rows.length === 0, 'visitante não lê o radar');
r = await as('authenticated', A, `INSERT INTO public.trend_radar (week_start, title, what, how_to_adapt) VALUES (current_date, 'Falso', 'Trend inventada aqui', 'Qualquer coisa assim')`);
ok(r.err, 'ninguém do app escreve no radar');
r = await as('authenticated', A, `SELECT public.admin_add_radar(current_date, 'Falso', 'Trend inventada aqui', 'Qualquer coisa assim')`);
ok(r.err, 'só a equipe (terminal) usa admin_add_radar');

console.log('Apagar vídeo:');
r = await as('authenticated', B, 'DELETE FROM public.videos WHERE id = $1 RETURNING id', [vidA]);
ok(!r.err && r.rows.length === 0, 'ninguém apaga o vídeo de outra pessoa');
const consentsAntes = (await one('SELECT count(*)::int AS n FROM public.image_consents')).n;
r = await as('authenticated', A, 'DELETE FROM public.videos WHERE id = $1 RETURNING id', [vidA]);
ok(!r.err && r.rows.length === 1, 'dono apaga o próprio vídeo' + (r.err ? ': ' + r.err : ''));
const sobras = await one(`SELECT
  (SELECT count(*) FROM public.video_ideas WHERE video_id = $1) + (SELECT count(*) FROM public.script_blocks WHERE video_id = $1)
  + (SELECT count(*) FROM public.shots WHERE video_id = $1) + (SELECT count(*) FROM public.video_people WHERE video_id = $1)
  + (SELECT count(*) FROM public.video_posts WHERE video_id = $1) AS n`, [vidA]);
ok(Number(sobras.n) === 0, 'ideias, roteiro, planos, pessoas e publicação vão junto');
ok((await one('SELECT count(*)::int AS n FROM public.image_consents')).n === consentsAntes && consentsAntes > 0, 'as autorizações de imagem ficam guardadas');

console.log('Ideias da quinzena:');
const ideiaQ = async (uid, pos) =>
  as('authenticated', uid, `INSERT INTO public.creator_ideas (period_start, position, title, format_slug, hook, why) VALUES ('2026-10-19', $1, $2, 'pov', 'Gancho', 'Porque sim') RETURNING id`, [pos, `Ideia ${pos}`]);
r = await ideiaQ(A, 0);
const q1 = r.rows?.[0]?.id;
ok(q1, 'criador guarda as ideias da quinzena' + (r.err ? ': ' + r.err : ''));
r = await ideiaQ(A, 0);
ok(r.err, 'a mesma posição não se repete na quinzena');
r = await as('authenticated', B, 'SELECT id FROM public.creator_ideas');
ok(!r.err && r.rows.length === 0, 'ninguém vê as ideias de outra pessoa');
r = await as('authenticated', B, 'SELECT public.start_video_from_idea($1, $2, $3, $4, $5)', [q1, 'crescer', 'reels', 30, ['sozinho']]);
ok(r.err, 'ninguém começa vídeo com a ideia de outra pessoa');
r = await as('authenticated', A, 'SELECT public.start_video_from_idea($1, $2, $3, $4, $5) AS id', [q1, 'crescer', 'reels', 30, ['sozinho', 'em_casa']]);
const vidQ = r.rows?.[0]?.id;
ok(vidQ, 'dono começa um vídeo a partir da ideia' + (r.err ? ': ' + r.err : ''));
const vq = await one('SELECT owner_id, title, hook, format_slug, stage, platform, duration_s FROM public.videos WHERE id = $1', [vidQ]);
ok(vq?.owner_id === A && vq.title === 'Ideia 0' && vq.hook === 'Gancho' && vq.format_slug === 'pov' && vq.stage === 'roteiro' && vq.platform === 'reels', 'o vídeo nasce com a ideia, já no roteiro');
ok(JSON.stringify((await one('SELECT platforms FROM public.videos WHERE id = $1', [vidQ])).platforms) === '["reels"]', 'quem só manda a principal ganha a lista com ela');
ok((await one('SELECT video_id FROM public.creator_ideas WHERE id = $1', [q1]))?.video_id === vidQ, 'a ideia fica marcada como usada');
r = await as('authenticated', A, 'SELECT public.start_video_from_idea($1, $2, $3, $4, $5)', [q1, 'crescer', 'orkut', 30, ['sozinho']]);
ok(r.err, 'plataforma inválida é recusada');
r = await as('authenticated', A, `UPDATE public.creator_ideas SET video_id = NULL WHERE id = $1 RETURNING id`, [q1]);
ok(r.err || r.rows.length === 0, 'a marca de usada só muda pelo app');
r = await as('anon', null, 'SELECT public.start_video_from_idea($1, $2, $3, $4, $5)', [q1, 'crescer', 'reels', 30, ['sozinho']]);
ok(r.err, 'visitante não começa vídeo');

console.log('LGPD:');
const D = 'dddddddd-0000-0000-0000-000000000004';
await q(`INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES ($1, 'd@teste.dev', '{"org_name":"Estúdio D","legal":{"termos":"v1","privacidade":"v1","outro":"v9"}}')`, [D]);
r = await as('authenticated', D, 'SELECT document, version FROM public.legal_acceptances ORDER BY document');
ok(JSON.stringify(r.rows) === JSON.stringify([{ document: 'privacidade', version: 'v1' }, { document: 'termos', version: 'v1' }]), 'o cadastro registra o aceite dos Termos e da Política');
r = await as('authenticated', A, 'SELECT id FROM public.legal_acceptances');
ok(!r.err && r.rows.length === 0, 'ninguém vê os aceites de outra pessoa');
r = await as('authenticated', D, `INSERT INTO public.legal_acceptances (document, version) VALUES ('termos', 'v2') RETURNING id`);
ok(r.rows?.length === 1, 'a pessoa aceita uma versão nova');
r = await as('authenticated', D, `INSERT INTO public.legal_acceptances (user_id, document, version) VALUES ($1, 'termos', 'v3')`, [A]);
ok(r.err, 'ninguém registra aceite no nome de outra pessoa');
r = await as('authenticated', D, `UPDATE public.legal_acceptances SET version = 'v9' RETURNING id`);
ok(r.err || r.rows.length === 0, 'aceite não é alterado');
r = await as('authenticated', D, `DELETE FROM public.legal_acceptances RETURNING id`);
ok(!r.err && r.rows.length === 0, 'aceite não é apagado pela pessoa');

// D monta um vídeo completo e depois exclui a conta.
await as('authenticated', D, `INSERT INTO public.creator_profiles (niche) VALUES ('teste')`);
const vidD = (await as('authenticated', D, `INSERT INTO public.videos (objective, platform, duration_s, resources) VALUES ('crescer', 'reels', 30, '{sozinho}') RETURNING id`)).rows[0].id;
const blocoD = (await as('authenticated', D, 'SELECT id FROM public.replace_script($1, $2::jsonb)', [vidD, JSON.stringify([{ kind: 'gancho', speech: 'Oi' }])])).rows[0].id;
await as('authenticated', D, 'SELECT public.replace_shots($1, $2::jsonb)', [vidD, JSON.stringify([{ block_id: blocoD, framing: 'close', angle: 'altura_olhos', movement: 'parado' }])]);
await as('authenticated', D, `INSERT INTO public.creator_ideas (period_start, position, title, hook) VALUES (current_date, 0, 'Ideia D', 'Gancho D')`);
const orgD = (await one('SELECT org_id FROM public.organization_members WHERE user_id = $1', [D])).org_id;
await q(`INSERT INTO public.organization_members (org_id, user_id, role) VALUES ($1, $2, 'member')`, [orgA, D]);

r = await as('anon', null, 'SELECT public.delete_my_account()');
ok(r.err, 'visitante não exclui conta');
r = await as('authenticated', D, 'SELECT public.delete_my_account()');
ok(!r.err, 'a pessoa exclui a própria conta' + (r.err ? ': ' + r.err : ''));
const restos = await one(`SELECT
  (SELECT count(*) FROM auth.users WHERE id = $1) + (SELECT count(*) FROM public.videos WHERE owner_id = $1)
  + (SELECT count(*) FROM public.script_blocks WHERE video_id = $2) + (SELECT count(*) FROM public.shots WHERE video_id = $2)
  + (SELECT count(*) FROM public.creator_profiles WHERE user_id = $1) + (SELECT count(*) FROM public.creator_ideas WHERE owner_id = $1)
  + (SELECT count(*) FROM public.legal_acceptances WHERE user_id = $1) + (SELECT count(*) FROM public.organization_members WHERE user_id = $1) AS n`, [D, vidD]);
ok(Number(restos.n) === 0, 'nada da pessoa fica para trás');
ok((await one('SELECT count(*)::int AS n FROM public.organizations WHERE id = $1', [orgD])).n === 0, 'a produtora em que ela era a única integrante some');
ok((await one('SELECT count(*)::int AS n FROM public.organizations WHERE id = $1', [orgA])).n === 1, 'a produtora com outras pessoas continua');

console.log('Meus vídeos:');
const novoVazio = async (uid, minutos) =>
  (await as('authenticated', uid, `INSERT INTO public.videos (created_at) VALUES (now() - make_interval(mins => $1)) RETURNING id`, [minutos])).rows[0].id;
const vazioVelho = await novoVazio(B, 180);
const vazioNovo = await novoVazio(B, 5);
const comResposta = (await as('authenticated', B, `INSERT INTO public.videos (objective, created_at) VALUES ('crescer', now() - interval '3 hours') RETURNING id`)).rows[0].id;
const comIdeia = await novoVazio(B, 180);
await as('authenticated', B, `INSERT INTO public.video_ideas (video_id, title, hook) VALUES ($1, 'Ideia', 'Gancho')`, [comIdeia]);
const vazioDeA = await novoVazio(A, 180);
r = await as('authenticated', B, 'SELECT public.delete_empty_drafts(60) AS n');
ok(r.rows?.[0]?.n === 1, 'limpa só o rascunho vazio antigo' + (r.err ? ': ' + r.err : ''));
const sobrou = (await q('SELECT id FROM public.videos WHERE id = ANY($1)', [[vazioVelho, vazioNovo, comResposta, comIdeia, vazioDeA]])).rows.map((x) => x.id);
ok(!sobrou.includes(vazioVelho) && sobrou.includes(vazioNovo) && sobrou.includes(comResposta) && sobrou.includes(comIdeia), 'o recém-criado, o respondido e o com ideia ficam');
ok(sobrou.includes(vazioDeA), 'não mexe nos vídeos de outra pessoa');
const antigo = async (uid, colunas = '', valores = '') =>
  (await as('authenticated', uid, `INSERT INTO public.videos (created_at, updated_at ${colunas}) VALUES (now() - interval '8 days', now() - interval '8 days' ${valores}) RETURNING id`)).rows[0].id;
const abandonado = await antigo(B, ', objective', ", 'crescer'");
const abandonadoComIdeia = await antigo(B);
await as('authenticated', B, `INSERT INTO public.video_ideas (video_id, title, hook) VALUES ($1, 'Ideia', 'Gancho')`, [abandonadoComIdeia]);
const comTexto = await antigo(B, ', brief', ", 'meu roteiro'");
const comRoteiro = await antigo(B);
await as('authenticated', B, 'SELECT id FROM public.replace_script($1, $2::jsonb)', [comRoteiro, JSON.stringify([{ kind: 'gancho', speech: 'Oi' }])]);
const comTitulo = await antigo(B, ', title', ", 'Meu vídeo'");
const voltouOntem = (await as('authenticated', B, `INSERT INTO public.videos (objective, created_at, updated_at) VALUES ('crescer', now() - interval '8 days', now() - interval '1 day') RETURNING id`)).rows[0].id;
const abandonadoDeA = await antigo(A, ', objective', ", 'crescer'");
await as('authenticated', B, 'SELECT public.delete_empty_drafts(60)');
const ficaram = (await q('SELECT id FROM public.videos WHERE id = ANY($1)', [[abandonado, abandonadoComIdeia, comTexto, comRoteiro, comTitulo, voltouOntem, abandonadoDeA]])).rows.map((x) => x.id);
ok(!ficaram.includes(abandonado) && !ficaram.includes(abandonadoComIdeia), 'rascunho sem ideia escolhida some depois de 7 dias');
ok(ficaram.includes(comTexto) && ficaram.includes(comRoteiro) && ficaram.includes(comTitulo), 'o que tem texto, roteiro ou título fica');
ok(ficaram.includes(voltouOntem), 'quem voltou ao rascunho nos últimos dias não perde');
ok(ficaram.includes(abandonadoDeA), 'não mexe nos rascunhos de outra pessoa');
r = await as('authenticated', B, `UPDATE public.videos SET objective = NULL, platform = NULL, platforms = '{}', duration_s = NULL, resources = '{}' WHERE id = $1 RETURNING platforms, objective`, [voltouOntem]);
ok(!r.err && r.rows[0]?.objective === null && r.rows[0]?.platforms?.length === 0, 'Novo vídeo limpa as respostas do rascunho reaproveitado' + (r.err ? ': ' + r.err : ''));
r = await as('anon', null, 'SELECT public.delete_empty_drafts(60)');
ok(r.err, 'visitante não limpa nada');
r = await as('authenticated', B, `UPDATE public.videos SET archived_at = now() WHERE id = $1 RETURNING archived_at`, [comResposta]);
ok(r.rows?.[0]?.archived_at, 'dono arquiva um vídeo');
r = await as('authenticated', A, `UPDATE public.videos SET archived_at = now() WHERE id = $1 RETURNING id`, [comIdeia]);
ok(!r.err && r.rows.length === 0, 'ninguém arquiva o vídeo de outra pessoa');

console.log('Memória do criador:');
r = await as('authenticated', A, `INSERT INTO public.creator_signals (video_id, kind, detail) VALUES ($1, 'pedido_ideia', '{"pedido":"Mais engraçado"}') RETURNING id`, [vidQ]);
ok(r.rows?.length === 1, 'a pessoa registra um sinal do próprio uso' + (r.err ? ': ' + r.err : ''));
r = await as('authenticated', B, `INSERT INTO public.creator_signals (video_id, kind) VALUES ($1, 'pedido_ideia')`, [vidQ]);
ok(r.err, 'ninguém registra sinal num vídeo de outra pessoa');
r = await as('authenticated', A, `INSERT INTO public.creator_signals (kind) VALUES ('espionagem')`);
ok(r.err, 'tipo de sinal fora da lista é recusado');
r = await as('authenticated', A, `INSERT INTO public.creator_signals (kind, detail) VALUES ('pedido_ideia', jsonb_build_object('x', repeat('a', 3000)))`);
ok(r.err, 'sinal grande demais é recusado');
r = await as('authenticated', B, 'SELECT id FROM public.creator_signals');
ok(!r.err && r.rows.length === 0, 'ninguém vê os sinais de outra pessoa');
r = await as('anon', null, 'SELECT id FROM public.creator_signals');
ok(r.err || r.rows.length === 0, 'visitante não vê sinais');

r = await as('authenticated', A, `INSERT INTO public.creator_memory (items, insight) VALUES ('[{"text":"Você prefere humor","source":"ia"}]', 'Percebi que você curte humor') RETURNING user_id`);
ok(r.rows?.[0]?.user_id === A, 'a memória resumida fica guardada');
r = await as('authenticated', B, 'SELECT user_id FROM public.creator_memory');
ok(!r.err && r.rows.length === 0, 'ninguém vê a memória de outra pessoa');
r = await as('authenticated', B, `UPDATE public.creator_memory SET insight = 'invadido' WHERE user_id = $1 RETURNING user_id`, [A]);
ok(!r.err && r.rows.length === 0, 'ninguém mexe na memória de outra pessoa');
r = await as('authenticated', A, `UPDATE public.creator_memory SET items = (SELECT jsonb_agg(jsonb_build_object('text', 'x')) FROM generate_series(1, 13))`);
ok(r.err, 'memória com mais de 12 itens é recusada');

await as('authenticated', B, `INSERT INTO public.creator_signals (kind) VALUES ('formato_usado')`);
r = await as('authenticated', A, 'SELECT public.forget_my_memory()');
ok(!r.err, 'a pessoa manda esquecer tudo' + (r.err ? ': ' + r.err : ''));
ok((await one('SELECT (SELECT count(*) FROM public.creator_signals WHERE user_id = $1) + (SELECT count(*) FROM public.creator_memory WHERE user_id = $1) AS n', [A])).n == 0, 'sinais e memória dela somem');
ok((await one('SELECT count(*)::int AS n FROM public.creator_signals WHERE user_id = $1', [B])).n === 1, 'os de outra pessoa ficam');
r = await as('anon', null, 'SELECT public.forget_my_memory()');
ok(r.err, 'visitante não usa esquecer');

console.log('Ideias guardadas:');
const fonte = '00000000-0000-4000-8000-0000000000aa';
r = await as('authenticated', A, `INSERT INTO public.saved_ideas (source, source_id, title, format_slug, hook, why) VALUES ('video', $1, 'Guardada', 'pov', 'Gancho bom', 'Porque sim') RETURNING id`, [fonte]);
const salva = r.rows?.[0]?.id;
ok(salva, 'pessoa guarda uma ideia' + (r.err ? ': ' + r.err : ''));
r = await as('authenticated', A, `INSERT INTO public.saved_ideas (source, source_id, title, hook) VALUES ('video', $1, 'De novo', 'x')`, [fonte]);
ok(r.err, 'a mesma ideia não é guardada duas vezes');
r = await as('authenticated', A, `INSERT INTO public.saved_ideas (source, source_id, title, hook, video_id) VALUES ('quinzena', gen_random_uuid(), 'Com vídeo', 'x', $1)`, [vidA]);
ok(r.err, 'o vínculo com o vídeo não vem de fora');
r = await as('authenticated', B, 'SELECT id FROM public.saved_ideas');
ok(!r.err && r.rows.length === 0, 'ninguém vê as ideias guardadas de outra pessoa');
r = await as('authenticated', A, `UPDATE public.saved_ideas SET video_id = $2 WHERE id = $1 RETURNING id`, [salva, vidA]);
ok(r.err || r.rows.length === 0, 'o vínculo com o vídeo só muda pela função');
r = await as('authenticated', B, 'SELECT public.start_video_from_saved($1, $2, $3, $4, $5)', [salva, 'crescer', ['reels'], 30, ['sozinho']]);
ok(r.err, 'ninguém começa vídeo com a ideia guardada de outra pessoa');
r = await as('authenticated', A, 'SELECT public.start_video_from_saved($1, $2, $3, $4, $5)', [salva, 'crescer', [], 30, ['sozinho']]);
ok(r.err, 'sem plataforma não começa');
r = await as('authenticated', A, 'SELECT public.start_video_from_saved($1, $2, $3, $4, $5) AS id', [salva, 'divertir', ['youtube', 'tiktok'], 30, ['sozinho']]);
const vidS = r.rows?.[0]?.id;
ok(vidS, 'dono começa um vídeo a partir da ideia guardada' + (r.err ? ': ' + r.err : ''));
const vs = await one('SELECT title, hook, stage, platform, platforms FROM public.videos WHERE id = $1', [vidS]);
ok(vs?.title === 'Guardada' && vs.stage === 'roteiro' && vs.platform === 'tiktok' && vs.platforms.length === 2, 'nasce no roteiro, com a principal em pé e as duas plataformas');
ok((await one('SELECT video_id FROM public.saved_ideas WHERE id = $1', [salva]))?.video_id === vidS, 'a ideia guardada fica marcada como usada');
{
  // A ideia que a própria pessoa escreveu: sem source_id, com o texto inteiro; vira vídeo pelo caminho "Já tenho a ideia".
  const texto = 'Minha mãe ligando três vezes para saber se eu comi. Na última ela já está na porta.';
  r = await as('authenticated', A, `INSERT INTO public.saved_ideas (source, title, hook, situation, brief) VALUES ('pessoa', 'Minha mãe ligando três vezes', 'Minha mãe ligando três vezes para saber se eu comi.', $1, $1) RETURNING id, source_id`, [texto]);
  const minha = r.rows?.[0];
  ok(!r.err && minha?.source_id, 'a pessoa guarda a própria ideia, sem vir de outra lista' + (r.err ? ': ' + r.err : ''));
  r = await as('authenticated', A, 'SELECT public.start_video_from_saved($1, $2, $3, $4, $5) AS id', [minha?.id, 'divertir', ['reels'], 30, ['sozinho']]);
  const vidMinha = r.rows?.[0]?.id;
  const vm = await one('SELECT start_door, brief, stage FROM public.videos WHERE id = $1', [vidMinha]);
  ok(vm?.start_door === 'ideia' && vm.brief === texto && vm.stage === 'roteiro', 'a ideia dela vira vídeo como "Já tenho a ideia", com o texto dela');
  r = await as('authenticated', A, `INSERT INTO public.saved_ideas (source, title, hook) VALUES ('outra', 'x', 'x')`);
  ok(r.err, 'origem desconhecida é recusada');
  // Editar a ideia guardada: título e texto, só pelo dono; o vínculo com o vídeo continua fora do alcance.
  r = await as('authenticated', A, `UPDATE public.saved_ideas SET title = 'Mãe na porta', brief = $2 WHERE id = $1 RETURNING title`, [minha?.id, texto + ' E ela traz marmita.']);
  ok(r.rows?.[0]?.title === 'Mãe na porta', 'a pessoa edita o título e o texto da ideia que guardou' + (r.err ? ': ' + r.err : ''));
  r = await as('authenticated', B, `UPDATE public.saved_ideas SET title = 'x' WHERE id = $1 RETURNING id`, [minha?.id]);
  ok(r.err || r.rows.length === 0, 'ninguém edita a ideia de outra pessoa');
  r = await as('authenticated', A, `UPDATE public.saved_ideas SET source = 'video' WHERE id = $1 RETURNING id`, [minha?.id]);
  ok(r.err, 'a origem da ideia não muda à mão');

  // Pastas: a pessoa dá o nome; uma ideia ou um vídeo pode estar em mais de uma; apagar a pasta não apaga nada.
  console.log('Pastas:');
  r = await as('authenticated', A, `INSERT INTO public.folders (name) VALUES ('Gravar em dezembro') RETURNING id, owner_id`);
  const pasta1 = r.rows?.[0]?.id;
  ok(pasta1 && r.rows[0].owner_id === A, 'a pessoa cria uma pasta com o nome que quiser' + (r.err ? ': ' + r.err : ''));
  const pasta2 = (await as('authenticated', A, `INSERT INTO public.folders (name) VALUES ('Publis') RETURNING id`)).rows?.[0]?.id;
  r = await as('authenticated', A, `INSERT INTO public.folders (name) VALUES ('Publis')`);
  ok(r.err, 'não repete o nome de uma pasta');
  r = await as('authenticated', A, `INSERT INTO public.folders (name) VALUES ('   ')`);
  ok(r.err, 'pasta sem nome é recusada');
  r = await as('authenticated', A, `INSERT INTO public.folder_items (folder_id, saved_idea_id) VALUES ($1, $3), ($2, $3) RETURNING id`, [pasta1, pasta2, minha?.id]);
  ok(r.rows?.length === 2, 'a mesma ideia fica em duas pastas' + (r.err ? ': ' + r.err : ''));
  r = await as('authenticated', A, `INSERT INTO public.folder_items (folder_id, video_id) VALUES ($1, $2) RETURNING id`, [pasta1, vidMinha]);
  ok(r.rows?.length === 1, 'um vídeo também vai para a pasta' + (r.err ? ': ' + r.err : ''));
  r = await as('authenticated', A, `INSERT INTO public.folder_items (folder_id, saved_idea_id, video_id) VALUES ($1, $2, $3)`, [pasta2, minha?.id, vidMinha]);
  ok(r.err, 'cada item da pasta é uma ideia ou um vídeo, nunca os dois');
  r = await as('authenticated', A, `INSERT INTO public.folder_items (folder_id, video_id) VALUES ($1, $2)`, [pasta2, vidB]);
  ok(r.err, 'ninguém põe na pasta o vídeo de outra pessoa');
  r = await as('authenticated', B, `INSERT INTO public.folder_items (folder_id, video_id) VALUES ($1, $2)`, [pasta1, vidB]);
  ok(r.err, 'ninguém põe nada na pasta de outra pessoa');
  r = await as('authenticated', B, 'SELECT id FROM public.folders UNION ALL SELECT id FROM public.folder_items');
  ok(!r.err && r.rows.length === 0, 'ninguém vê as pastas de outra pessoa');
  r = await as('authenticated', B, `UPDATE public.folders SET name = 'x' WHERE id = $1 RETURNING id`, [pasta1]);
  ok(r.err || r.rows.length === 0, 'ninguém renomeia a pasta de outra pessoa');
  r = await as('authenticated', A, `UPDATE public.folders SET name = 'Gravar no Natal' WHERE id = $1 RETURNING name`, [pasta1]);
  ok(r.rows?.[0]?.name === 'Gravar no Natal', 'a pessoa renomeia a pasta' + (r.err ? ': ' + r.err : ''));
  r = await as('authenticated', A, `UPDATE public.folders SET owner_id = $2 WHERE id = $1`, [pasta1, B]);
  ok(r.err, 'a pasta não muda de dono');
  r = await as('authenticated', A, 'DELETE FROM public.folders WHERE id = $1 RETURNING id', [pasta2]);
  const ficou = await one('SELECT count(*)::int AS n FROM public.saved_ideas WHERE id = $1', [minha?.id]);
  const itens = await one('SELECT count(*)::int AS n FROM public.folder_items WHERE folder_id = $1', [pasta2]);
  ok(r.rows?.length === 1 && ficou.n === 1 && itens.n === 0, 'apagar a pasta não apaga a ideia');
  // Arquivar a ideia guardada.
  r = await as('authenticated', A, `UPDATE public.saved_ideas SET archived_at = now() WHERE id = $1 RETURNING archived_at`, [minha?.id]);
  ok(r.rows?.[0]?.archived_at, 'a pessoa arquiva a ideia guardada' + (r.err ? ': ' + r.err : ''));
  r = await as('authenticated', B, `UPDATE public.saved_ideas SET archived_at = now() WHERE id = $1 RETURNING id`, [minha?.id]);
  ok(r.err || r.rows.length === 0, 'ninguém arquiva a ideia de outra pessoa');
}
r = await as('authenticated', A, `INSERT INTO public.creator_signals (kind, detail) VALUES ('ideia_guardada', '{"title":"Guardada"}') RETURNING id`);
ok(!r.err, 'guardar ideia vira sinal da memória' + (r.err ? ': ' + r.err : ''));
r = await as('anon', null, 'SELECT public.start_video_from_saved($1, $2, $3, $4, $5)', [salva, 'crescer', ['reels'], 30, ['sozinho']]);
ok(r.err, 'visitante não usa a função');
r = await as('authenticated', A, 'DELETE FROM public.saved_ideas WHERE id = $1 RETURNING id', [salva]);
ok(r.rows?.length === 1, 'pessoa tira a ideia guardada');

console.log('Prompts v3:');
r = await as('authenticated', A, `INSERT INTO public.videos (objective) VALUES ('divertir') RETURNING id`);
const vidV3 = r.rows?.[0]?.id;
ok(vidV3, 'vídeo para os testes da v3' + (r.err ? ': ' + r.err : ''));
r = await as('authenticated', A, `INSERT INTO public.video_ideas (video_id, title, hook, situation, payoff) VALUES ($1, 'Mãe e a marmita', 'Ela pergunta de novo', 'A mãe liga três vezes', 'Na terceira ela está na porta') RETURNING id`, [vidV3]);
const ideiaV3 = r.rows?.[0]?.id;
ok(ideiaV3, 'ideia guarda situação e desfecho' + (r.err ? ': ' + r.err : ''));
r = await as('authenticated', A, 'SELECT public.choose_idea($1)', [ideiaV3]);
const v3 = await one('SELECT title, situation, payoff FROM public.videos WHERE id = $1', [vidV3]);
ok(!r.err && v3.situation === 'A mãe liga três vezes' && v3.payoff === 'Na terceira ela está na porta', 'escolher a ideia leva a cena e o desfecho para o vídeo');
r = await as('authenticated', A, `UPDATE public.videos SET brief = 'meu roteiro', start_door = 'roteiro' WHERE id = $1 RETURNING start_door`, [vidV3]);
ok(r.rows?.[0]?.start_door === 'roteiro', 'o vídeo guarda o que a pessoa trouxe e a porta de entrada');
r = await as('authenticated', A, `UPDATE public.videos SET hook = 'Novo começo', situation = 'Novo meio', payoff = 'Novo fim' WHERE id = $1 RETURNING hook, payoff`, [vidV3]);
ok(r.rows?.[0]?.hook === 'Novo começo' && r.rows[0].payoff === 'Novo fim', 'dono muda a história antes do roteiro' + (r.err ? ': ' + r.err : ''));
r = await as('authenticated', B, `UPDATE public.videos SET hook = 'invadido' WHERE id = $1 RETURNING id`, [vidV3]);
ok(!r.err && r.rows.length === 0, 'ninguém muda a história de outra pessoa');
r = await as('authenticated', A, `UPDATE public.videos SET start_door = 'janela' WHERE id = $1`, [vidV3]);
ok(r.err, 'porta desconhecida é recusada');
r = await as('authenticated', A, `INSERT INTO public.creator_profiles (user_id, product, product_edge) VALUES ($1, 'Bolo de pote', 'Feito no dia') ON CONFLICT (user_id) DO UPDATE SET product = excluded.product, product_edge = excluded.product_edge RETURNING product`, [A]);
ok(r.rows?.[0]?.product === 'Bolo de pote', 'quem vende guarda o produto e o diferencial' + (r.err ? ': ' + r.err : ''));
for (const kind of ['roteiro_colado', 'sugestao_aceita', 'sugestao_recusada', 'porta_entrada']) {
  r = await as('authenticated', A, `INSERT INTO public.creator_signals (kind, detail) VALUES ($1, '{}') RETURNING id`, [kind]);
  ok(!r.err, `sinal novo da memória: ${kind}` + (r.err ? ': ' + r.err : ''));
}
r = await as('authenticated', A, `INSERT INTO public.creator_ideas (period_start, position, title, hook, objective) VALUES ('2026-11-02', 0, 'Q', 'G', 'vender') RETURNING objective`);
ok(r.rows?.[0]?.objective === 'vender', 'ideia da quinzena diz o objetivo dela' + (r.err ? ': ' + r.err : ''));
r = await as('authenticated', A, `INSERT INTO public.creator_ideas (period_start, position, title, hook, objective) VALUES ('2026-11-02', 1, 'Q', 'G', 'viralizar')`);
ok(r.err, 'objetivo desconhecido é recusado');

console.log('Denúncias da IA:');
r = await as('authenticated', A, `INSERT INTO public.ai_reports (area, reason, content, note) VALUES ('ideia', 'ofensivo', 'Gancho estranho', '') RETURNING id`);
ok(r.rows?.[0]?.id, 'pessoa denuncia uma resposta da IA' + (r.err ? ': ' + r.err : ''));
r = await as('authenticated', A, `INSERT INTO public.ai_reports (reporter_id, area, reason) VALUES ($1, 'ideia', 'ofensivo')`, [B]);
ok(r.err, 'ninguém denuncia em nome de outra pessoa');
r = await as('authenticated', A, `INSERT INTO public.ai_reports (area, reason) VALUES ('ideia', 'chato')`);
ok(r.err, 'só os motivos conhecidos');
r = await as('authenticated', B, 'SELECT id FROM public.ai_reports');
ok(!r.err && r.rows.length === 0, 'ninguém vê a denúncia de outra pessoa');
r = await as('authenticated', A, `UPDATE public.ai_reports SET reason = 'outro' RETURNING id`);
ok(r.err || r.rows.length === 0, 'denúncia enviada não muda');
r = await as('anon', null, `INSERT INTO public.ai_reports (area, reason) VALUES ('ideia', 'ofensivo')`);
ok(r.err, 'visitante não denuncia');

console.log('Registro de chamadas da IA:');
r = await as('authenticated', A, `INSERT INTO public.ai_calls (task, provider, model, attempts, ms) VALUES ('historia', 'groq', 'openai/gpt-oss-120b', 2, 4200) RETURNING user_id`);
ok(r.rows?.[0]?.user_id === A, 'a chamada fica registrada em nome de quem pediu' + (r.err ? ': ' + r.err : ''));
r = await as('authenticated', A, `INSERT INTO public.ai_calls (user_id, task, provider, model, attempts, ms) VALUES ($1, 'historia', 'groq', 'm', 1, 1)`, [B]);
ok(r.err, 'ninguém registra chamada em nome de outra pessoa');
r = await as('authenticated', A, `INSERT INTO public.ai_calls (task, provider, model, attempts, ms) VALUES ('historia', 'outra', 'm', 1, 1)`);
ok(r.err, 'só os fornecedores conhecidos');
r = await as('authenticated', B, 'SELECT id FROM public.ai_calls');
ok(!r.err && r.rows.length === 0, 'ninguém vê as chamadas de outra pessoa');
r = await as('anon', null, `INSERT INTO public.ai_calls (task, provider, model, attempts, ms) VALUES ('historia', 'groq', 'm', 1, 1)`);
ok(r.err, 'visitante não registra chamada');

console.log('Jeito da pessoa:');
r = await as('authenticated', A, `UPDATE public.creator_profiles SET humor_styles = '{ironia,dia_a_dia}', tone = 'leve', audience = 'Mães que trabalham fora', avoid_topics = 'Dieta' RETURNING humor_styles, politics_ok, religion_ok`);
ok(r.rows?.[0]?.humor_styles?.length === 2 && r.rows[0].politics_ok === false && r.rows[0].religion_ok === false, 'guarda humor, tom e público; política e religião começam de fora' + (r.err ? ': ' + r.err : ''));
r = await as('authenticated', A, `UPDATE public.creator_profiles SET humor_styles = '{palhaçada}'`);
ok(r.err, 'só aceita os tipos de humor da lista');
r = await as('authenticated', A, `UPDATE public.creator_profiles SET tone = 'gritado'`);
ok(r.err, 'só aceita os tons da lista');
r = await as('authenticated', A, `UPDATE public.creator_profiles SET audience = repeat('a', 201)`);
ok(r.err, 'público tem limite de tamanho');
r = await as('authenticated', B, `UPDATE public.creator_profiles SET politics_ok = true WHERE user_id = $1 RETURNING user_id`, [A]);
ok(!r.rows?.length, 'ninguém muda o jeito de outra pessoa');

console.log('Cota da IA:');
let liberadas = 0;
for (let i = 0; i < 42; i++) {
  r = await as('authenticated', A, 'SELECT public.consume_ai_call() AS ok');
  if (r.rows?.[0]?.ok) liberadas++;
}
ok(liberadas === 40, `libera 40 chamadas por dia (liberou ${liberadas})`);
r = await as('authenticated', B, 'SELECT public.consume_ai_call() AS ok');
ok(r.rows?.[0]?.ok === true, 'a cota é por pessoa');
r = await as('authenticated', A, `INSERT INTO public.ai_usage (user_id, day, calls) VALUES ($1, current_date + 1, 0)`, [A]);
ok(r.err, 'ninguém mexe na própria cota direto');
r = await as('anon', null, 'SELECT public.consume_ai_call()');
ok(r.err, 'visitante não usa a IA');

console.log('Superfície:');
const noRls = (await q(`SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity`)).rows.map((x) => x.relname);
ok(noRls.length === 0, 'toda tabela do public tem RLS' + (noRls.length ? ': ' + noRls.join(', ') : ''));
const definerSemPath = (await q(`SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.prosecdef AND NOT EXISTS (SELECT 1 FROM unnest(coalesce(p.proconfig, '{}')) c WHERE c LIKE 'search_path=%')`)).rows.map((x) => x.proname);
ok(definerSemPath.length === 0, 'toda função security definer tem search_path' + (definerSemPath.length ? ': ' + definerSemPath.join(', ') : ''));

console.log(fails ? `\n${fails} falha(s).` : '\nTudo certo.');
process.exit(fails ? 1 : 0);
