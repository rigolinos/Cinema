"use client";

import { use, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useConfirm } from "@/components/gravai/confirm";
import { ReportAi } from "@/components/gravai/denunciar";
import { ArrowDown, ArrowUp, ArrowUpDown, Check, ChevronDown, CircleHelp, Clapperboard, Copy, GripVertical, MessageSquare, MoreHorizontal, Plus, Sparkles, Trash2, Type } from "lucide-react";
import { StepHeader } from "@/components/gravai/step-header";
import { useLeave } from "@/components/gravai/voltar";
import { STEPS, Thinking } from "@/components/gravai/thinking";
import { Folha } from "@/components/gravai/folha";
import { isMe, speechLines } from "@/lib/convidado";
import { firstNameOf } from "@/lib/pessoas";
import { castOf, isSolo, shootingOrder, withOtherPeople, type Shot } from "@/lib/planos";
import { logSignal } from "@/lib/sinais";
import { createClient } from "@/lib/supabase/client";
import { QUICK_BLOCK, durationLabel, type Objective } from "@/lib/ideas";
import {
  BLOCK_KINDS,
  dialogueOf,
  missingCall,
  partsFromItems,
  reshapeScene,
  sceneGroups,
  sceneHeading,
  sceneItems,
  scriptAsText,
  speakerOf,
  storyFromText,
  storyText,
  type SceneItem,
  type ScriptBlock,
  type StoryParts,
  type Suggestion,
} from "@/lib/roteiro";
import { cn } from "@/lib/utils";
import type { Video } from "@/types/database";

type Block = ScriptBlock & { id: string; position: number; person_id?: string | null };
type Person = { id: string; name: string; role: string; roles?: string[] | null };
type Field = "speech" | "on_screen" | "action";
type BlockSuggestion = Suggestion & { blockId: string };

const input =
  "w-full rounded-xl border border-input bg-background px-3.5 py-3 text-base leading-relaxed outline-none focus:border-foreground";
// Sem caixa: o texto aparece como numa folha de roteiro, e uma linha fina mostra onde se está escrevendo.
const bareInput = "w-full border-b border-transparent bg-transparent pb-0.5 text-base leading-relaxed outline-none placeholder:text-muted-foreground/70 focus:border-input";
const menuItem = "flex min-h-12 items-center gap-2.5 px-4 text-left text-sm font-semibold";

// Caixa de texto que cresce com o que está escrito: nada fica escondido nem cortado.
function GrowingText({
  bare = false,
  inputRef,
  ...props
}: React.TextareaHTMLAttributes<HTMLTextAreaElement> & { value: string; bare?: boolean; inputRef?: (el: HTMLTextAreaElement | null) => void }) {
  const ref = useRef<HTMLTextAreaElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${el.scrollHeight + 2}px`;
  }, [props.value]);
  return (
    <textarea
      ref={(el) => {
        ref.current = el;
        inputRef?.(el);
      }}
      rows={1}
      {...props}
      className={cn(bare ? bareInput : input, "resize-none overflow-hidden", props.className)}
    />
  );
}

// A história em texto corrido, sem títulos: a pessoa lê e muda como um texto qualquer.
function StoryEditor({ text, onChange, onBlur }: { text: string; onChange: (text: string) => void; onBlur: () => void }) {
  return (
    <div className="rounded-2xl bg-card p-4">
      <GrowingText
        bare
        aria-label="A história"
        value={text}
        maxLength={1500}
        placeholder="Como o vídeo começa, o que acontece e como termina."
        onChange={(e) => onChange(e.target.value)}
        onBlur={onBlur}
        className="text-[17px] leading-relaxed"
      />
    </div>
  );
}

// Mudar a história com uma frase, sem precisar reescrever à mão.
function StoryAsk({ busy, onAsk }: { busy: boolean; onAsk: (request: string) => Promise<void> }) {
  const [ask, setAsk] = useState("");
  return (
    <form
      className="flex flex-col gap-1"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!ask.trim()) return;
        await onAsk(ask.trim());
        setAsk("");
      }}
    >
      <GrowingText
        bare
        aria-label="Peça uma mudança na história"
        value={ask}
        maxLength={1500}
        onChange={(e) => setAsk(e.target.value)}
        placeholder="O que mudar? Ex.: troca o final"
        className="border-input pb-2 focus:border-foreground"
      />
      {/* Com nome, para não confundir com "Escrever o roteiro": é aqui que a história muda. */}
      <button type="submit" disabled={!ask.trim() || busy} className="flex min-h-11 items-center gap-1.5 self-start text-sm font-semibold disabled:opacity-40">
        <Sparkles className="size-4" strokeWidth={1.75} aria-hidden="true" />
        Mudar a história
      </button>
    </form>
  );
}

async function callApi(body: Record<string, unknown>) {
  const res = await fetch("/api/roteiro", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }).catch(() => null);
  const data = await res?.json().catch(() => null);
  if (!res?.ok) throw new Error(data?.error ?? "Sem conexão. Tente de novo.");
  return data;
}

type Line = { who: string | null; named: boolean; text: string }; // named: o nome está escrito na fala ("Manu: …")

// "Nome: texto" vira uma linha com o nome, se for de alguém do vídeo. "Primeiro erro: pouca água" fica inteiro.
function toLines(speech: string, cast: string[]): Line[] {
  return speechLines(speech).map((l) => {
    const name = l.speaker ? cast.find((c) => isMe(l.speaker as string, c)) : undefined;
    return name ? { who: name, named: true, text: l.text } : { who: null, named: false, text: l.raw };
  });
}

function fromLines(lines: Line[]): string {
  return lines
    .filter((l) => l.text.trim())
    .map((l) => (l.named && l.who ? `${l.who}: ${l.text.trim()}` : l.text.trim()))
    .join("\n");
}

// A fala nova: numa conversa, a próxima costuma ser de quem falou antes da última pessoa (a conversa
// vai e volta). Vale a cena inteira: before traz quem falou nas partes anteriores dela.
function nextLine(lines: Line[], cast: string[], fallback: string | null, before: (string | null)[] = []): Line {
  const talk = [...before, ...lines.map((l) => l.who ?? fallback)];
  const current = talk.at(-1) ?? fallback;
  const who = talk.length ? (talk.findLast((w) => w && w !== current) ?? cast.find((c) => c !== current) ?? current) : fallback;
  return { who, named: cast.length > 1 && who !== null, text: "" };
}

// Cada fala com o nome em cima, como num roteiro. Tocar no nome troca quem fala. "Nova fala", no menu ⋯
// da cena, monta o componente de novo com uma linha vazia no fim (openLine), já com o cursor nela.
function Dialogue({
  speech,
  fallback,
  cast,
  scene,
  openLine,
  before,
  onSave,
}: {
  speech: string;
  fallback: string | null; // quem fala quando a linha não diz
  cast: string[];
  scene: number;
  openLine: boolean;
  before: (string | null)[]; // quem falou nas partes anteriores da cena, na ordem
  onSave: (speech: string) => void;
}) {
  const [lines, setLines] = useState<Line[]>(() => {
    const parsed = toLines(speech, cast);
    return openLine ? [...parsed, nextLine(parsed, cast, fallback, before)] : parsed;
  });
  const [synced, setSynced] = useState(speech);
  const focusNext = useRef(openLine); // fala nova (ou cena nova): o cursor vai para ela
  const refs = useRef<(HTMLTextAreaElement | null)[]>([]);

  // Quando a IA reescreve a cena, as falas mostram o texto novo.
  if (synced !== speech) {
    setSynced(speech);
    setLines(toLines(speech, cast));
  }

  useEffect(() => {
    if (!focusNext.current) return;
    focusNext.current = false;
    refs.current[lines.length - 1]?.focus();
  }, [lines.length]);

  // Fala vazia sai; o resto vira o texto da cena, com o nome escrito só onde ele foi escolhido.
  const commit = (next: Line[]) => {
    const kept = next.filter((l) => l.text.trim());
    setLines(kept);
    const value = fromLines(kept);
    if (value !== speech.trim()) onSave(value);
  };

  // Formato de roteiro: o NOME centralizado em maiúsculas e a fala logo embaixo, numa coluna mais estreita.
  return (
    <div className="flex flex-col gap-3">
      {lines.map((l, i) => {
        const name = l.who ?? fallback;
        return (
          <div key={i} className="flex flex-col items-center">
            {cast.length > 1 ? (
              <label className="relative">
                <span className="sr-only">Quem fala</span>
                <select
                  value={name ?? ""}
                  onChange={(e) => commit(lines.map((x, k) => (k === i ? { ...x, who: e.target.value, named: true } : x)))}
                  className="min-h-8 cursor-pointer appearance-none bg-transparent py-1 pl-1 pr-5 text-center font-mono text-sm font-semibold uppercase tracking-wide text-foreground outline-none"
                >
                  {!name && <option value="">Quem fala?</option>}
                  {cast.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute right-0 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" strokeWidth={2} aria-hidden="true" />
              </label>
            ) : (
              name && <p className="py-1 font-mono text-sm font-semibold uppercase tracking-wide">{name}</p>
            )}
            <GrowingText
              bare
              inputRef={(el) => {
                refs.current[i] = el;
              }}
              aria-label={`Fala${name ? ` de ${name}` : ""} na cena ${scene}`}
              value={l.text}
              maxLength={1500}
              placeholder="Escreva a fala"
              onChange={(e) => setLines(lines.map((x, k) => (k === i ? { ...x, text: e.target.value } : x)))}
              onBlur={() => commit(lines)}
              className="w-[82%] text-[17px] leading-snug"
            />
          </div>
        );
      })}
    </div>
  );
}

// Mover falas e ações: a cena vira uma lista de cartões, cada um com uma alça. Segura a alça e arrasta;
// pelo teclado, as setas para cima e para baixo fazem o mesmo. Nada se edita aqui: só a ordem muda.
function SceneOrganizer({
  number,
  heading,
  items: start,
  lineOf,
  busy,
  onDone,
  onCancel,
}: {
  number: number;
  heading: string;
  items: SceneItem[];
  lineOf: (item: SceneItem) => { who: string | null; text: string }; // quem fala e o que diz, para o cartão da fala
  busy: boolean;
  onDone: (items: SceneItem[]) => void;
  onCancel: () => void;
}) {
  const [items, setItems] = useState(() => start.map((item, key) => ({ ...item, key })));
  const [dragging, setDragging] = useState<number | null>(null); // o índice do cartão que está sendo arrastado
  const [said, setSaid] = useState(""); // o que o leitor de tela anuncia depois de mover
  const cards = useRef<(HTMLLIElement | null)[]>([]);
  const moved = items.some((it, i) => it.key !== i);

  const label = (item: SceneItem) => (item.kind === "acao" ? "Ação" : (lineOf(item).who ?? "Fala"));
  const textOf = (item: SceneItem) => (item.kind === "fala" ? lineOf(item).text : item.text);

  function move(from: number, to: number) {
    if (to < 0 || to >= items.length || to === from) return;
    const next = [...items];
    const [it] = next.splice(from, 1);
    next.splice(to, 0, it);
    setItems(next);
    setSaid(`${label(it)} na posição ${to + 1} de ${next.length}.`);
  }

  // Arrastando: o cartão troca de lugar quando o dedo passa do meio do vizinho.
  function follow(y: number) {
    if (dragging === null) return;
    const box = (i: number) => cards.current[i]?.getBoundingClientRect();
    let to = dragging;
    while (to > 0 && y < (box(to - 1)?.top ?? 0) + (box(to - 1)?.height ?? 0) / 2) to--;
    while (to < items.length - 1 && y > (box(to + 1)?.top ?? 0) + (box(to + 1)?.height ?? 0) / 2) to++;
    if (to !== dragging) {
      move(dragging, to);
      setDragging(to);
    }
  }

  return (
    <section aria-label={`Mover falas e ações da cena ${number}`} className="flex flex-col gap-3">
      <div className="-mb-1 flex items-center justify-between gap-2">
        <h2 className="min-w-0 break-words font-mono text-sm font-semibold uppercase leading-snug tracking-wide">{heading}</h2>
        <div className="-mr-2 flex shrink-0 items-center">
          <button type="button" onClick={onCancel} disabled={busy} className="min-h-11 px-2 text-sm text-muted-foreground disabled:opacity-40">
            Cancelar
          </button>
          <button type="button" onClick={() => (moved ? onDone(items) : onCancel())} disabled={busy} className="min-h-11 px-2 text-sm font-bold disabled:opacity-40">
            {busy ? "Salvando…" : "Pronto"}
          </button>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">Segure a alça e arraste para cima ou para baixo.</p>
      <ol className="flex flex-col gap-2">
        {items.map((item, i) => (
          <li
            key={item.key}
            ref={(el) => {
              cards.current[i] = el;
            }}
            className={cn("flex items-start gap-1 rounded-xl border bg-background py-1 pr-3", dragging === i ? "border-foreground shadow-md" : "border-border")}
          >
            <button
              type="button"
              aria-label={`Mover: ${label(item)}, ${textOf(item).slice(0, 60)}. Use as setas para cima e para baixo.`}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                setDragging(i);
              }}
              onPointerMove={(e) => follow(e.clientY)}
              onPointerUp={() => setDragging(null)}
              onPointerCancel={() => setDragging(null)}
              onKeyDown={(e) => {
                if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
                e.preventDefault();
                const to = i + (e.key === "ArrowUp" ? -1 : 1);
                move(i, to);
                // O foco acompanha o cartão: a alça dele no lugar novo.
                requestAnimationFrame(() => cards.current[Math.max(0, Math.min(items.length - 1, to))]?.querySelector("button")?.focus());
              }}
              className="flex size-11 shrink-0 cursor-grab touch-none items-center justify-center text-muted-foreground active:cursor-grabbing"
            >
              <GripVertical className="size-5" strokeWidth={1.75} aria-hidden="true" />
            </button>
            <div className="min-w-0 py-2">
              <p className="font-mono text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label(item)}</p>
              <p className={cn("break-words text-[15px] leading-snug", item.kind === "acao" && "italic")}>{textOf(item)}</p>
            </div>
          </li>
        ))}
      </ol>
      <p aria-live="polite" className="sr-only">
        {said}
      </p>
    </section>
  );
}

function BlockCard({
  block,
  busy,
  speaker,
  cast,
  quick,
  suggestion,
  onSuggestion,
  onSave,
  onRewrite,
  onRemove,
  onAddAfter,
  onMove,
  adjust,
  focus,
  talkedBefore = [],
  sceneTools,
  onEmpty,
  place,
  scene: sceneOf,
}: {
  block: Block;
  onAddAfter: () => void; // nova cena logo depois desta
  onMove: { up?: () => void; down?: () => void }; // mover a cena inteira; ausente na primeira ou na última
  adjust?: string; // o pedido de ajuste quando a sugestão é um ajuste que a pessoa pediu
  place: string | null; // onde a cena acontece, pelos planos dela
  scene: { show: boolean; number: number }; // a parte abre uma cena nova ou continua a anterior (mesmo cabeçalho)
  onRemove?: () => void; // ausente quando é a única cena: o roteiro não fica vazio
  focus?: { on: "fala" | "acao"; n: number }; // fala ou ação recém-pedida: o cursor já vai para ela
  talkedBefore?: (string | null)[]; // quem falou nas partes anteriores desta cena
  // Só na primeira parte da cena, que leva o cabeçalho e o menu: o que se faz com a cena inteira.
  sceneTools?: { onNewLine: () => void; onNewAction: () => void; onOrganize?: () => void };
  onEmpty?: () => void; // parte que continua a cena e ficou vazia: sai sem perguntar
  quick: string[]; // pedidos rápidos do objetivo do vídeo
  suggestion?: BlockSuggestion; // sugestão do Gravaí para esta cena: só muda se a pessoa aceitar
  onSuggestion: (accept: boolean) => void;
  speaker: string | null;
  cast: string[]; // quem pode falar, pelo primeiro nome
  busy: boolean;
  onSave: (field: Field, value: string) => Promise<void>;
  onRewrite: (request: string) => Promise<void>;
}) {
  const [action, setAction] = useState(block.action);
  const [screen, setScreen] = useState(block.on_screen);
  const [synced, setSynced] = useState(block);
  const [asking, setAsking] = useState(false);
  const [ask, setAsk] = useState("");
  const [menu, setMenu] = useState(false);
  const [hint, setHint] = useState(false);
  const [screenOpen, setScreenOpen] = useState(false);
  const screenBox = useRef<HTMLTextAreaElement | null>(null);

  // Quando a IA reescreve a cena, o texto novo aparece.
  if (synced !== block) {
    setSynced(block);
    setAction(block.action);
    setScreen(block.on_screen);
  }

  useEffect(() => {
    if (screenOpen) screenBox.current?.focus();
  }, [screenOpen]);

  const kind = BLOCK_KINDS[block.kind];
  const scene = sceneOf.number;
  const rewrite = async (request: string) => {
    await onRewrite(request);
    setAsk("");
    setAsking(false);
  };

  return (
    <article className={cn("flex flex-col gap-3", !sceneOf.show && "-mt-5")} aria-label={`Cena ${scene}: ${block.label || kind.label}`}>
      {/* Cabeçalho da cena, como num roteiro: o número e o lugar, só quando a cena muda. Ajustar fica à vista; o resto, no menu. */}
      {sceneOf.show && (
      <div className="-mb-1 flex items-center justify-between gap-2">
        <h2 className="min-w-0 break-words font-mono text-sm font-semibold uppercase leading-snug tracking-wide">{sceneHeading(sceneOf.number, block.heading || place)}</h2>
        <div className="relative -mr-2.5 flex shrink-0 items-center">
          {!asking && (
            <button type="button" disabled={busy} onClick={() => setAsking(true)} aria-label={`Pedir ajuste na cena ${scene}`} className="flex min-h-11 items-center gap-1 px-2 text-sm font-semibold text-muted-foreground disabled:opacity-40">
              <Sparkles className="size-4" strokeWidth={1.75} aria-hidden="true" />
              Ajustar
            </button>
          )}
          <button type="button" aria-label={`Opções da cena ${scene}`} aria-expanded={menu} onClick={() => setMenu((m) => !m)} className="flex size-11 items-center justify-center text-muted-foreground">
            <MoreHorizontal className="size-5" strokeWidth={1.75} aria-hidden="true" />
          </button>
          {menu && (
            <>
              <button type="button" aria-label="Fechar o menu" tabIndex={-1} onClick={() => setMenu(false)} className="fixed inset-0 z-30 cursor-default" />
              <div role="menu" className="absolute right-0 top-11 z-40 flex w-60 flex-col divide-y divide-border overflow-hidden rounded-2xl border border-border bg-card shadow-lg">
                {sceneTools && (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={busy}
                      onClick={() => {
                        setMenu(false);
                        sceneTools.onNewLine();
                      }}
                      className={menuItem}
                    >
                      <MessageSquare className="size-4" strokeWidth={1.75} aria-hidden="true" />
                      Nova fala
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      disabled={busy}
                      onClick={() => {
                        setMenu(false);
                        sceneTools.onNewAction();
                      }}
                      className={menuItem}
                    >
                      <Clapperboard className="size-4" strokeWidth={1.75} aria-hidden="true" />
                      Nova ação
                    </button>
                  </>
                )}
                {!screen && !screenOpen && (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setMenu(false);
                      setScreenOpen(true);
                    }}
                    className={menuItem}
                  >
                    <Type className="size-4" strokeWidth={1.75} aria-hidden="true" />
                    Texto na tela
                  </button>
                )}
                {sceneTools?.onOrganize && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={busy}
                    onClick={() => {
                      setMenu(false);
                      sceneTools.onOrganize?.();
                    }}
                    className={menuItem}
                  >
                    <ArrowUpDown className="size-4" strokeWidth={1.75} aria-hidden="true" />
                    Mover falas e ações
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setMenu(false);
                    setHint((h) => !h);
                  }}
                  className={menuItem}
                >
                  <CircleHelp className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  Para que serve esta cena?
                </button>
                <button
                  type="button"
                  role="menuitem"
                  disabled={busy}
                  onClick={() => {
                    setMenu(false);
                    onAddAfter();
                  }}
                  className={menuItem}
                >
                  <Plus className="size-4" strokeWidth={1.75} aria-hidden="true" />
                  Nova cena depois desta
                </button>
                {onMove.up && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={busy}
                    onClick={() => {
                      setMenu(false);
                      onMove.up?.();
                    }}
                    className={menuItem}
                  >
                    <ArrowUp className="size-4" strokeWidth={1.75} aria-hidden="true" />
                    Mover para cima
                  </button>
                )}
                {onMove.down && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={busy}
                    onClick={() => {
                      setMenu(false);
                      onMove.down?.();
                    }}
                    className={menuItem}
                  >
                    <ArrowDown className="size-4" strokeWidth={1.75} aria-hidden="true" />
                    Mover para baixo
                  </button>
                )}
                {onRemove && (
                  <button
                    type="button"
                    role="menuitem"
                    disabled={busy}
                    onClick={() => {
                      setMenu(false);
                      onRemove();
                    }}
                    className={cn(menuItem, "text-destructive")}
                  >
                    <Trash2 className="size-4" strokeWidth={1.75} aria-hidden="true" />
                    Apagar cena
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      </div>
      )}
      {hint && <p className="text-sm leading-relaxed text-muted-foreground">{kind.hint}</p>}

      {/* Na parte que continua a cena, a ação só aparece quando existe: o lugar vazio seria só ruído. */}
      {(sceneOf.show || action || block.action || focus?.on === "acao") && (
        <GrowingText
          bare
          autoFocus={focus?.on === "acao"}
          aria-label={`O que acontece na cena ${scene}`}
          value={action}
          maxLength={500}
          placeholder={sceneOf.show ? "O que acontece na cena (opcional)" : "O que acontece agora"}
          onChange={(e) => setAction(e.target.value)}
          onBlur={() => {
            if (action !== block.action) onSave("action", action);
            if (!sceneOf.show && !action.trim() && !block.speech.trim() && !screen.trim()) onEmpty?.();
          }}
          className="text-[16px]"
        />
      )}

      <Dialogue
        key={focus?.on === "fala" ? focus.n : 0}
        speech={block.speech}
        fallback={speaker}
        cast={cast}
        scene={scene}
        openLine={focus?.on === "fala"}
        before={talkedBefore}
        onSave={(value) => onSave("speech", value)}
      />

      {(screen || screenOpen) && (
        <div className="flex items-baseline gap-2">
          <span className="shrink-0 font-mono text-xs font-semibold uppercase tracking-wide text-muted-foreground">Na tela:</span>
          <GrowingText
            bare
            inputRef={(el) => {
              screenBox.current = el;
            }}
            aria-label={`Texto escrito na tela na cena ${scene}`}
            value={screen}
            maxLength={300}
            placeholder="Título ou legenda escrita no vídeo"
            onChange={(e) => setScreen(e.target.value)}
            onBlur={() => {
              if (screen !== block.on_screen) onSave("on_screen", screen);
              if (!screen.trim()) setScreenOpen(false);
            }}
            className="text-sm"
          />
        </div>
      )}

      {suggestion && (
        <div className="flex flex-col gap-2.5 rounded-xl border-[1.5px] border-foreground p-3.5">
          <span className="label-set flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-rec" aria-hidden="true" />
            {adjust ? `Ajuste · ${adjust}` : "Sugestão do Gravaí"}
          </span>
          {suggestion.speech && <p className="text-[15px] font-medium leading-relaxed">{suggestion.speech}</p>}
          {suggestion.on_screen && <p className="text-sm text-muted-foreground">Escrito na tela: {suggestion.on_screen}</p>}
          {suggestion.action && <p className="text-sm italic text-muted-foreground">{suggestion.action}</p>}
          {suggestion.reason && <p className="text-sm leading-relaxed text-muted-foreground">{suggestion.reason}</p>}
          <ReportAi
            area="roteiro"
            content={[suggestion.speech, suggestion.on_screen && `Escrito na tela: ${suggestion.on_screen}`, suggestion.action && `O que acontece: ${suggestion.action}`].filter(Boolean).join("\n")}
            label="Denunciar esta sugestão"
            className="-my-1.5"
          />
          <div className="flex gap-2">
            <button type="button" disabled={busy} onClick={() => onSuggestion(true)} className="min-h-11 flex-1 rounded-full bg-primary text-sm font-bold text-primary-foreground disabled:opacity-40">
              {adjust ? "Usar ajuste" : "Usar sugestão"}
            </button>
            <button type="button" disabled={busy} onClick={() => onSuggestion(false)} className="min-h-11 flex-1 rounded-full border-[1.5px] border-foreground text-sm font-semibold disabled:opacity-40">
              Manter o meu
            </button>
          </div>
        </div>
      )}

      {asking && (
        <div className="flex flex-col gap-1 rounded-xl bg-muted px-3.5 pb-1.5 pt-2">
          <div className="flex flex-wrap gap-x-4">
            {quick.map((q) => (
              <button key={q} type="button" disabled={busy} className="min-h-11 text-sm font-semibold underline disabled:opacity-40" onClick={() => rewrite(q)}>
                {q}
              </button>
            ))}
          </div>
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (ask.trim()) rewrite(ask.trim());
            }}
          >
            <GrowingText
              bare
              autoFocus
              aria-label={`O que mudar na cena ${scene}`}
              value={ask}
              maxLength={1500}
              onChange={(e) => setAsk(e.target.value)}
              placeholder="Ou escreva o que mudar"
              className="border-input pb-2 focus:border-foreground"
            />
            <button type="submit" aria-label="Pedir ajuste" disabled={!ask.trim() || busy} className="flex size-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground disabled:opacity-40">
              <ArrowUp className="size-5" strokeWidth={1.75} aria-hidden="true" />
            </button>
          </form>
          <button type="button" onClick={() => setAsking(false)} className="min-h-11 self-start text-sm text-muted-foreground">
            Cancelar
          </button>
        </div>
      )}
    </article>
  );
}

export default function RoteiroPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const leave = useLeave();
  const [video, setVideo] = useState<Video | null | undefined>(undefined);
  const [blocks, setBlocks] = useState<Block[]>([]);
  const [people, setPeople] = useState<Person[]>([]);
  const [creator, setCreator] = useState<string | null>(null);
  const [review, setReview] = useState<{ note: string; suggestions: BlockSuggestion[] } | null>(null);
  const [adjusts, setAdjusts] = useState<Record<string, BlockSuggestion & { request: string; parts: string[] }>>({}); // ajustes esperando a escolha da pessoa, pela primeira parte da cena
  const [busy, setBusy] = useState<string | null>(null); // "rascunho", "historia", id de um bloco ou "seguir"
  const [error, setError] = useState<string | null>(null);
  const { confirm, sheet } = useConfirm();
  const [copied, setCopied] = useState(false);
  const [shotCount, setShotCount] = useState<Record<string, number>>({}); // planos de cada parte: saem junto se ela for excluída
  const [places, setPlaces] = useState<Record<string, string>>({}); // lugar de cada cena, pelo primeiro plano dela
  // Cena excluída (com todas as partes dela) fica alguns segundos só escondida, para dar tempo de desfazer; depois sai do banco.
  const [removed, setRemoved] = useState<{ parts: Block[]; index: number; number: number } | null>(null);
  const pending = useRef<{ parts: Block[]; index: number; timer: ReturnType<typeof setTimeout> } | null>(null);
  // Onde o cursor vai: a fala nova ou a ação nova que a pessoa pediu. n muda a cada pedido.
  const [focus, setFocus] = useState<{ id: string; on: "fala" | "acao"; n: number } | null>(null);
  const [organizing, setOrganizing] = useState<string | null>(null); // a cena (pela primeira parte) em que a pessoa move falas e ações
  const [storyDraft, setStoryDraft] = useState(""); // a história como a pessoa lê e escreve: um texto só
  const [storyOpen, setStoryOpen] = useState(false);
  const [written, setWritten] = useState(""); // o texto de quem trouxe a própria ideia
  const [showWritten, setShowWritten] = useState(false);
  const developing = useRef(false);

  useEffect(() => {
    const db = createClient();
    Promise.all([
      db.from("videos").select("*").eq("id", id).maybeSingle(),
      db.from("script_blocks").select("*").eq("video_id", id).order("position"),
      db.from("video_people").select("id, name, role, roles").eq("video_id", id),
      db.from("shots").select("block_id, location, position").eq("video_id", id).order("position"),
      db.from("creator_profiles").select("display_name").maybeSingle(),
    ]).then(([v, b, p, s, perfil]) => {
      setCreator((perfil.data as { display_name: string | null } | null)?.display_name ?? null);
      setVideo((v.data as Video | null) ?? null);
      const loaded = v.data as (Video & { situation?: string; payoff?: string }) | null;
      setStoryDraft(storyText({ hook: loaded?.hook ?? "", situation: loaded?.situation ?? "", payoff: loaded?.payoff ?? "" }));
      setWritten(loaded?.brief ?? "");
      setBlocks((b.data ?? []) as Block[]);
      setPeople((p.data ?? []) as Person[]);
      const counts: Record<string, number> = {};
      const where: Record<string, string> = {};
      for (const row of (s.data ?? []) as { block_id: string; location: string | null }[]) {
        counts[row.block_id] = (counts[row.block_id] ?? 0) + 1;
        if (!where[row.block_id] && row.location?.trim()) where[row.block_id] = row.location.trim();
      }
      setShotCount(counts);
      setPlaces(where);
      // Quem acabou de escolher a ideia chega com a história sendo contada. A marca sai da URL: recarregar não gasta outra chamada.
      if (!new URLSearchParams(window.location.search).has("historia") || developing.current) return;
      developing.current = true;
      router.replace(`/video/${id}/roteiro`);
      if (!loaded?.hook || (b.data ?? []).length > 0) return;
      setBusy("historia");
      callApi({ videoId: id, mode: "historia", title: loaded.start_door === "ideia" })
        .then((data) => {
          setStoryDraft(storyText(data.story as StoryParts));
          setVideo((current) => (current ? { ...current, ...(data.story as StoryParts) } : current));
        })
        .catch(() => setError("Não deu para contar a história inteira agora. Você pode seguir com esta ou tentar de novo."))
        .finally(() => setBusy(null));
    });
  }, [id, router]);

  // Saiu da tela com uma exclusão esperando: ela vale.
  useEffect(
    () => () => {
      const r = pending.current;
      if (!r) return;
      clearTimeout(r.timer);
      // A consulta do Supabase só roda com then().
      createClient()
        .from("script_blocks")
        .delete()
        .in(
          "id",
          r.parts.map((p) => p.id),
        )
        .then(() => null);
    },
    [],
  );

  async function commitRemoval() {
    const r = pending.current;
    if (!r) return;
    clearTimeout(r.timer);
    pending.current = null;
    setRemoved(null);
    const { error } = await createClient()
      .from("script_blocks")
      .delete()
      .in(
        "id",
        r.parts.map((p) => p.id),
      );
    if (error) {
      setBlocks((list) => [...list.slice(0, r.index), ...r.parts, ...list.slice(r.index)]);
      setError("Não deu para excluir a cena. Tente de novo.");
    }
  }

  async function removeScene(first: Block) {
    await commitRemoval();
    const index = blocks.findIndex((b) => b.id === first.id);
    const scene = scenes[sceneAt(index)];
    if (!scene) return;
    const parts = blocks.slice(scene.start, scene.end + 1);
    const ids = new Set(parts.map((p) => p.id));
    setBlocks((list) => list.filter((b) => !ids.has(b.id)));
    setReview((r) => (r ? { ...r, suggestions: r.suggestions.filter((s) => !ids.has(s.blockId)) } : r));
    pending.current = { parts, index, timer: setTimeout(commitRemoval, 5000) };
    setRemoved({ parts, index, number: sceneAt(index) + 1 });
  }

  function undoRemoval() {
    const r = pending.current;
    if (!r) return;
    clearTimeout(r.timer);
    pending.current = null;
    setRemoved(null);
    setBlocks((list) => [...list.slice(0, r.index), ...r.parts, ...list.slice(r.index)]);
  }

  // Parte que continuava a cena e ficou vazia (a "Nova ação" que não foi escrita): sai sem desfazer, não tinha nada.
  async function dropEmpty(block: Block) {
    setBlocks((list) => list.filter((b) => b.id !== block.id));
    await createClient().from("script_blocks").delete().eq("id", block.id);
  }

  // Cena nova no fim. A chamada final (no vídeo de venda) entra como cena de chamada.
  async function addBlock(kind: Block["kind"] = "conteudo") {
    setBusy("adicionar");
    setError(null);
    const position = Math.max(-1, ...blocks.map((b) => b.position)) + 1;
    const { data, error } = await createClient()
      .from("script_blocks")
      .insert({ video_id: id, position, kind, label: null, speech: "", on_screen: "", action: "" })
      .select()
      .single();
    setBusy(null);
    if (error || !data) {
      setError("Não deu para adicionar a cena. Tente de novo.");
      return;
    }
    setBlocks((list) => [...list, data as Block]);
    setFocus((f) => ({ id: (data as Block).id, on: "fala", n: (f?.n ?? 0) + 1 }));
  }

  // Só guarda o que tem começo: sem ele, o roteiro não tem de onde partir. O texto volta a ser começo, meio e fim pelos parágrafos.
  async function saveStory(): Promise<boolean> {
    const clean = storyFromText(storyDraft);
    if (!clean.hook) return false;
    const { error } = await createClient().from("videos").update(clean).eq("id", id);
    if (error) {
      setError("Não deu para salvar a história. Confira a conexão.");
      return false;
    }
    setVideo((v) => (v ? { ...v, ...clean } : v));
    return true;
  }

  // Refaz a história com a IA. Com pedido, muda só o que foi pedido; sem pedido, conta de novo a partir da ideia.
  async function developStory(request?: string, fromWritten = false) {
    if (!request && !fromWritten && !(await confirm({ title: "Contar outra versão?", text: "A versão nova substitui esta, inclusive o que você mudou.", action: "Contar outra versão" }))) return;
    if (fromWritten) {
      const { error } = await createClient().from("videos").update({ brief: written.trim().slice(0, 4000) }).eq("id", id);
      if (error) {
        setError("Não deu para salvar o que você escreveu. Confira a conexão.");
        return;
      }
    } else if (!(await saveStory())) return;
    setBusy("historia");
    setError(null);
    try {
      const data = await callApi({ videoId: id, mode: "historia", request, title: fromWritten });
      setStoryDraft(storyText(data.story as StoryParts));
      setVideo((v) => (v ? { ...v, ...(data.story as StoryParts) } : v));
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(null);
  }

  async function draft() {
    await commitRemoval();
    if (blocks.length > 0 && !(await confirm({ title: "Reescrever o roteiro?", text: "O roteiro novo substitui o atual, inclusive o que você editou.", action: "Reescrever" }))) return;
    setBusy("rascunho");
    setError(null);
    if (!(await saveStory())) {
      setBusy(null);
      return;
    }
    try {
      const data = await callApi({ videoId: id, mode: "rascunho" });
      setBlocks(data.blocks as Block[]);
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(null);
  }

  async function saveField(block: Block, field: Field, value: string) {
    setError(null);
    const { error } = await createClient().from("script_blocks").update({ [field]: value }).eq("id", block.id);
    if (error) {
      setError("Não deu para salvar a última mudança. Confira a conexão.");
      return;
    }
    setBlocks((list) => list.map((b) => (b.id === block.id ? { ...b, [field]: value } : b)));
    // O que a pessoa reescreve à mão diz muito sobre o jeito dela de falar.
    const before = (block[field] ?? "").trim();
    if (before && value.trim() && before !== value.trim()) {
      logSignal("roteiro_editado", { campo: field, bloco: block.label, antes: before, depois: value }, id);
    }
  }

  // Sugestões por bloco: o Gravaí lê o roteiro e sugere pouco, onde importa. Nada muda sem a pessoa tocar.
  async function askReview() {
    setBusy("revisar");
    setError(null);
    try {
      const data = await callApi({ videoId: id, mode: "sugestoes" });
      setReview({ note: data.note ?? "", suggestions: (data.suggestions ?? []) as BlockSuggestion[] });
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(null);
  }

  async function decide(block: Block, accept: boolean) {
    const suggestion = review?.suggestions.find((s) => s.blockId === block.id);
    if (!suggestion) return;
    const name = block.label || BLOCK_KINDS[block.kind].label;
    if (accept) {
      const patch = { speech: suggestion.speech, on_screen: suggestion.on_screen, action: suggestion.action };
      const { error } = await createClient().from("script_blocks").update(patch).eq("id", block.id);
      if (error) {
        setError("Não deu para usar a sugestão. Tente de novo.");
        return;
      }
      setBlocks((list) => list.map((b) => (b.id === block.id ? { ...b, ...patch } : b)));
      logSignal("sugestao_aceita", { bloco: name, antes: block.speech, depois: suggestion.speech }, id);
    } else {
      logSignal("sugestao_recusada", { bloco: name, sugestao: suggestion.speech }, id);
    }
    setReview((r) => (r ? { ...r, suggestions: r.suggestions.filter((s) => s.blockId !== block.id) } : r));
  }

  // As partes da cena desta parte (a cena inteira, do cabeçalho até antes da próxima).
  const partsOf = (block: Block) => {
    const scene = scenes[sceneAt(blocks.findIndex((b) => b.id === block.id))];
    return scene ? blocks.slice(scene.start, scene.end + 1) : [block];
  };

  // O ajuste não troca o texto sozinho: ele aparece como sugestão, e a pessoa escolhe entre o ajuste e o dela.
  // Vale para a cena inteira: as partes dela vão juntas e, se a pessoa usar o ajuste, viram uma só.
  async function rewrite(block: Block, request: string) {
    const parts = partsOf(block);
    setBusy(block.id);
    setError(null);
    try {
      const data = await callApi({ videoId: id, mode: "bloco", blockId: block.id, blockIds: parts.map((p) => p.id), request, preview: true });
      const p = data.preview as Pick<ScriptBlock, "speech" | "on_screen" | "action">;
      setAdjusts((a) => ({ ...a, [block.id]: { block: 0, blockId: block.id, speech: p.speech, on_screen: p.on_screen, action: p.action, reason: "", request, parts: parts.map((x) => x.id) } }));
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(null);
  }

  async function decideAdjust(block: Block, accept: boolean) {
    const adj = adjusts[block.id];
    if (!adj) return;
    if (accept) {
      const patch = { speech: adj.speech, on_screen: adj.on_screen, action: adj.action };
      const others = adj.parts.filter((x) => x !== block.id);
      const db = createClient();
      const [up, del] = await Promise.all([db.from("script_blocks").update(patch).eq("id", block.id), others.length ? db.from("script_blocks").delete().in("id", others) : Promise.resolve({ error: null })]);
      if (up.error || del.error) {
        setError("Não deu para usar o ajuste. Tente de novo.");
        return;
      }
      setBlocks((list) => list.filter((b) => !others.includes(b.id)).map((b) => (b.id === block.id ? { ...b, ...patch } : b)));
    }
    setAdjusts((a) => {
      const next = { ...a };
      delete next[block.id];
      return next;
    });
  }

  // Grava a ordem nova: a posição de cada parte e se ela continua a cena anterior.
  async function reorder(next: Block[]) {
    const before = blocks;
    const placed = next.map((b, i) => ({ ...b, position: i }));
    setBlocks(placed);
    const db = createClient();
    const changed = placed.filter((b) => {
      const o = before.find((x) => x.id === b.id);
      return !o || o.position !== b.position || Boolean(o.same_scene) !== Boolean(b.same_scene);
    });
    const results = await Promise.all(changed.map((b) => db.from("script_blocks").update({ position: b.position, same_scene: Boolean(b.same_scene) }).eq("id", b.id)));
    if (results.some((r) => r.error)) {
      setBlocks(before);
      setError("Não deu para mudar a ordem das cenas. Tente de novo.");
    }
  }

  // As partes de cada cena, de onde começa até onde termina.
  const scenes = (() => {
    const out: { start: number; end: number }[] = [];
    sceneGroups(blocks).forEach((g, i) => (g.show ? out.push({ start: i, end: i }) : (out[out.length - 1].end = i)));
    return out;
  })();
  const sceneAt = (index: number) => scenes.findIndex((s) => index >= s.start && index <= s.end);

  // Nova cena logo depois da cena inteira desta parte, para não partir uma cena ao meio.
  async function addAfter(block: Block) {
    const end = scenes[sceneAt(blocks.findIndex((b) => b.id === block.id))]?.end ?? blocks.length - 1;
    setBusy("adicionar");
    setError(null);
    const { data, error } = await createClient()
      .from("script_blocks")
      .insert({ video_id: id, position: blocks[end].position + 1, kind: "conteudo", label: null, speech: "", on_screen: "", action: "" })
      .select()
      .single();
    setBusy(null);
    if (error || !data) {
      setError("Não deu para adicionar a cena. Tente de novo.");
      return;
    }
    await reorder([...blocks.slice(0, end + 1), { ...(data as Block), same_scene: false }, ...blocks.slice(end + 1)]);
    setFocus((f) => ({ id: (data as Block).id, on: "fala", n: (f?.n ?? 0) + 1 }));
  }

  // Nova fala: no fim da cena, na última parte dela.
  function newLine(first: Block) {
    const parts = partsOf(first);
    setFocus((f) => ({ id: parts[parts.length - 1].id, on: "fala", n: (f?.n ?? 0) + 1 }));
  }

  // Nova ação: uma parte nova no fim da cena, que continua a mesma cena, com o cursor na ação.
  // Depois, se quiser, a pessoa leva a ação para outro lugar em "Mover falas e ações".
  async function newAction(first: Block) {
    const parts = partsOf(first);
    const last = parts[parts.length - 1];
    const end = blocks.findIndex((b) => b.id === last.id);
    setBusy("adicionar");
    setError(null);
    const { data, error } = await createClient()
      .from("script_blocks")
      .insert({ video_id: id, position: last.position + 1, kind: last.kind, label: null, speech: "", on_screen: "", action: "", heading: first.heading ?? null, same_scene: true })
      .select()
      .single();
    setBusy(null);
    if (error || !data) {
      setError("Não deu para adicionar a ação. Tente de novo.");
      return;
    }
    await reorder([...blocks.slice(0, end + 1), { ...(data as Block), same_scene: true }, ...blocks.slice(end + 1)]);
    setFocus((f) => ({ id: (data as Block).id, on: "acao", n: (f?.n ?? 0) + 1 }));
  }

  // Mover falas e ações: a lista na ordem nova volta a ser partes. As partes que já existiam são
  // reaproveitadas (os planos ligados a elas ficam); as que sobram saem; as que faltam entram.
  async function saveOrganized(first: Block, items: SceneItem[]) {
    const parts = partsOf(first);
    const shape = reshapeScene(parts, partsFromItems(items));
    setBusy("mover");
    setError(null);
    const db = createClient();
    const inserted = shape.insert.length
      ? await db
          .from("script_blocks")
          .insert(shape.insert.map((p, i) => ({ video_id: id, position: parts[parts.length - 1].position + 1 + i, kind: "conteudo", label: null, on_screen: "", heading: first.heading ?? null, same_scene: true, ...p })))
          .select()
      : { data: [], error: null };
    const results = await Promise.all([
      ...shape.update.map(({ id: partId, ...patch }) => db.from("script_blocks").update(patch).eq("id", partId)),
      ...(shape.remove.length ? [db.from("script_blocks").delete().in("id", shape.remove)] : []),
    ]);
    setBusy(null);
    if (inserted.error || results.some((r) => r.error)) {
      // Parte do caminho pode ter ido: o banco é quem sabe como ficou.
      const { data } = await db.from("script_blocks").select("*").eq("video_id", id).order("position");
      if (data) setBlocks(data as Block[]);
      setError("Não deu para salvar a ordem nova. Confira a cena e tente de novo.");
      return;
    }
    const start = blocks.findIndex((b) => b.id === parts[0].id);
    const added = ((inserted.data ?? []) as Block[]).sort((x, y) => x.position - y.position);
    const scene = [...shape.update.map((u) => ({ ...parts.find((p) => p.id === u.id)!, ...u })), ...added];
    await reorder([...blocks.slice(0, start), ...scene, ...blocks.slice(start + parts.length)]);
    setOrganizing(null);
  }

  // Troca a cena inteira de lugar com a vizinha.
  function moveScene(block: Block, dir: -1 | 1) {
    const at = sceneAt(blocks.findIndex((b) => b.id === block.id));
    const other = at + dir;
    if (at < 0 || other < 0 || other >= scenes.length) return;
    const [first, second] = dir === -1 ? [scenes[other], scenes[at]] : [scenes[at], scenes[other]];
    const next = [...blocks.slice(0, first.start), ...blocks.slice(second.start, second.end + 1), ...blocks.slice(first.start, first.end + 1), ...blocks.slice(second.end + 1)];
    reorder(next.map((b, i) => (i === first.start || i === first.start + (second.end - second.start + 1) ? { ...b, same_scene: false } : b)));
  }

  async function copy() {
    if (!video) return;
    const text = scriptAsText(video.title ?? "Roteiro", blocks, {
      places: blocks.map((b) => b.heading || places[b.id] || null),
      speakers: blocks.map((b) => speakerOf(b, people, solo, creator)),
      cast: castNames,
    });
    await navigator.clipboard.writeText(text).catch(() => null);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function finish() {
    if (!video) return;
    setBusy("seguir");
    setError(null);
    await commitRemoval();
    const db = createClient();
    // Roteiro aprovado: os planos saem junto. Quem grava com outras pessoas passa por Pessoas para chamar
    // cada uma; quem grava sozinho cai direto na folha do vídeo com tudo pronto.
    // Só na primeira vez: quem volta da folha para mexer no roteiro retorna à folha.
    const withOthers = ["ideia", "roteiro", "pessoas"].includes(video.stage) && withOtherPeople(video.resources ?? [], people);
    const toPeople = async () => {
      if (["ideia", "roteiro"].includes(video.stage)) await db.from("videos").update({ stage: "pessoas" }).eq("id", id);
      router.push(`/video/${id}/pessoas`);
    };
    const { count } = await db.from("shots").select("id", { count: "exact", head: true }).eq("video_id", id);
    if (!count) {
      const res = await fetch("/api/planos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ videoId: id }),
      }).catch(() => null);
      const data = await res?.json().catch(() => null);
      if (!res?.ok) {
        // Sem planos desta vez: segue para a tela deles, onde dá para tentar de novo (passando antes por Pessoas).
        if (withOthers) return toPeople();
        if (video.stage === "roteiro") await db.from("videos").update({ stage: "planos" }).eq("id", id);
        router.push(`/video/${id}/planos`);
        return;
      }
      await db.rpc("set_shoot_order", { p_video_id: id, p_shot_ids: shootingOrder(data.shots as (Shot & { id: string })[]).map((s) => s.id) });
    }
    if (withOthers) return toPeople();
    if (["ideia", "roteiro", "pessoas", "planos"].includes(video.stage)) {
      const { error } = await db.from("videos").update({ stage: "gravar" }).eq("id", id);
      if (error) {
        setBusy(null);
        setError("Não deu para avançar. Tente de novo.");
        return;
      }
    }
    leave(`/video/${id}`);
  }

  // Quem pode falar, pelo primeiro nome. Quem criou o vídeo e ainda não está em Pessoas entra pelo nome do perfil.
  const me = creator?.trim() ? firstNameOf(creator) : null;
  // Mais os nomes que a pessoa escreveu no roteiro colado ("Personagem 1", "Mãe"), mesmo sem estarem em Pessoas.
  const castNames = (() => {
    const names = castOf(people).map((c) => (c.label === "Você" ? me : c.label));
    if (!people.some((p) => p.role === "eu") && me && names.length > 0) names.unshift(me);
    const known = names.filter((n): n is string => Boolean(n));
    const written = ((video as (Video & { script_reading?: { people?: unknown } }) | null | undefined)?.script_reading?.people ?? []) as unknown[];
    for (const w of written) if (typeof w === "string" && w.trim() && !known.some((k) => isMe(w, k))) known.push(w.trim());
    return known;
  })();
  const solo = isSolo(video?.resources ?? []);

  return (
    <div className="flex min-h-dvh flex-col">
      {sheet}
      <StepHeader step={video?.hook && blocks.length === 0 ? "ideia" : "roteiro"} backHref={`/video/${id}/ideia`} videoId={id} />

      <div className="mx-auto flex w-full max-w-lg flex-1 flex-col gap-5 px-5 pb-40 pt-5">
        {video === undefined && <p className="label-set text-muted-foreground">Carregando…</p>}
        {video === null && <p className="text-sm text-destructive">Não encontramos este vídeo.</p>}

        {video && !video.hook && (
          <p className="rounded-2xl bg-card p-4 text-sm leading-relaxed">
            Primeiro escolha uma ideia: o roteiro nasce dela.{" "}
            <Link href={`/video/${id}/ideia`} className="font-semibold underline">
              Ir para a ideia
            </Link>
          </p>
        )}

        {video?.hook && (
          <>
            <div className="flex flex-col gap-1.5">
              <h2 className="font-display text-[26px]">{video.title}</h2>
              {/* Só o tempo escolhido: a conta de segundos pela fala não diz quanto o vídeo vai durar de verdade. */}
              {video.duration_s ? <p className="font-mono text-sm text-muted-foreground">Vídeo de {durationLabel(video.duration_s)}</p> : null}
            </div>

            {blocks.length === 0 && (
              <section aria-label="A história" className="flex flex-col gap-4">
                <h3 className="label-set text-muted-foreground">A história</h3>
                {busy === "historia" ? (
                  <Thinking label="Contando a história" steps={STEPS.historia} />
                ) : (
                  <>
                    {video.start_door === "ideia" &&
                      (showWritten ? (
                        <div className="flex flex-col gap-2 rounded-xl bg-muted p-3.5">
                          <label className="flex flex-col gap-1.5">
                            <span className="text-sm font-semibold">O que você escreveu</span>
                            <GrowingText value={written} maxLength={1500} onChange={(e) => setWritten(e.target.value)} />
                          </label>
                          <button type="button" onClick={() => developStory(undefined, true)} disabled={busy !== null || written.trim().length < 8} className="flex min-h-11 items-center self-start text-sm font-semibold underline disabled:opacity-40">
                            Refazer a história com o meu texto
                          </button>
                        </div>
                      ) : (
                        <button type="button" onClick={() => setShowWritten(true)} className="flex min-h-11 items-center self-start text-sm text-muted-foreground underline">
                          Ver o que eu escrevi
                        </button>
                      ))}
                    <StoryEditor text={storyDraft} onChange={setStoryDraft} onBlur={saveStory} />
                    <StoryAsk busy={busy !== null} onAsk={developStory} />
                    <button
                      type="button"
                      onClick={draft}
                      disabled={busy !== null || !storyDraft.trim()}
                      className="min-h-13 rounded-full bg-primary font-bold text-primary-foreground disabled:opacity-40"
                    >
                      {busy === "rascunho" ? <Thinking label="Escrevendo o roteiro" steps={STEPS.roteiro} /> : "Escrever o roteiro"}
                    </button>
                    <div className="flex justify-center gap-6 text-sm font-semibold">
                      <button type="button" onClick={() => developStory()} disabled={busy !== null} className="min-h-11 underline disabled:opacity-40">
                        Outra versão
                      </button>
                      <Link href={`/video/${id}/ideia`} className="flex min-h-11 items-center underline">
                        Trocar de ideia
                      </Link>
                    </div>
                  </>
                )}
              </section>
            )}

            {blocks.length > 0 && !review && (
              <button
                type="button"
                onClick={askReview}
                disabled={busy !== null}
                className={cn(
                  "flex min-h-12 items-center justify-center gap-2 rounded-full font-semibold disabled:opacity-40",
                  video.start_door === "roteiro" ? "border-[1.5px] border-foreground" : "self-start text-sm underline",
                )}
              >
                <Sparkles className="size-4" strokeWidth={1.75} aria-hidden="true" />
                {busy === "revisar" ? <Thinking label="Lendo o seu roteiro" steps={STEPS.sugestoes} /> : "Quero sugestões do Gravaí"}
              </button>
            )}
            {review && (
              <div className="flex flex-col gap-1.5 rounded-2xl bg-card p-4">
                <span className="label-set flex items-center gap-1.5">
                  <span className="size-2 rounded-full bg-rec" aria-hidden="true" />
                  Gravaí
                </span>
                <p className="leading-relaxed">
                  {review.note ||
                    (review.suggestions.length ? "Deixei sugestões nas cenas. Nada muda se você não tocar." : "Seu roteiro já está bom. Não mudaria nada.")}
                </p>
              </div>
            )}

            {blocks.length > 0 && (
              // Uma folha só, como um roteiro: as cenas se separam pelo cabeçalho, sem caixas nem linhas.
              <div className="flex flex-col gap-8 rounded-2xl bg-card px-4 pb-3 pt-5">
            {sceneGroups(blocks).map((g, i) => {
              const b = blocks[i];
              const scene = scenes[sceneAt(i)];
              const parts = blocks.slice(scene.start, scene.end + 1);
              // Movendo falas e ações: a cena inteira vira a lista de cartões, no lugar das partes dela.
              if (organizing && parts[0].id === organizing) {
                if (!g.show) return null;
                return (
                  <SceneOrganizer
                    key={`mover-${b.id}`}
                    number={g.number}
                    heading={sceneHeading(g.number, b.heading || places[b.id])}
                    items={sceneItems(parts)}
                    lineOf={(item) => {
                      const part = parts.find((p) => speechLines(p.speech).some((l) => l.raw === item.text)) ?? b;
                      return dialogueOf(item.text, speakerOf(part, people, solo, creator), castNames)[0] ?? { who: null, text: item.text };
                    }}
                    busy={busy === "mover"}
                    onDone={(items) => saveOrganized(b, items)}
                    onCancel={() => setOrganizing(null)}
                  />
                );
              }
              return (
                <BlockCard
                  scene={g}
                  key={b.id}
                  block={b}
                  busy={busy !== null}
                  cast={castNames}
                  speaker={speakerOf(b, people, solo, creator)}
                  quick={QUICK_BLOCK[(video.objective ?? "crescer") as Objective]}
                  suggestion={adjusts[b.id] ?? review?.suggestions.find((s) => s.blockId === b.id)}
                  adjust={adjusts[b.id]?.request}
                  onSuggestion={(accept) => (adjusts[b.id] ? decideAdjust(b, accept) : decide(b, accept))}
                  onAddAfter={() => addAfter(b)}
                  onMove={{
                    up: sceneAt(i) > 0 ? () => moveScene(b, -1) : undefined,
                    down: sceneAt(i) < scenes.length - 1 ? () => moveScene(b, 1) : undefined,
                  }}
                  sceneTools={
                    g.show
                      ? {
                          onNewLine: () => newLine(b),
                          onNewAction: () => newAction(b),
                          onOrganize: sceneItems(parts).length > 1 ? () => { setFocus(null); setOrganizing(b.id); } : undefined,
                        }
                      : undefined
                  }
                  onEmpty={g.show ? undefined : () => dropEmpty(b)}
                  onSave={(field, value) => saveField(b, field, value)}
                  onRewrite={(request) => rewrite(b, request)}
                  onRemove={scenes.length > 1 ? () => removeScene(b) : undefined}
                  focus={focus?.id === b.id ? focus : undefined}
                  talkedBefore={blocks.slice(scene.start, i).flatMap((x) => dialogueOf(x.speech, speakerOf(x, people, solo, creator), castNames).map((l) => l.who))}
                  place={places[b.id] ?? null}
                />
              );
            })}
                {/* A chamada final só é cobrada em vídeo de venda, e aqui no fim, onde ela entraria. */}
                {missingCall(blocks, video.objective) && (
                  <div className="flex flex-col gap-1 border-t border-border pt-4">
                    <p className="text-sm leading-relaxed">Falta a chamada final: diga o que a pessoa faz para comprar.</p>
                    <button type="button" onClick={() => addBlock("chamada")} disabled={busy !== null} className="flex min-h-11 items-center self-start text-sm font-semibold underline disabled:opacity-40">
                      Escrever a chamada
                    </button>
                  </div>
                )}
                <button type="button" onClick={() => addBlock()} disabled={busy !== null} aria-label="Adicionar cena" className="flex min-h-12 items-center gap-1.5 self-start text-sm font-semibold disabled:opacity-40">
                  <Plus className="size-4" strokeWidth={2} aria-hidden="true" />
                  Cena
                </button>
              </div>
            )}

            {busy && busy !== "rascunho" && busy !== "seguir" && busy !== "revisar" && busy !== "adicionar" && busy !== "historia" && busy !== "mover" && <p className="label-set text-muted-foreground"><Thinking label="Reescrevendo a parte" /></p>}
            {error && (
              <p role="alert" className="rounded-2xl border border-destructive/40 bg-card p-4 text-sm text-destructive">
                {error}
              </p>
            )}

            {blocks.length > 0 && video.start_door !== "roteiro" && (
              <button type="button" onClick={() => setStoryOpen(true)} disabled={busy !== null} className="min-h-11 self-start text-sm font-semibold underline disabled:opacity-40">
                {busy === "rascunho" ? <Thinking label="Escrevendo" steps={STEPS.roteiro} /> : "Mudar a história e reescrever"}
              </button>
            )}

            {storyOpen && (
              <Folha title="A história" summary="O roteiro é reescrito a partir daqui." onClose={() => setStoryOpen(false)}>
                <div className="flex flex-col gap-4 px-2 pb-2">
                  {busy === "historia" ? (
                    <Thinking label="Mudando a história" steps={STEPS.historia} />
                  ) : (
                    <>
                      <StoryEditor text={storyDraft} onChange={setStoryDraft} onBlur={saveStory} />
                      <StoryAsk busy={busy !== null} onAsk={developStory} />
                    </>
                  )}
                  <button
                    type="button"
                    disabled={busy !== null || !storyDraft.trim()}
                    onClick={() => {
                      setStoryOpen(false);
                      draft();
                    }}
                    className="min-h-13 rounded-full bg-primary font-bold text-primary-foreground disabled:opacity-40"
                  >
                    Reescrever o roteiro
                  </button>
                </div>
              </Folha>
            )}
          </>
        )}
      </div>

      {removed && (
        <div role="status" className="fixed inset-x-4 bottom-24 z-40 mx-auto flex max-w-md items-center justify-between gap-3 rounded-full bg-foreground py-1.5 pl-5 pr-1.5 text-sm font-semibold text-background">
          <span>
            Cena {removed.number} excluída
            {(() => {
              const n = removed.parts.reduce((sum, p) => sum + (shotCount[p.id] ?? 0), 0);
              return n ? ` com ${n === 1 ? "1 plano" : `${n} planos`}` : "";
            })()}
          </span>
          <button type="button" onClick={undoRemoval} className="min-h-11 rounded-full px-4 underline">
            Desfazer
          </button>
        </div>
      )}

      {blocks.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card pb-[env(safe-area-inset-bottom)]">
          <div className="mx-auto flex max-w-lg gap-2.5 px-4 py-3">
            <button
              type="button"
              onClick={copy}
              className="flex min-h-13 items-center gap-2 rounded-full border-[1.5px] border-foreground px-5 font-semibold"
            >
              {copied ? <Check className="size-5" strokeWidth={2} aria-hidden="true" /> : <Copy className="size-5" strokeWidth={1.75} aria-hidden="true" />}
              {copied ? "Copiado" : "Copiar"}
            </button>
            <button
              type="button"
              onClick={finish}
              disabled={busy !== null}
              className="min-h-13 flex-1 rounded-full bg-primary font-bold text-primary-foreground disabled:opacity-40"
            >
              {busy === "seguir" ? <Thinking label="Montando os planos" steps={STEPS.planos} /> : "Roteiro pronto"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
