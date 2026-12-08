import { isMe, speechLines } from "./convidado";
import { firstNameOf } from "./pessoas";

export type BlockKind = "gancho" | "contexto" | "conteudo" | "virada" | "chamada";

export const BLOCK_KINDS: Record<BlockKind, { label: string; hint: string }> = {
  gancho: { label: "Gancho", hint: "Os 3 primeiros segundos: é aqui que a pessoa decide se fica." },
  contexto: { label: "Contexto", hint: "Situa quem assiste em uma ou duas frases." },
  conteudo: { label: "Conteúdo", hint: "O que você prometeu no gancho." },
  virada: { label: "Virada", hint: "A surpresa, o resultado ou a lição que fecha a ideia." },
  chamada: { label: "Chamada final", hint: "Peça uma coisa só: seguir, comentar, salvar ou comprar." },
};

export interface ScriptBlock {
  id?: string;
  kind: BlockKind;
  label: string | null;
  speech: string; // o que a pessoa fala
  on_screen: string; // texto que aparece na tela
  action: string; // o que acontece em cena
  heading?: string | null; // cabeçalho da cena, como num roteiro de filme: "INT. COZINHA – DIA"
  same_scene?: boolean; // esta parte continua a cena anterior (aparece sem cabeçalho próprio)
}

// Fala em português, num vídeo curto: por volta de 2,6 palavras por segundo.
export const WORDS_PER_SECOND = 2.6;

// Limite de palavras de fala do roteiro todo, com 10% de folga para respirar.
export function maxWords(durationS: number): number {
  return Math.round(durationS * WORDS_PER_SECOND * 0.9);
}
// Bloco sem fala (só imagem ou texto na tela) ainda ocupa tempo.
const MIN_BLOCK_SECONDS = 1.5;

export function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

// Ação se lê rápido, mas leva tempo para acontecer: cerca de 3 palavras da rubrica por segundo de cena.
export const ACTION_WORDS_PER_SECOND = 3;

// A cena dura o que for maior: a fala ou a ação, que costumam acontecer juntas.
export function blockSeconds(b: Pick<ScriptBlock, "speech"> & { action?: string }): number {
  return Math.max(MIN_BLOCK_SECONDS, wordCount(b.speech) / WORDS_PER_SECOND, wordCount(b.action ?? "") / ACTION_WORDS_PER_SECOND);
}

// Início e fim de cada bloco, em segundos inteiros, para mostrar "0–3 s".
export function timeline(blocks: (Pick<ScriptBlock, "speech"> & { action?: string })[]): { start: number; end: number }[] {
  let t = 0;
  return blocks.map((b) => {
    const start = t;
    t += blockSeconds(b);
    return { start: Math.round(start), end: Math.max(Math.round(t), Math.round(start) + 1) };
  });
}

export function totalSeconds(blocks: (Pick<ScriptBlock, "speech"> & { action?: string })[]): number {
  return Math.round(blocks.reduce((sum, b) => sum + blockSeconds(b), 0));
}

// A chamada final só é cobrada em vídeo de venda: lá ela não pode faltar. Em humor, depois da virada,
// ela mata a risada; em ensinar e alcançar, é escolha da pessoa. O aviso aparece no fim do roteiro.
export function missingCall(blocks: Pick<ScriptBlock, "kind">[], objective?: string | null): boolean {
  return objective === "vender" && blocks.length > 0 && !blocks.some((b) => b.kind === "chamada");
}

// Texto escrito na tela só quando alguém pediu: a pessoa, a história ou o pedido falam em tela, legenda,
// título, letreiro ou POV. Sem isso, a IA inventa títulos que mudam a cada cena.
const SCREEN_ASK = /(?<![\p{L}])(tela|legendas?|t[íi]tulos?|letreiros?|pov|escrito na)(?![\p{L}])/iu;
export function asksForScreenText(...texts: (string | null | undefined)[]): boolean {
  return texts.some((t) => Boolean(t && SCREEN_ASK.test(t)));
}

// Cabeçalho da cena no formato de roteiro: o número e o cabeçalho que a IA escreveu ou, nas cenas antigas,
// o lugar que os planos dizem.
export function sceneHeading(n: number, place?: string | null): string {
  const where = place?.trim().replace(/\s+/g, " ").toLocaleUpperCase("pt-BR");
  // "CENA 3" sem lugar é só a marca que agrupa as partes de uma cena: na tela vira o número dela.
  return where && !/^CENA\s*\d+$/.test(where) ? `${n}. ${where}` : `CENA ${n}`;
}

// A fala no formato de roteiro: quem fala em maiúsculas, a fala embaixo. "Nome: fala" separa; sem nome,
// vale quem fala na cena (fallback); sem ninguém, é narração. Só é nome quem está no vídeo (cast):
// "Primeiro erro: pouca água" continua sendo uma fala inteira.
export function dialogueOf(speech: string, fallback: string | null, cast: string[] = []): { who: string | null; text: string }[] {
  return speechLines(speech).map((l) => {
    const who = l.speaker ? cast.find((c) => isMe(l.speaker as string, c)) : undefined;
    return who ? { who, text: l.text } : { who: fallback, text: l.raw };
  });
}

// O roteiro para copiar, no formato universal de roteiro: cabeçalho da cena, ação, NOME e fala, texto na tela.
export function scriptAsText(title: string, blocks: ScriptBlock[], opts: { places?: (string | null)[]; speakers?: (string | null)[]; cast?: string[] } = {}): string {
  const groups = sceneGroups(blocks);
  let text = title.toUpperCase();
  blocks.forEach((b, i) => {
    const out = groups[i].show ? [sceneHeading(groups[i].number, opts.places?.[i])] : [];
    if (b.action.trim()) out.push(b.action.trim());
    for (const l of dialogueOf(b.speech, opts.speakers?.[i] ?? null, opts.cast)) out.push(l.who ? `${l.who.toLocaleUpperCase("pt-BR")}\n${l.text}` : l.text);
    if (b.on_screen.trim()) out.push(`NA TELA: ${b.on_screen.trim()}`);
    if (out.length) text += (groups[i].show ? "\n\n\n" : "\n\n") + out.join("\n\n");
  });
  return text;
}

// Uma cena pode ter várias partes, como num roteiro de filme: o cabeçalho aparece uma vez e o número conta
// só as cenas. Por dentro, cada parte continua separada (planos, teleprompter e ajuste usam as partes).
// Quem diz se a parte continua a cena anterior é a própria parte (same_scene), nunca só o cabeçalho igual:
// duas cenas que a pessoa marcou no mesmo lugar continuam duas.
export function sceneGroups(parts: { same_scene?: boolean | null }[]): { show: boolean; number: number }[] {
  let n = 0;
  return parts.map((p, i) => {
    const show = i === 0 || !p.same_scene;
    if (show) n++;
    return { show, number: n };
  });
}

// No roteiro escrito pela IA, partes seguidas com o mesmo cabeçalho são a mesma cena.
export function markSameScene<B extends { heading?: string | null; same_scene?: boolean }>(blocks: B[]): B[] {
  const key = (h: string | null | undefined) => h?.trim().toLocaleUpperCase("pt-BR") || null;
  return blocks.map((b, i) => ({ ...b, same_scene: i > 0 && key(b.heading) !== null && key(b.heading) === key(blocks[i - 1].heading) }));
}

// ── IA ──────────────────────────────────────────────────────────────────

function clip(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().replace(/[ \t]+/g, " ").slice(0, max) : "";
}

const KINDS = Object.keys(BLOCK_KINDS) as BlockKind[];

// "CORTE" ou "corta para" no meio da ação quer dizer que ali começa outra cena. A fala e o texto da tela
// ficam com a primeira parte; as outras viram cenas novas só de ação. "corte de cabelo" não conta.
const CUT = /\s*(?:\bCORTE\b|\b[Cc]orta para\b)[\s.:!—–-]*/u;

export function splitCuts<B extends Pick<ScriptBlock, "kind" | "label" | "speech" | "on_screen" | "action">>(blocks: B[]): B[] {
  return blocks.flatMap((b) => {
    const parts = b.action.split(CUT).map((p) => p.trim()).filter(Boolean);
    if (parts.length < 2) return [b];
    const upper = (s: string) => s.charAt(0).toLocaleUpperCase("pt-BR") + s.slice(1);
    // A parte depois do corte é outro lugar ou outro momento: fica sem cabeçalho até alguém dizer qual é.
    return parts.map((action, i) => (i === 0 ? { ...b, action } : { ...b, kind: "conteudo" as BlockKind, label: null, speech: "", on_screen: "", action: upper(action), ...("heading" in b ? { heading: null } : {}) }));
  });
}

// "int cozinha - dia" vira "INT. COZINHA – DIA": maiúsculas, ponto depois de INT/EXT e travessão antes do momento.
export function normalizeHeading(value: unknown): string | null {
  const t = clip(value, 80)
    .toLocaleUpperCase("pt-BR")
    .replace(/^(INT\.?\/EXT|INT|EXT)(?![\p{L}])\.?\s*/u, (_, p: string) => `${p.replace(/\.?\/EXT/, "./EXT")}. `)
    .replace(/\s*[-–—]+\s*/g, " – ")
    .replace(/[.\s]+$/, "")
    .trim();
  return t || null;
}

// Confere o rascunho da IA: tipos válidos, gancho primeiro, chamada no fim, no máximo 12 blocos.
export function normalizeDraft(raw: unknown): ScriptBlock[] {
  const list = (raw as { blocks?: unknown })?.blocks;
  if (!Array.isArray(list)) return [];
  const blocks = list
    .map((item) => {
      const i = (item ?? {}) as Record<string, unknown>;
      const kind = KINDS.includes(i.kind as BlockKind) ? (i.kind as BlockKind) : "conteudo";
      return {
        kind,
        label: clip(i.label, 80) || null,
        speech: clip(i.speech, 1500),
        on_screen: clip(i.on_screen, 300),
        action: clip(i.action, 500),
        heading: normalizeHeading(i.heading),
      };
    })
    .filter((b) => b.speech || b.on_screen || b.action)
    .slice(0, 12);
  // Cena com corte no meio vira duas, desde que o roteiro não passe de 16 cenas.
  const split = splitCuts(blocks);
  if (split.length > blocks.length && split.length <= 16) blocks.splice(0, blocks.length, ...split);

  if (blocks.length > 0 && blocks[0].kind !== "gancho") {
    const hookAt = blocks.findIndex((b) => b.kind === "gancho");
    if (hookAt > 0) blocks.unshift(...blocks.splice(hookAt, 1));
  }
  return markSameScene(blocks);
}

// ── Acabamento do que a IA escreveu ──────────────────────────────────────────
// Só no texto que a IA escreveu: o roteiro que a pessoa colou nunca passa por aqui.
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const word = (w: string, flags = "gu") => new RegExp(`(?<![\\p{L}])${w}(?![\\p{L}])`, flags);

// "natasha" vira "Natasha": o nome de quem está no vídeo com a maiúscula certa.
export function capitalizeNames(text: string, names: readonly string[]): string {
  return names.reduce((t, name) => {
    const lower = name.toLocaleLowerCase("pt-BR");
    return lower === name ? t : t.replace(word(escapeRe(lower)), name);
  }, text);
}

// Texto da tela que na verdade descreve a cena ("Hambúrguer na mão"). Texto em maiúsculas,
// entre aspas ou começando com "POV" é texto de tela de verdade e fica onde está.
const STAGE = word("(n[ao]s? m[ãa]os?|close|c[âa]mera|em cena|aparece|mostra|segura|pega|olha|entra|sai|coloca|abre)", "iu");
export function isStageNote(text: string): boolean {
  const t = text.trim();
  if (!t || /^pov\b/i.test(t) || /["“”]/.test(t)) return false;
  const letters = t.replace(/[^\p{L}]/gu, "");
  if (letters && letters === letters.toLocaleUpperCase("pt-BR")) return false;
  return STAGE.test(t);
}

// Nomes com maiúscula, "você" na ação vira o nome de quem cria (quando aparece), e descrição de cena
// que caiu no texto da tela volta para a ação. Na fala, "você" fica: é com quem assiste que se fala.
export function polishBlock<B extends Pick<ScriptBlock, "speech" | "on_screen" | "action">>(block: B, cast: { names: readonly string[]; me: string | null }): B {
  let action = capitalizeNames(block.action, cast.names);
  if (cast.me) action = action.replace(word("[Vv]ocê"), cast.me);
  let onScreen = capitalizeNames(block.on_screen, cast.names);
  if (isStageNote(onScreen)) {
    action = [action.trim().replace(/[.\s]+$/, ""), onScreen.trim()].filter(Boolean).join(". ");
    onScreen = "";
  }
  const speech = capitalizeNames(block.speech, cast.names);
  // Texto da tela igual à fala é repetição: fica só a fala.
  const same = (a: string, b: string) => a.replace(/[^\p{L}\p{N}]+/gu, "").toLocaleLowerCase("pt-BR") === b.replace(/[^\p{L}\p{N}]+/gu, "").toLocaleLowerCase("pt-BR");
  if (onScreen.trim() && same(onScreen, speech)) onScreen = "";
  return { ...block, speech, on_screen: onScreen, action };
}

// Pedido de mudança na história: a frase que a IA só reescreveu com outras palavras volta a ser a original.
// Assim, o que a pessoa não pediu para mudar fica igual, palavra por palavra.
export function keepUnchanged(before: StoryParts, after: StoryParts): StoryParts {
  const split = (t: string) => t.match(/[^.!?…]+[.!?…]+["”»)]?\s*|[^.!?…]+$/g)?.map((s) => s.trim()).filter(Boolean) ?? [];
  const words = (s: string) => new Set(s.toLocaleLowerCase("pt-BR").normalize("NFD").replace(/\p{M}/gu, "").split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 2));
  const old = [before.hook, before.situation, before.payoff].flatMap(split);
  const restore = (text: string) =>
    text
      .split(/(\n\s*\n)/)
      .map((chunk) =>
        /^\n/.test(chunk)
          ? chunk
          : split(chunk)
              .map((s) => {
                const w = words(s);
                const twin = old.find((o) => {
                  const ow = words(o);
                  const shared = [...w].filter((x) => ow.has(x)).length;
                  return o !== s && w.size >= 3 && shared / new Set([...w, ...ow]).size >= 0.8;
                });
                return twin ?? s;
              })
              .join(" "),
      )
      .join("");
  return { hook: restore(after.hook), situation: restore(after.situation), payoff: restore(after.payoff) };
}

// A história que a IA conta antes do roteiro. Os limites são os das colunas do vídeo.
export function normalizeStory(raw: unknown): { hook: string; situation: string; payoff: string } | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  // Passou do limite: corta na última frase inteira, para a história não terminar no meio de uma palavra.
  const whole = (value: unknown, max: number) => {
    const text = clip(value, max);
    if (typeof value !== "string" || value.trim().length <= max) return text;
    const end = Math.max(text.lastIndexOf(". "), text.lastIndexOf("! "), text.lastIndexOf("? "));
    return end > 0 ? text.slice(0, end + 1) : text;
  };
  const story = { hook: whole(r.hook, 300), situation: whole(r.situation, 600), payoff: whole(r.payoff, 600) };
  return story.hook && story.situation ? story : null;
}

// ── A história em texto corrido ────────────────────────────────────────────
// Na tela, a história é um texto só, sem títulos. Por dentro, o roteiro ainda usa começo, meio e fim:
// o primeiro parágrafo é o começo, o último é o fim e o que está no meio é o meio.
export type StoryParts = { hook: string; situation: string; payoff: string };
export const STORY_LIMITS = { hook: 300, situation: 600, payoff: 600 } as const;

export function storyText(story: StoryParts): string {
  return [story.hook, story.situation, story.payoff].map((p) => p.trim()).filter(Boolean).join("\n\n");
}

const sentences = (text: string) => text.match(/[^.!?…]+[.!?…]+["”»)]?|[^.!?…]+$/g)?.map((s) => s.trim()).filter(Boolean) ?? [text.trim()];

// Corta no fim de uma frase para caber no limite; o que sobra vai para a próxima parte.
function fit(text: string, max: number): [string, string] {
  if (text.length <= max) return [text, ""];
  let kept = "";
  for (const s of sentences(text)) {
    const next = kept ? `${kept} ${s}` : s;
    if (next.length > max) break;
    kept = next;
  }
  if (!kept) kept = text.slice(0, max).replace(/\s+\S*$/, "");
  return [kept, text.slice(kept.length).trim()];
}

export function storyFromText(text: string): StoryParts {
  const paragraphs = text.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, " ").trim()).filter(Boolean);
  if (paragraphs.length === 0) return { hook: "", situation: "", payoff: "" };
  let hook: string;
  let middle: string;
  let payoff = "";
  if (paragraphs.length === 1) {
    // Um parágrafo só: a primeira frase é o começo, e o resto segue junto.
    const [first, ...rest] = sentences(paragraphs[0]);
    hook = first;
    middle = rest.join(" ");
  } else if (paragraphs.length === 2) {
    [hook, middle] = paragraphs;
  } else {
    hook = paragraphs[0];
    middle = paragraphs.slice(1, -1).join("\n\n");
    payoff = paragraphs[paragraphs.length - 1];
  }
  const [h, hookRest] = fit(hook, STORY_LIMITS.hook);
  const [s, middleRest] = fit([hookRest, middle].filter(Boolean).join(" "), STORY_LIMITS.situation);
  const [p] = fit([middleRest, payoff].filter(Boolean).join(" "), STORY_LIMITS.payoff);
  return { hook: h, situation: s, payoff: p };
}

export function normalizeRewrite(raw: unknown): Pick<ScriptBlock, "speech" | "on_screen" | "action"> | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  const block = { speech: clip(r.speech, 1500), on_screen: clip(r.on_screen, 300), action: clip(r.action, 500) };
  return block.speech || block.on_screen || block.action ? block : null;
}

// Quem fala neste bloco: a pessoa marcada em Pessoas; gravando sozinho, a própria pessoa. Pelo nome, sempre que o app souber.
export function speakerOf(
  block: { person_id?: string | null },
  people: { id: string; name: string; role: string }[],
  solo: boolean,
  creator?: string | null, // nome do perfil, para quando quem criou o vídeo ainda não está em Pessoas
): string | null {
  const person = people.find((p) => p.id === block.person_id);
  const named = (p: { name: string }) => (p.name.trim() && p.name !== "Eu" ? firstNameOf(p.name) : "você");
  if (person) return person.role === "eu" ? named(person) : person.name;
  if (!solo) return null;
  const me = people.find((p) => p.role === "eu");
  if (me) return named(me);
  return creator?.trim() ? firstNameOf(creator) : "você";
}

// ── Sugestões por bloco (no roteiro que a pessoa trouxe ou editou) ─────────
export interface Suggestion {
  block: number; // a partir de 1, como no pedido
  speech: string;
  on_screen: string;
  action: string;
  reason: string;
}

// No máximo 4 sugestões e 1 por bloco, só em blocos que existem e só se mudarem algo.
export function normalizeSuggestions(raw: unknown, blocks: Pick<ScriptBlock, "speech" | "on_screen" | "action">[]): { note: string; suggestions: Suggestion[] } {
  const r = (raw ?? {}) as { note?: unknown; suggestions?: unknown };
  const seen = new Set<number>();
  const suggestions: Suggestion[] = [];
  for (const item of Array.isArray(r.suggestions) ? r.suggestions : []) {
    const s = (item ?? {}) as Record<string, unknown>;
    const block = Number(s.block);
    const original = blocks[block - 1];
    if (!Number.isInteger(block) || !original || seen.has(block)) continue;
    // A sugestão não põe texto na tela onde a pessoa não pôs.
    const next = { speech: clip(s.speech, 1500), on_screen: original.on_screen.trim() ? clip(s.on_screen, 300) : "", action: clip(s.action, 500) };
    const reason = clip(s.reason, 300);
    const changed = next.speech !== original.speech.trim() || next.on_screen !== original.on_screen.trim() || next.action !== original.action.trim();
    if (!reason || !(next.speech || next.on_screen || next.action) || !changed) continue;
    seen.add(block);
    suggestions.push({ block, ...next, reason });
    if (suggestions.length === 4) break;
  }
  return { note: clip(r.note, 400), suggestions };
}

// As partes de uma cena viram um bloco só, para a IA ajustar a cena inteira: as ações em sequência,
// as falas uma por linha. O resto (tipo, cabeçalho) vem da primeira parte.
export function mergeParts<B extends Pick<ScriptBlock, "speech" | "on_screen" | "action">>(parts: B[]): B {
  const join = (field: "speech" | "on_screen" | "action", sep: string) =>
    parts
      .map((p) => p[field].trim())
      .filter(Boolean)
      .join(sep);
  return { ...parts[0], action: join("action", " "), speech: join("speech", "\n"), on_screen: join("on_screen", " ") };
}

// O roteiro com quem fala escrito na fala, para a IA saber quem precisa aparecer nos planos.
export function withSpeakers<B extends { speech: string; person_id?: string | null }>(blocks: B[], people: { id: string; name: string; role: string }[], solo: boolean, creator?: string | null): B[] {
  return blocks.map((b) => {
    const who = speakerOf(b, people, solo, creator);
    if (!who || !b.speech.trim() || /^[^\n:]{1,30}:/.test(b.speech.trim())) return b;
    return { ...b, speech: `${who}: ${b.speech}` };
  });
}

// O roteiro como vai no contexto: blocos numerados a partir de 1; o marcado com >>> é o que muda.
// Com o cabeçalho, a IA dos planos sabe onde é cada cena e põe o lugar certo em cada plano.
export function scriptForPrompt(blocks: (Pick<ScriptBlock, "kind" | "label" | "speech" | "on_screen" | "action"> & { heading?: string | null })[], marked?: number): string {
  return blocks
    .map((b, i) => `${i === marked ? ">>> " : ""}${i + 1}. [${b.kind}${b.label ? ` · ${b.label}` : ""}]${b.heading ? ` ${b.heading}` : ""} FALA: ${b.speech} | TELA: ${b.on_screen} | CENA: ${b.action}`)
    .join("\n");
}

// ── Mover falas e ações dentro da cena ───────────────────────────────────────
// Por dentro, uma cena são partes: cada parte tem uma ação e, depois dela, falas. Para a pessoa, a cena é
// uma lista de coisas na ordem em que acontecem. Ao mover, a lista volta a ser partes: cada ação abre uma
// parte nova, e as falas seguintes ficam nela.
export interface SceneItem {
  kind: "acao" | "fala";
  text: string; // a fala como está guardada, com o nome na frente quando tem ("Kira: Peguei nada.")
}

export function sceneItems(parts: Pick<ScriptBlock, "speech" | "action">[]): SceneItem[] {
  return parts.flatMap((p) => [
    ...(p.action.trim() ? [{ kind: "acao" as const, text: p.action.trim() }] : []),
    ...speechLines(p.speech).map((l) => ({ kind: "fala" as const, text: l.raw })),
  ]);
}

export function partsFromItems(items: SceneItem[]): { action: string; speech: string }[] {
  const parts: { action: string; speech: string }[] = [];
  for (const item of items) {
    const text = item.text.trim();
    if (!text) continue;
    const current = parts.at(-1);
    if (item.kind === "acao") {
      if (!current || current.action || current.speech) parts.push({ action: text, speech: "" });
      else current.action = text;
    } else if (!current) parts.push({ action: "", speech: text });
    else current.speech = current.speech ? `${current.speech}\n${text}` : text;
  }
  return parts;
}

// As partes novas reaproveitam as que já existiam, na ordem (assim os planos ligados a elas ficam).
// O que sobra é apagado; o texto na tela de uma parte apagada passa para a primeira, para não se perder.
export function reshapeScene<P extends Pick<ScriptBlock, "on_screen"> & { id: string }>(
  old: P[],
  next: { action: string; speech: string }[],
): { update: { id: string; action: string; speech: string; on_screen: string; same_scene: boolean }[]; insert: { action: string; speech: string }[]; remove: string[] } {
  const leftover = old.slice(next.length);
  const moved = leftover.map((p) => p.on_screen.trim()).filter(Boolean);
  const update = next.slice(0, old.length).map((n, i) => ({
    id: old[i].id,
    ...n,
    on_screen: i === 0 ? [old[0].on_screen.trim(), ...moved].filter(Boolean).join(" ") : old[i].on_screen,
    same_scene: i > 0,
  }));
  return { update, insert: next.slice(old.length), remove: leftover.map((p) => p.id) };
}
