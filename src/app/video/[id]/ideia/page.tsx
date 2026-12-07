"use client";

import { use, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowUp, Check, Pencil } from "lucide-react";
import { Explain } from "@/components/gravai/explain";
import { ReportAi } from "@/components/gravai/denunciar";
import { BriefBox, OwnIdeaBox, PasteBox } from "@/components/gravai/portas";
import { SaveButton } from "@/components/gravai/guardar";
import { StepHeader } from "@/components/gravai/step-header";
import { STEPS, Thinking } from "@/components/gravai/thinking";
import { parseNames } from "@/lib/pessoas";
import { createClient } from "@/lib/supabase/client";
import { findFormat } from "@/lib/formats";
import {
  DURATIONS,
  OBJECTIVES,
  PLATFORMS,
  NICHE_EXAMPLES,
  nicheInSentence,
  PLACES,
  QUICK_IDEAS,
  RESOURCES,
  WHO,
  withoutWho,
  durationLabel,
  mainPlatform,
  mixesOrientation,
  nextQuestion,
  platformsLabel,
  questionsFor,
  samePlaces,
  videoPlatforms,
  withPlaces,
  withWho,
  type Answers,
  type Platform,
  type QuestionId,
  type StartDoor,
  type Resource,
} from "@/lib/ideas";
import { logSignal } from "@/lib/sinais";
import { cn } from "@/lib/utils";
import type { Video, VideoIdea } from "@/types/database";

const QUESTIONS: Record<QuestionId, string> = {
  niche: "Sobre o que é o seu perfil?",
  objective: "Qual o objetivo deste vídeo?",
  produto: "O que você vende ou divulga, e por que alguém compraria?",
  platform: "Onde ele vai sair? Pode marcar mais de um.",
  duration: "E quanto tempo, mais ou menos?",
  resources: "Quantas pessoas aparecem e onde?",
};

const chip =
  "min-h-11 rounded-full border border-input bg-card px-4 text-sm font-semibold whitespace-nowrap transition-colors";
const chipOn = "border-foreground bg-foreground text-background";

function answerText(q: QuestionId, a: Answers): string {
  switch (q) {
    case "niche":
      return a.niche ?? "";
    case "objective":
      return a.objective ? OBJECTIVES[a.objective] : "";
    case "produto":
      return [a.product, a.productEdge].filter(Boolean).join(" · ");
    case "platform":
      return platformsLabel(a.platforms);
    case "duration":
      return a.durationS ? durationLabel(a.durationS) : "";
    case "resources":
      return [a.resources.some((r) => WHO.includes(r)) ? null : "Ainda não sei", ...a.resources.map((r) => RESOURCES[r])].filter(Boolean).join(" · ");
  }
}

function Assistant({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="label-set flex items-center gap-1.5">
        <span className="size-2 rounded-full bg-rec" aria-hidden="true" />
        Gravaí
      </span>
      <div className="text-base leading-relaxed">{children}</div>
    </div>
  );
}

// Resposta da pessoa. Tocar nela (ou em "Mudar", ao lado) reabre a pergunta no mesmo lugar.
// A nota explica o que já veio preenchido (ex.: o nicho, que vem do perfil).
function Mine({ text, onClick, note }: { text: string; onClick?: () => void; note?: string }) {
  return (
    <div className="flex max-w-[92%] flex-col items-end gap-1 self-end">
      <div className="flex items-center gap-2.5">
        {onClick && (
          <button type="button" onClick={onClick} className="flex min-h-11 items-center gap-1 text-sm text-muted-foreground">
            <Pencil className="size-3.5" strokeWidth={2} aria-hidden="true" />
            Mudar
          </button>
        )}
        <button
          type="button"
          onClick={onClick}
          disabled={!onClick}
          aria-label={onClick ? `Mudar resposta: ${text}` : undefined}
          className="rounded-[14px_14px_4px_14px] bg-primary px-3.5 py-3 text-left text-[15px] leading-snug text-primary-foreground"
        >
          {text}
        </button>
      </div>
      {note && onClick && <span className="text-xs text-muted-foreground">{note}</span>}
    </div>
  );
}

export default function IdeiaPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const searchParams = useSearchParams();

  const [loaded, setLoaded] = useState(false);
  const [answers, setAnswers] = useState<Answers>({ niche: null, objective: null, platforms: [], durationS: null, resources: [] });
  const [editing, setEditing] = useState<QuestionId | null>(null);
  const [nicheDraft, setNicheDraft] = useState("");
  const [resourcesDraft, setResourcesDraft] = useState<Resource[]>([]);
  const [whoUnknown, setWhoUnknown] = useState(false); // "Ainda não sei" não fica salvo como recurso
  const [guestNames, setGuestNames] = useState("");
  const [platformsDraft, setPlatformsDraft] = useState<Platform[]>([]);
  const [productDraft, setProductDraft] = useState({ product: "", edge: "" });
  const [door, setDoor] = useState<StartDoor>("zero");
  const [brief, setBrief] = useState("");
  const [ideas, setIdeas] = useState<VideoIdea[]>([]);
  // Ideias chegando, ainda sem id: aparecem uma a uma enquanto a IA escreve, sem botões ativos.
  const [incoming, setIncoming] = useState<Pick<VideoIdea, "title" | "hook" | "situation" | "format_slug">[]>([]);
  // Andamento da rodada: quantas a IA já escreveu e se o juiz já está escolhendo as 5.
  const [pool, setPool] = useState<{ made: number; total: number; judging: boolean } | null>(null);
  const [requests, setRequests] = useState<Record<number, string>>({});
  const [ask, setAsk] = useState("");
  const [adjusting, setAdjusting] = useState<string | null>(null); // a ideia com a caixa de ajuste aberta
  const [adjustText, setAdjustText] = useState("");
  const adjustBox = useRef<HTMLTextAreaElement>(null);
  // O foco vai para a caixa só quando ela abre; atualizar a tela depois não pode puxar o teclado de volta.
  useEffect(() => {
    if (!adjusting) return;
    adjustBox.current?.focus({ preventScroll: true });
    adjustBox.current?.scrollIntoView({ block: "center" });
  }, [adjusting]);
  const [knowsYou, setKnowsYou] = useState(false);
  const [busy, setBusy] = useState<"ideas" | "choose" | "save" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);
  const autoAsked = useRef(false);
  // Campo do nicho: ao mudar a resposta ou tocar numa sugestão, o cursor fica piscando no fim,
  // para mostrar que dá para escrever com as próprias palavras.
  const nicheInput = useRef<HTMLInputElement>(null);
  const focusNiche = () =>
    setTimeout(() => {
      const el = nicheInput.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(el.value.length, el.value.length);
    }, 0);
  // Rodada nova de ideias: a tela para no começo dela, não no fim da página.
  const jumpToRound = useRef<number | null>(null);

  useEffect(() => {
    Promise.all([
      createClient().from("videos").select("*").eq("id", id).maybeSingle(),
      createClient().from("creator_profiles").select("niche, product, product_edge").maybeSingle(),
      createClient().from("video_ideas").select("*").eq("video_id", id).order("round").order("created_at"),
      createClient().from("creator_memory").select("items").maybeSingle(),
    ]).then(([v, p, i, m]) => {
      if (v.error || !v.data) {
        setError("Não encontramos este vídeo.");
        setLoaded(true);
        return;
      }
      const video = v.data as Video;
      setDoor(video.start_door ?? "zero");
      setBrief(video.brief ?? "");
      setProductDraft({ product: p.data?.product ?? "", edge: p.data?.product_edge ?? "" });
      setAnswers({
        niche: p.data?.niche ?? null,
        objective: video.objective,
        product: p.data?.product ?? null,
        productEdge: p.data?.product_edge ?? null,
        platforms: videoPlatforms(video),
        durationS: video.duration_s,
        resources: video.resources ?? [],
      });
      setIdeas((i.data ?? []) as VideoIdea[]);
      setKnowsYou(Array.isArray(m.data?.items) && m.data.items.length > 0);
      setLoaded(true);
    });
  }, [id]);

  const question = editing ?? nextQuestion(answers, door);

  // Pedido: "outras ideias", um botão rápido, um pedido escrito, ou "mais assim" (like) sobre uma ideia.
  const requestIdeas = useCallback(
    async (request?: string, like?: string) => {
      setAdjusting(null);
      setBusy("ideas");
      setError(null);
      setIncoming([]);
      setPool(null);
      const res = await fetch("/api/ideias", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoId: id, request, like }),
      }).catch(() => null);
      if (!res?.ok || !res.body) {
        const body = await res?.json().catch(() => null);
        setError(body?.error ?? "Sem conexão. Tente de novo.");
        setBusy(null);
        return;
      }
      // Linhas de JSON: "idea" a cada ideia pronta, "done" com as guardadas, ou "error".
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let finished = false;
      while (!finished) {
        const { value, done } = await reader.read().catch(() => ({ value: undefined, done: true }));
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          const event = JSON.parse(line) as { type: string; idea?: VideoIdea; ideas?: VideoIdea[]; error?: string; made?: number; total?: number };
          if (event.type === "idea" && event.idea) setIncoming((list) => [...list, event.idea!]);
          if (event.type === "progress") setPool({ made: event.made ?? 0, total: event.total ?? 10, judging: false });
          if (event.type === "judging") setPool({ made: event.made ?? 10, total: event.made ?? 10, judging: true });
          if (event.type === "error") {
            setError(event.error ?? "A IA não respondeu direito desta vez. Tente de novo.");
            finished = true;
          }
          if (event.type === "done" && event.ideas) {
            const fresh = event.ideas;
            const said = like ? `Mais assim: ${like}` : request;
            if (said && fresh[0]) setRequests((r) => ({ ...r, [fresh[0].round]: said }));
            if (fresh[0]) jumpToRound.current = fresh[0].round;
            setIdeas((prev) => [...prev, ...fresh]);
            setAsk("");
            finished = true;
          }
        }
      }
      setIncoming([]);
      setPool(null);
      setBusy(null);
    },
    [id],
  );

  // Vindo de "Usar este formato", com todas as respostas, o Gravaí já sugere naquele formato.
  // Nos outros casos, a porta "Do zero" mostra antes a caixa do briefing (opcional).
  useEffect(() => {
    if (loaded && !question && ideas.length === 0 && !autoAsked.current && searchParams.get("formato")) {
      autoAsked.current = true;
      // Vindo de "Usar este formato", a primeira rodada já usa o formato escolhido.
      const chosen = findFormat(searchParams.get("formato"));
      requestIdeas(chosen ? `Quero ideias no formato “${chosen.name}”.` : undefined);
    }
  }, [loaded, question, ideas.length, requestIdeas, searchParams]);

  useEffect(() => {
    const round = jumpToRound.current;
    if (round !== null) {
      jumpToRound.current = null;
      document.getElementById(`rodada-${round}`)?.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [ideas.length, question, busy]);

  // Os nomes entram antes do roteiro: é com eles que a IA escreve. Não atrapalha seguir se falhar.
  async function addGuests() {
    if (!resourcesDraft.includes("com_alguem") || !guestNames.trim()) return;
    const db = createClient();
    const { data } = await db.from("video_people").select("name").eq("video_id", id);
    const names = parseNames(guestNames, ((data ?? []) as { name: string }[]).map((p) => p.name));
    if (names.length) await db.from("video_people").insert(names.map((name) => ({ video_id: id, name, role: "ator" })));
  }

  async function save(q: QuestionId, patch: Partial<Answers>) {
    setBusy("save");
    setError(null);
    const { error } =
      q === "niche"
        ? await createClient().from("creator_profiles").upsert({ niche: patch.niche }, { onConflict: "user_id" })
        : q === "produto"
          ? await createClient().from("creator_profiles").upsert({ product: patch.product, product_edge: patch.productEdge }, { onConflict: "user_id" })
          : await createClient()
            .from("videos")
            .update(
              q === "objective"
                ? { objective: patch.objective }
                : q === "platform"
                  ? { platforms: patch.platforms, platform: mainPlatform(patch.platforms ?? []) }
                  : q === "duration"
                    ? { duration_s: patch.durationS }
                    : { resources: patch.resources },
            )
            .eq("id", id);
    setBusy(null);
    if (error) {
      setError("Não deu para salvar. Tente de novo.");
      return;
    }
    setAnswers((a) => ({ ...a, ...patch }));
    setEditing(null);
  }

  function edit(q: QuestionId) {
    if (busy) return;
    if (q === "niche") {
      setNicheDraft(answers.niche ?? "");
      focusNiche();
    }
    if (q === "resources") {
      setResourcesDraft(answers.resources);
      setWhoUnknown(answers.resources.length > 0 && !answers.resources.some((r) => WHO.includes(r)));
      setGuestNames("");
    }
    if (q === "platform") setPlatformsDraft(answers.platforms);
    if (q === "produto") setProductDraft({ product: answers.product ?? "", edge: answers.productEdge ?? "" });
    setEditing(q);
  }

  async function choose(idea: VideoIdea) {
    setBusy("choose");
    setError(null);
    const { error } = await createClient().rpc("choose_idea", { p_idea_id: idea.id });
    if (error) {
      setBusy(null);
      setError("Não deu para escolher esta ideia. Tente de novo.");
      return;
    }
    logSignal(
      "ideia_escolhida",
      {
        title: idea.title,
        format: findFormat(idea.format_slug)?.name,
        ignored: ideas.filter((i) => i.round === idea.round && i.id !== idea.id).map((i) => i.title),
      },
      id,
    );
    // Escolheu: segue direto para o roteiro (a visão geral do vídeo fica no ícone do topo).
    router.push(`/video/${id}/roteiro?historia=1`);
  }

  const rounds = [...new Set(ideas.map((i) => i.round))];

  return (
    <div className="flex min-h-dvh flex-col">
      <StepHeader step="ideia" backHref="/inicio" videoId={id} />

      <div className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-5 px-5 pb-48 pt-5">
        {!loaded && <p className="label-set text-muted-foreground">Carregando…</p>}

        {loaded && (
          <Assistant>
            {door === "ideia"
              ? "Bora deixar a sua ideia pronta para gravar. Antes, umas perguntas rápidas sobre o vídeo."
              : door === "roteiro"
                ? "Bora organizar o seu roteiro. Só me diz onde ele vai sair."
                : knowsYou
                  ? "Bora achar a ideia. Já sei um pouco do que você curte, então elas vêm mais com a sua cara."
                  : "Bora achar a ideia. Umas perguntas rápidas e eu te trago sugestões."}
          </Assistant>
        )}

        {loaded &&
          questionsFor(door).map((q) => {
            if (q === question) {
              return (
                <div key={q} className="flex flex-col gap-3">
            <Assistant>{QUESTIONS[question]}</Assistant>

            {question === "niche" && (
              <form
                className="flex flex-col gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (nicheDraft.trim()) save("niche", { niche: nicheDraft.trim().slice(0, 120) });
                }}
              >
                <div className="scroll-row -mx-5 flex gap-2 overflow-x-auto px-5 py-1">
                  {NICHE_EXAMPLES.map((n) => (
                    <button
                      key={n}
                      type="button"
                      aria-pressed={nicheDraft.trim().toLowerCase() === n.toLowerCase()}
                      className={cn(chip, nicheDraft.trim().toLowerCase() === n.toLowerCase() && chipOn)}
                      onClick={() => {
                        setNicheDraft(n);
                        focusNiche();
                      }}
                    >
                      {n}
                    </button>
                  ))}
                </div>
                <label htmlFor="nicho" className="sr-only">
                  Seu nicho
                </label>
                <div className="flex gap-2">
                  <input
                    ref={nicheInput}
                    id="nicho"
                    value={nicheDraft}
                    onChange={(e) => setNicheDraft(e.target.value)}
                    maxLength={120}
                    placeholder="Ou escreva com suas palavras"
                    className="min-h-12 flex-1 rounded-full border border-input bg-card px-4 text-base outline-none focus:border-foreground"
                  />
                  <button
                    type="submit"
                    disabled={!nicheDraft.trim() || busy !== null}
                    className="min-h-12 rounded-full bg-primary px-5 font-bold text-primary-foreground disabled:opacity-40"
                  >
                    Pronto
                  </button>
                </div>
              </form>
            )}

            {question === "objective" && (
              <div className="flex flex-col gap-2">
              <div className="flex flex-wrap gap-2">
                {(Object.keys(OBJECTIVES) as (keyof typeof OBJECTIVES)[]).map((o) => (
                  <button key={o} type="button" disabled={busy !== null} className={cn(chip, answers.objective === o && chipOn)} onClick={() => save("objective", { objective: o })}>
                    {OBJECTIVES[o]}
                  </button>
                ))}
              </div>
              <p className="text-sm text-muted-foreground">Toque em uma opção para seguir.</p>
              </div>
            )}

            {question === "produto" && (
              <form
                className="flex flex-col gap-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (productDraft.product.trim() && productDraft.edge.trim())
                    save("produto", { product: productDraft.product.trim().slice(0, 200), productEdge: productDraft.edge.trim().slice(0, 200) });
                }}
              >
                <label className="flex flex-col gap-1.5 text-sm font-semibold">
                  O que você vende ou divulga
                  <input
                    value={productDraft.product}
                    onChange={(e) => setProductDraft((d) => ({ ...d, product: e.target.value }))}
                    maxLength={200}
                    placeholder="Ex.: bolo de pote caseiro, entrega no bairro"
                    className="min-h-12 rounded-xl border border-input bg-card px-4 text-base font-normal outline-none focus:border-foreground"
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-sm font-semibold">
                  Por que comprar de você
                  <input
                    value={productDraft.edge}
                    onChange={(e) => setProductDraft((d) => ({ ...d, edge: e.target.value }))}
                    maxLength={200}
                    placeholder="Ex.: feito no dia, recheio que não enjoa"
                    className="min-h-12 rounded-xl border border-input bg-card px-4 text-base font-normal outline-none focus:border-foreground"
                  />
                </label>
                <button
                  type="submit"
                  disabled={!productDraft.product.trim() || !productDraft.edge.trim() || busy !== null}
                  className="mt-2 min-h-13 w-full rounded-full bg-primary font-bold text-primary-foreground disabled:opacity-40"
                >
                  Pronto, seguir
                </button>
              </form>
            )}

            {question === "platform" && (
              <div className="flex flex-col gap-3">
                <div className="flex flex-wrap gap-2">
                  {(Object.keys(PLATFORMS) as Platform[]).map((p) => {
                    const on = platformsDraft.includes(p);
                    return (
                      <button
                        key={p}
                        type="button"
                        aria-pressed={on}
                        className={cn(chip, on && chipOn)}
                        onClick={() => setPlatformsDraft((d) => (on ? d.filter((x) => x !== p) : [...d, p]))}
                      >
                        {PLATFORMS[p]}
                      </button>
                    );
                  })}
                </div>
                {mixesOrientation(platformsDraft) && (
                  <p className="text-sm leading-relaxed text-muted-foreground">Vou planejar em pé (vertical): no YouTube ele entra como Short.</p>
                )}
                <button
                  type="button"
                  disabled={platformsDraft.length === 0 || busy !== null}
                  onClick={() => save("platform", { platforms: platformsDraft })}
                  className="mt-2 min-h-13 w-full rounded-full bg-primary font-bold text-primary-foreground disabled:opacity-40"
                >
                  Pronto, seguir
                </button>
              </div>
            )}

            {question === "duration" && (
              <div className="flex flex-col gap-2">
              <div className="flex flex-wrap gap-2">
                {DURATIONS.map((d) => (
                  <button key={d} type="button" disabled={busy !== null} className={cn(chip, "font-mono", answers.durationS === d && chipOn)} onClick={() => save("duration", { durationS: d })}>
                    {durationLabel(d)}
                  </button>
                ))}
              </div>
              <p className="text-sm text-muted-foreground">Toque em uma opção para seguir.</p>
              </div>
            )}

            {question === "resources" && (
              <div className="flex flex-col gap-4">
                <div role="group" aria-labelledby="quem-grava" className="flex flex-col gap-2">
                  <span id="quem-grava" className="text-sm font-semibold">
                    Quantas pessoas aparecem?
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {WHO.map((r) => {
                      const on = resourcesDraft.includes(r);
                      return (
                        <button key={r} type="button" aria-pressed={on} className={cn(chip, on && chipOn)} onClick={() => {
                            setWhoUnknown(false);
                            setResourcesDraft((d) => withWho(d, r));
                          }}>
                          {RESOURCES[r]}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      aria-pressed={whoUnknown}
                      className={cn(chip, whoUnknown && chipOn)}
                      onClick={() => {
                        setWhoUnknown(true);
                        setResourcesDraft(withoutWho);
                      }}
                    >
                      Ainda não sei
                    </button>
                  </div>
                  {resourcesDraft.includes("com_alguem") && (
                    <label className="mt-1 flex flex-col gap-1.5">
                      <span className="text-sm font-semibold">Quem aparece com você? (opcional)</span>
                      <input
                        value={guestNames}
                        maxLength={200}
                        autoCapitalize="words"
                        onChange={(e) => setGuestNames(e.target.value)}
                        placeholder="Ana, João"
                        className="min-h-12 w-full rounded-xl border border-input bg-card px-3.5 text-base outline-none focus:border-foreground"
                      />
                    </label>
                  )}
                </div>
                <div role="group" aria-labelledby="onde-grava" className="flex flex-col gap-2">
                  <span id="onde-grava" className="text-sm font-semibold">
                    Onde
                  </span>
                  <div className="flex flex-wrap gap-2">
                    {PLACES.map((p) => {
                      const on = samePlaces(resourcesDraft, p.value);
                      return (
                        <button key={p.label} type="button" aria-pressed={on} className={cn(chip, on && chipOn)} onClick={() => setResourcesDraft((d) => withPlaces(d, p.value))}>
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
                <button
                  type="button"
                  disabled={(!whoUnknown && !resourcesDraft.some((r) => WHO.includes(r))) || resourcesDraft.every((r) => WHO.includes(r)) || busy !== null}
                  onClick={async () => {
                    await addGuests();
                    await save("resources", { resources: resourcesDraft });
                  }}
                  className="mt-2 min-h-13 w-full rounded-full bg-primary font-bold text-primary-foreground disabled:opacity-40"
                >
                  Pronto, seguir
                </button>
              </div>
            )}

              {editing === q && (
                <button type="button" onClick={() => setEditing(null)} className="flex min-h-11 items-center self-start text-sm text-muted-foreground underline">
                  Manter como estava
                </button>
              )}
                </div>
              );
            }
            if (q === "produto" && answers.objective !== "vender") return null;
            if (!answerText(q, answers)) return null;
            return (
              <div key={q} className="flex flex-col gap-3">
                <p className="text-sm text-muted-foreground">{QUESTIONS[q]}</p>
                <Mine
                  text={answerText(q, answers)}
                  onClick={busy ? undefined : () => edit(q)}
                  note={q === "niche" || q === "produto" ? "Veio do seu perfil" : undefined}
                />
              </div>
            );
          })}

        {loaded && !question && door === "ideia" && <OwnIdeaBox videoId={id} initial={brief} />}
        {loaded && !question && door === "roteiro" && <PasteBox videoId={id} initial="" />}
        {loaded && !question && door === "zero" && rounds.length === 0 && busy !== "ideas" && !searchParams.get("formato") && (
          <BriefBox videoId={id} initial={brief} busy={busy !== null} onReady={() => requestIdeas()} />
        )}

        {door === "zero" && !question && rounds.length > 0 && (
          <div className="flex flex-col gap-1">
            <Assistant>
              Separei estas para quem fala de <strong>{nicheInSentence(answers.niche ?? "")}</strong>. Escolha uma ou peça outras.
            </Assistant>
          </div>
        )}

        {door === "zero" &&
          !question &&
          rounds.map((round) => (
            <div key={round} id={`rodada-${round}`} className="flex scroll-mt-32 flex-col gap-3.5">
              {requests[round] && <Mine text={requests[round]} />}
              {ideas
                .filter((i) => i.round === round)
                .map((idea, i) => {
                  const best = i === 0;
                  return (
                    <article key={idea.id} className={cn("flex flex-col gap-2.5 rounded-2xl bg-card p-4", best && "border-[1.5px] border-foreground")}>
                      {best && <span className="label-set text-muted-foreground">Mais forte</span>}
                      <h2 className="idea-title">{idea.title}</h2>
                      {idea.situation && <p className="text-[15px] leading-relaxed">{idea.situation}</p>}
                      {/* O final é a graça do vídeo: sem ele, nenhuma ideia dá para escolher. Fica à vista, sem toque. */}
                      {idea.payoff && (
                        <p className="text-[15px] leading-relaxed">
                          <span className="text-muted-foreground">Termina:</span> {idea.payoff}
                        </p>
                      )}
                      {(idea.payoff || idea.why) && (
                        <Explain id="ideia-porque" question="Por que funciona?" closed>
                          {idea.why}
                          <ReportAi area="ideia" content={[idea.title, idea.hook, idea.situation, idea.payoff].filter(Boolean).join("\n")} refId={id} label="Denunciar esta ideia" />
                        </Explain>
                      )}
                      <div className="flex gap-2">
                        <button
                          type="button"
                          disabled={busy !== null}
                          onClick={() => choose(idea)}
                          className="min-h-12 flex-1 rounded-full bg-primary font-bold text-primary-foreground disabled:opacity-40"
                        >
                          {idea.chosen ? "Seguir com esta" : "Quero essa"}
                        </button>
                        <SaveButton
                          solid
                          idea={{
                            source: "video",
                            source_id: idea.id,
                            title: idea.title,
                            format_slug: idea.format_slug,
                            hook: idea.hook,
                            situation: idea.situation ?? "",
                            payoff: idea.payoff ?? "",
                            why: idea.why,
                          }}
                        />
                      </div>
                      <div className="flex justify-center gap-6 text-sm font-semibold">
                        <button type="button" disabled={busy !== null} onClick={() => requestIdeas(undefined, idea.title)} className="min-h-11 underline disabled:opacity-40">
                          Parecidas com esta
                        </button>
                        <button
                          type="button"
                          disabled={busy !== null}
                          aria-expanded={adjusting === idea.id}
                          onClick={() => {
                            setAdjusting((current) => (current === idea.id ? null : idea.id));
                            setAdjustText("");
                          }}
                          className="min-h-11 underline disabled:opacity-40"
                        >
                          Ajustar
                        </button>
                      </div>
                      {adjusting === idea.id && (
                        <form
                          className="flex items-end gap-2"
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!adjustText.trim() || busy) return;
                            requestIdeas(`Ajuste a ideia "${idea.title}": ${adjustText.trim()}`);
                            setAdjusting(null);
                          }}
                        >
                          <label className="sr-only" htmlFor={`ajustar-${idea.id}`}>
                            O que mudar nesta ideia?
                          </label>
                          <textarea
                            id={`ajustar-${idea.id}`}
                            ref={adjustBox}
                            rows={1}
                            value={adjustText}
                            maxLength={1500}
                            onChange={(e) => setAdjustText(e.target.value)}
                            placeholder="O que mudar nesta ideia?"
                            className="field-sizing-content max-h-60 min-h-12 min-w-0 flex-1 resize-none rounded-xl border border-input bg-background px-3.5 py-3 text-base leading-snug outline-none focus:border-foreground"
                          />
                          <button type="submit" aria-label="Pedir o ajuste" disabled={!adjustText.trim() || busy !== null} className="flex size-12 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground disabled:opacity-40">
                            <ArrowUp className="size-5" strokeWidth={1.75} aria-hidden="true" />
                          </button>
                        </form>
                      )}
                    </article>
                  );
                })}
            </div>
          ))}

        {door === "zero" && !question && rounds.length > 0 && (
          <div className="scroll-row -mx-5 flex gap-2 overflow-x-auto px-5 py-1">
            {QUICK_IDEAS[answers.objective ?? "crescer"].map((r) => (
              <button key={r} type="button" disabled={busy !== null} className={chip} onClick={() => requestIdeas(r)}>
                {r}
              </button>
            ))}
          </div>
        )}

        {busy === "ideas" && (
          <div className="flex flex-col gap-3.5">
            {incoming.map((idea, i) => (
              <article key={`${i}-${idea.title}`} className={cn("flex flex-col gap-2.5 rounded-2xl bg-card p-4", i === 0 && "border-[1.5px] border-foreground")}>
                {i === 0 && <span className="label-set text-muted-foreground">Mais forte</span>}
                <h2 className="idea-title">{idea.title}</h2>
                {idea.situation && <p className="text-[15px] leading-relaxed">{idea.situation}</p>}
              </article>
            ))}
            <div className="flex flex-col gap-2 rounded-2xl border-[1.5px] border-dashed border-input p-4">
              {pool?.judging ? (
                <>
                  <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
                    <Check className="size-4" strokeWidth={2.5} aria-hidden="true" />
                    Pensei em {pool.made} ideias
                  </p>
                  <p className="label-set">
                    <Thinking label="Escolhendo as 5 que mais combinam com você" />
                  </p>
                </>
              ) : (
                <p className="label-set text-muted-foreground">
                  {pool && pool.made > 0 ? (
                    <Thinking label={`Pensando nas ideias: ${pool.made} de ${pool.total}`} />
                  ) : (
                    <Thinking label="Pensando nas ideias" steps={STEPS.ideias} />
                  )}
                </p>
              )}
              <span className="h-2 w-3/4 rounded-full bg-input" aria-hidden="true" />
              <span className="h-2 w-1/2 rounded-full bg-input" aria-hidden="true" />
            </div>
          </div>
        )}
        {error && (
          <div role="alert" className="flex flex-col items-start gap-2 rounded-2xl border border-destructive/40 bg-card p-4 text-sm text-destructive">
            {error}
            {door === "zero" && !question && busy === null && (
              <button type="button" onClick={() => requestIdeas()} className="min-h-11 font-semibold text-foreground underline">
                Tentar de novo
              </button>
            )}
          </div>
        )}
        <div ref={bottom} />
      </div>

      {door === "zero" && !question && rounds.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card pb-[env(safe-area-inset-bottom)]">
          <form
            className="mx-auto flex max-w-lg flex-col gap-2.5 px-4 py-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (ask.trim() && !busy) requestIdeas(ask.trim());
            }}
          >
            <div className="flex items-center gap-2">
              <label htmlFor="pedido" className="sr-only">
                Peça algo ao Gravaí
              </label>
              <input
                id="pedido"
                value={ask}
                onChange={(e) => setAsk(e.target.value)}
                maxLength={1500}
                placeholder="Escreva ou peça algo…"
                className="min-h-12 flex-1 rounded-full border border-input bg-muted px-4 text-base outline-none focus:border-foreground"
              />
              <button
                type="submit"
                aria-label="Enviar"
                disabled={!ask.trim() || busy !== null}
                className="flex size-12 items-center justify-center rounded-full bg-primary text-primary-foreground disabled:opacity-40"
              >
                <ArrowUp className="size-5" strokeWidth={1.75} aria-hidden="true" />
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
