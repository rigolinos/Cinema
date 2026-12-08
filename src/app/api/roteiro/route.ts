import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { AiError, generateJson, hasAiProvider } from "@/lib/ai";
import { aiLog } from "@/lib/ai-registro";
import { generateChecked } from "@/lib/ia-conferida";
import { draftProblems, normalizePoints, storyProblems } from "@/lib/qualidade";
import { videoPlatforms, type Objective, type Resource } from "@/lib/ideas";
import { assembleFromReading, faithful, normalizeReading, readingAsSegments, readingLines, readingSegments, readingTitle, scenesFromText, screenFromText, type Reading } from "@/lib/leitura";
import { memoryLines } from "@/lib/memoria";
import { JEITO_COLUMNS, jeitoFromRow, likesHumor } from "@/lib/jeito";
import { PASTE_MAX_CHARS, assembleBlocks, fallbackBlocks, scriptFacts, segmentScript, segmentsText } from "@/lib/organizar";
import { context, tag, usesHumor } from "@/lib/prompts/base";
import { draftRequest, storyRequest } from "@/lib/prompts/montagem";
import { assembleTask, castTag, organizerTask, personTag, readingTask, productTag, rewriteTask, suggestionsTask, videoTag } from "@/lib/prompts/tarefas";
import { firstNameOf, onCamera } from "@/lib/pessoas";
import { asksForScreenText, keepUnchanged, maxWords, mergeParts, normalizeDraft, normalizeRewrite, normalizeStory, normalizeSuggestions, polishBlock, scriptForPrompt, type ScriptBlock } from "@/lib/roteiro";
import type { Video } from "@/types/database";

function fail(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

function aiFailure(err: unknown) {
  if (err instanceof AiError && err.kind === "limit") {
    return fail("A IA está no limite de uso agora. Tente de novo em alguns minutos.", 503);
  }
  return fail("A IA não respondeu direito desta vez. Tente de novo.", 502);
}

type Mode = "rascunho" | "bloco" | "sugestoes" | "organizar" | "historia";

// O roteiro com a pessoa:
// - "historia": conta o vídeo inteiro, cena a cena, para a pessoa decidir antes do roteiro; com pedido, muda só o que foi pedido;
// - "rascunho": escreve o roteiro inteiro a partir da ideia escolhida;
// - "bloco": reescreve um bloco a pedido;
// - "sugestoes": revisa o roteiro e sugere mudanças por bloco (nada muda sem a pessoa tocar);
// - "organizar": a pessoa colou o próprio roteiro; a IA lê, estrutura e monta as partes (ver organize).
export async function POST(request: NextRequest) {
  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return fail("Entre na sua conta para continuar.", 401);

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const videoId = typeof body?.videoId === "string" ? body.videoId : "";
  const mode: Mode = (["bloco", "sugestoes", "organizar", "historia"] as const).find((m) => m === body?.mode) ?? "rascunho";
  const blockId = typeof body?.blockId === "string" ? body.blockId : "";
  const ask = typeof body?.request === "string" ? body.request.trim().slice(0, 300) : "";
  const titled = body?.title === true;
  const pasted = typeof body?.text === "string" ? body.text.slice(0, PASTE_MAX_CHARS) : "";
  if (!videoId) return fail("Vídeo não informado.", 400);
  if (mode === "bloco" && (!blockId || !ask)) return fail("Diga o que mudar nesta cena.", 400);
  if (mode === "organizar" && !pasted.trim()) return fail("Cole o seu roteiro para eu organizar.", 400);

  const [{ data: video }, { data: profile }, { data: current }, { data: memory }, { data: people }] = await Promise.all([
    supabase.from("videos").select("*").eq("id", videoId).maybeSingle(),
    supabase.from("creator_profiles").select(`niche, product, product_edge, display_name, ${JEITO_COLUMNS}`).maybeSingle(),
    supabase.from("script_blocks").select("*").eq("video_id", videoId).order("position"),
    supabase.from("creator_memory").select("items").maybeSingle(),
    supabase.from("video_people").select("name, role, roles").eq("video_id", videoId).order("created_at"),
  ]);
  if (!video) return fail("Vídeo não encontrado.", 404);
  const v = video as Video & { situation: string; payoff: string; brief: string };
  if ((mode === "rascunho" || mode === "bloco" || mode === "historia") && (!v.title || !v.hook)) return fail("Escolha uma ideia antes de escrever o roteiro.", 400);

  if (!hasAiProvider() && mode !== "organizar") return fail("O roteirista ainda não está configurado no servidor.", 503);

  if (mode === "organizar") return organize(supabase, v, pasted);

  const { data: allowed, error: quotaErr } = await supabase.rpc("consume_ai_call");
  if (quotaErr) return fail("Não foi possível falar com a IA agora.", 500);
  if (!allowed) return fail("Você usou todas as chamadas da IA de hoje. Amanhã tem mais.", 429);

  const objective = (v.objective ?? "crescer") as Objective;
  const log = aiLog(supabase);
  const memoryText = memoryLines(memory?.items);
  const jeito = jeitoFromRow(profile);
  const humor = usesHumor({ objective, texts: [likesHumor(jeito) ? "humor" : null, profile?.niche, v.brief, ask, ...memoryText] });
  const cast = castTag(profile?.display_name, people ?? []);
  // Para o acabamento do que a IA escreve: os nomes com maiúscula e quem é o "você" das ações.
  const eu = (people ?? []).find((p) => p.role === "eu");
  const myName = eu && eu.name.trim() && eu.name.trim() !== "Eu" ? eu.name : (profile?.display_name ?? "");
  const polish = {
    names: [...(people ?? []).filter((p) => p.role !== "eu").map((p) => p.name), myName].map((n) => firstNameOf(n ?? "")).filter(Boolean),
    me: myName.trim() && (!eu || onCamera(eu)) ? firstNameOf(myName) : null,
    // Quem aparece e pode ter fala, pelo primeiro nome.
    cast: [myName.trim() && (!eu || onCamera(eu)) ? firstNameOf(myName) : "", ...(people ?? []).filter((p) => p.role !== "eu" && onCamera(p)).map((p) => firstNameOf(p.name))].filter(Boolean),
  };
  const shared = [
    cast,
    videoTag({ objective, platforms: videoPlatforms(v), durationS: v.duration_s, resources: (v.resources ?? []) as Resource[] }),
    productTag(objective, { product: profile?.product, edge: profile?.product_edge }),
    personTag({ niche: profile?.niche, memory: memoryText, jeito }),
    tag("leitura", readingLines(v.script_reading)),
  ];

  const idea = {
    video: {
      objective,
      platforms: videoPlatforms(v),
      durationS: v.duration_s ?? 30,
      resources: (v.resources ?? []) as Resource[],
      brief: v.brief ?? "",
      title: v.title ?? "",
      hook: v.hook ?? "",
      situation: v.situation ?? "",
      payoff: v.payoff ?? "",
      formatSlug: v.format_slug,
    },
    person: { niche: profile?.niche ?? null, product: profile?.product, edge: profile?.product_edge, memory: memoryText, jeito },
    cast,
  };

  if (mode === "historia") {
    let story;
    let title = "";
    // A história parte do texto da própria pessoa quando ela trouxe a ideia e ainda não há pedido de mudança.
    const own = Boolean(titled && v.brief?.trim() && !ask);
    try {
      let raw: unknown = null;
      const result = await generateChecked(
        { ...storyRequest({ ...idea, ask, titled, own, seed: videoId }), log },
        {
          parse: (r) => {
            raw = r;
            return normalizeStory(r);
          },
          problems: (s) => storyProblems(s, { humor, ...(own ? { own: v.brief, points: normalizePoints((raw as { pontos?: unknown })?.pontos, v.brief) } : {}) }),
        },
      );
      story = result.value;
      const named = (raw as { title?: unknown } | null)?.title;
      if (titled && typeof named === "string") title = named.trim().slice(0, 140);
    } catch (err) {
      return aiFailure(err);
    }
    if (!story) return fail("A IA não trouxe a história desta vez. Tente de novo.", 502);
    // Pedido de mudança: o que ela não pediu para mudar volta a ser como estava, palavra por palavra.
    if (ask && v.hook) story = keepUnchanged({ hook: v.hook, situation: v.situation ?? "", payoff: v.payoff ?? "" }, story);
    const { error } = await supabase.from("videos").update(title ? { ...story, title } : story).eq("id", videoId);
    if (error) return fail("Não foi possível guardar a história.", 500);
    if (ask) await supabase.from("creator_signals").insert({ kind: "pedido_ideia", video_id: videoId, detail: { pedido: ask.slice(0, 160) } });
    return NextResponse.json({ story: title ? { ...story, title } : story });
  }

  if (mode === "rascunho") {
    const call = draftRequest(idea);
    let blocks: ScriptBlock[];
    try {
      const result = await generateChecked(
        { ...call, log },
        {
          parse: (r) => {
            // Texto na tela só se a ideia pediu: sem isso, a IA inventa um título diferente em cada cena.
            const screen = asksForScreenText(v.brief, v.hook, v.situation, v.payoff);
            const list = normalizeDraft(r).map((b) => polishBlock(screen ? b : { ...b, on_screen: "" }, polish));
            return list.length ? list : null;
          },
          problems: (list) => draftProblems(list, { maxWords: maxWords(v.duration_s ?? 30), cast: polish.cast, story: [v.hook, v.situation, v.payoff].filter(Boolean).join(" ") }),
        },
      );
      blocks = result.value ?? [];
    } catch (err) {
      return aiFailure(err);
    }
    if (blocks.length === 0) return fail("A IA não trouxe um roteiro desta vez. Tente de novo.", 502);

    const { data: saved, error } = await supabase.rpc("replace_script", { p_video_id: videoId, p_blocks: blocks });
    if (error) return fail("Não foi possível guardar o roteiro.", 500);
    const ordered = [...((saved ?? []) as (ScriptBlock & { position: number })[])].sort((a, b) => a.position - b.position);
    return NextResponse.json({ blocks: ordered });
  }

  const blocks = (current ?? []) as (ScriptBlock & { id: string })[];
  if (blocks.length === 0) return fail("O roteiro ainda está vazio.", 400);

  if (mode === "sugestoes") {
    const prompt = context([tag("roteiro", scriptForPrompt(blocks)), tag("briefing", v.brief), ...shared]);
    try {
      const result = normalizeSuggestions(await generateJson({ ...suggestionsTask({ objective, humor }), prompt, log }), blocks);
      return NextResponse.json({
        note: result.note,
        suggestions: result.suggestions.map((s) => ({ ...polishBlock(s, polish), blockId: blocks[s.block - 1].id })),
      });
    } catch (err) {
      return aiFailure(err);
    }
  }

  // Ajuste de uma cena inteira: as partes dela (fala, ação, fala…) vão juntas, como um bloco só.
  const ids: string[] = Array.isArray(body?.blockIds) ? body.blockIds.filter((x: unknown): x is string => typeof x === "string").slice(0, 20) : [blockId];
  const index = blocks.findIndex((x) => x.id === ids[0]);
  const parts = index === -1 ? [] : blocks.slice(index, index + ids.length);
  if (parts.length === 0 || parts.some((p, i) => p.id !== ids[i])) return fail("Cena não encontrada.", 404);
  if (parts.length > 1 && body?.preview !== true) return fail("Cena não encontrada.", 400);
  const scene = mergeParts(parts);

  const prompt = context([tag("pedido_agora", ask), tag("roteiro", scriptForPrompt([...blocks.slice(0, index), scene, ...blocks.slice(index + parts.length)], index)), ...shared]);
  let rewrite;
  try {
    rewrite = normalizeRewrite(await generateJson({ ...rewriteTask({ objective, humor }), prompt, log }));
  } catch (err) {
    return aiFailure(err);
  }
  if (!rewrite) return fail("A IA não trouxe a cena desta vez. Tente de novo.", 502);
  rewrite = polishBlock(rewrite, polish);
  // O ajuste não põe texto na tela onde não havia, a não ser que o pedido fale nisso.
  if (!scene.on_screen.trim() && !asksForScreenText(ask)) rewrite = { ...rewrite, on_screen: "" };

  // Ajuste para a pessoa escolher: volta o texto novo sem salvar. Ela decide entre o ajuste e o dela.
  if (body?.preview === true) {
    await supabase.from("creator_signals").insert({ kind: "pedido_bloco", video_id: videoId, detail: { pedido: ask.slice(0, 160), bloco: (blocks[index].label ?? "").slice(0, 60) } });
    return NextResponse.json({ preview: rewrite });
  }

  const { data: updated, error } = await supabase.from("script_blocks").update(rewrite).eq("id", blockId).select().single();
  if (error) return fail("Não foi possível guardar a cena.", 500);
  await supabase.from("creator_signals").insert({ kind: "pedido_bloco", video_id: videoId, detail: { pedido: ask.slice(0, 160), bloco: (blocks[index].label ?? "").slice(0, 60) } });
  return NextResponse.json({ block: updated });
}

// "Já tenho o roteiro", em duas chamadas que contam como uma na cota da pessoa:
// 1. a leitura: a IA estrutura o texto para si mesma (quem fala; fala, tela, ação, câmera; ortografia corrigida);
// 2. a montagem: com a leitura, a IA só diz a parte de cada item, e o app remonta.
// Se a leitura falhar ou reescrever em vez de corrigir, volta o caminho antigo (trechos com o texto original).
// Sem IA, sem chave ou sem cota, a divisão simples assume: o roteiro nunca se perde.
async function organize(supabase: Awaited<ReturnType<typeof createClient>>, v: Video & { brief: string }, pasted: string) {
  const segments = segmentScript(pasted);
  if (segments.length === 0) return fail("Cole o seu roteiro para eu organizar.", 400);

  let blocks: Omit<ScriptBlock, "id">[] | null = null;
  let reading: Reading | null = null;
  let title = "";
  if (hasAiProvider()) {
    const { data: allowed } = await supabase.rpc("consume_ai_call");
    if (allowed) {
      try {
        const read = normalizeReading(await generateJson({ ...readingTask(), prompt: tag("roteiro_colado", pasted), log: aiLog(supabase) }));
        // O texto dela confere a leitura: cenas pelas marcas (FLASHBACK, CORTE…) quando a IA não numerou,
        // e texto na tela só onde ela escreveu que é na tela.
        reading = read && faithful(read, pasted) ? scenesFromText(screenFromText(read, pasted), pasted) : null;
      } catch {
        reading = null;
      }
      try {
        const raw = reading
          ? await generateJson({ ...assembleTask(), prompt: context([tag("itens", readingSegments(reading)), tag("leitura", readingLines(reading))]), log: aiLog(supabase) })
          : await generateJson({ ...organizerTask(), prompt: tag("trechos", segmentsText(segments)), log: aiLog(supabase) });
        blocks = reading ? assembleFromReading(reading, raw) : assembleBlocks(segments, raw);
        // O título que a pessoa escreveu na primeira linha vale mais que o que a IA inventaria.
        const t = (raw as { title?: unknown })?.title;
        title = readingTitle(reading) || (typeof t === "string" ? t.trim().slice(0, 140) : "");
      } catch {
        blocks = null;
      }
    }
  }
  const final = blocks ?? fallbackBlocks(reading ? readingAsSegments(reading) : segments);

  const { data: saved, error } = await supabase.rpc("replace_script", { p_video_id: v.id, p_blocks: final });
  if (error) return fail("Não foi possível guardar o roteiro.", 500);

  // O vídeo ganha título, gancho, duração e "com mais gente" a partir do próprio roteiro:
  // quem colou o roteiro só respondeu onde ele vai sair. A leitura fica guardada para os outros passos.
  const firstWords = (final[0].speech || final[0].on_screen || final[0].action).replace(/\s+/g, " ").trim();
  const facts = scriptFacts(final);
  await supabase
    .from("videos")
    .update({
      title: v.title || title || firstWords.split(" ").slice(0, 6).join(" "),
      hook: v.hook || firstWords.slice(0, 300),
      duration_s: v.duration_s ?? facts.durationS,
      resources: v.resources?.length ? v.resources : facts.resources,
      brief: pasted,
      script_reading: reading,
      start_door: "roteiro",
      stage: v.stage === "ideia" ? "roteiro" : v.stage,
    })
    .eq("id", v.id);
  await supabase.from("creator_signals").insert({ kind: "roteiro_colado", video_id: v.id, detail: { inicio: pasted.replace(/\s+/g, " ").trim().slice(0, 300) } });

  const ordered = [...((saved ?? []) as (ScriptBlock & { position: number })[])].sort((a, b) => a.position - b.position);
  return NextResponse.json({ blocks: ordered, organized: blocks !== null });
}
