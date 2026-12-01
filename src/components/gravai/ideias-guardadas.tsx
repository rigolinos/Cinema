"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Archive, ArchiveRestore, BookmarkMinus, ClipboardPaste, MoreHorizontal, Plus, Trash2 } from "lucide-react";
import { ColarNotas } from "@/components/gravai/colar-notas";
import { Explain } from "@/components/gravai/explain";
import { useConfirm } from "@/components/gravai/confirm";
import { archiveSavedIdea, deleteOwnIdea, saveOwnIdea, updateSavedIdea, useSavedIdeas, type SavedIdea } from "@/components/gravai/guardar";
import { OpenVideoLink, UseIdeaButton } from "@/components/gravai/idea-action";
import { StartSheet } from "@/components/gravai/ideias-quinzena";
import { FolderBar, FolderSheet, SearchField, SheetAction, toggleInFolder, useFolderNames, useFolders } from "@/components/gravai/pastas";
import { createClient } from "@/lib/supabase/client";
import { folderCounts, foldersOf, matchesSearch, type FolderFilter } from "@/lib/pastas";
import type { QuickStart } from "@/lib/quinzena";

async function startFromSaved(idea: SavedIdea, answers: QuickStart): Promise<string | null> {
  const { data, error } = await createClient().rpc("start_video_from_saved", {
    p_saved_id: idea.id,
    p_objective: answers.objective,
    p_platforms: answers.platforms,
    p_duration: answers.durationS,
    p_resources: answers.resources,
  });
  return error || !data ? null : (data as string);
}

const box = "w-full rounded-xl border border-input bg-card px-3.5 py-3 text-base leading-relaxed outline-none focus:border-foreground";
// Na edição, o campo é sublinhado: a pessoa escreve em cima da própria ideia.
const line = "w-full border-b border-input bg-transparent pb-1 text-base leading-relaxed outline-none focus:border-foreground";

// Anotar rápido, como no bloco de notas: o título é opcional, a ideia é o que importa.
// Com uma pasta aberta, a ideia nova já entra nela.
function OwnIdeaForm({ folder }: { folder?: { id: string; name: string } }) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [pasting, setPasting] = useState(false);
  const ideaBox = useRef<HTMLTextAreaElement | null>(null);

  // Vindo de "Anotar uma ideia" no Início, o cursor já está na ideia.
  useEffect(() => {
    if (new URLSearchParams(window.location.search).has("anotar")) ideaBox.current?.focus();
  }, []);

  async function keep() {
    setBusy(true);
    setNote(null);
    const idea = await saveOwnIdea(text, title);
    if (idea && folder) await toggleInFolder("ideia", idea.id, folder.id, true);
    setBusy(false);
    if (idea) {
      setTitle("");
      setText("");
    }
    setNote(idea ? (folder ? `Guardada em ${folder.name}` : "Guardada") : "Não deu para guardar. Tente de novo.");
  }

  return (
    <form
      className="flex flex-col gap-3 rounded-2xl border border-border p-4"
      onSubmit={(e) => {
        e.preventDefault();
        keep();
      }}
    >
      <h2 className="font-bold">Guardar uma ideia minha</h2>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">
          Título <span className="font-normal text-muted-foreground">(opcional)</span>
        </span>
        <input
          value={title}
          maxLength={140}
          onChange={(e) => {
            setTitle(e.target.value);
            setNote(null);
          }}
          placeholder="Ex.: Mãe na porta"
          className={box}
        />
      </label>
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">Sua ideia</span>
        <textarea
          ref={ideaBox}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setNote(null);
          }}
          rows={3}
          maxLength={1500}
          placeholder="O que acontece, quem aparece, como termina"
          className={`${box} resize-none`}
        />
      </label>
      <button type="submit" disabled={busy || text.trim().length < 8} className="min-h-12 rounded-full bg-primary font-bold text-primary-foreground disabled:opacity-40">
        {busy ? "Guardando…" : "Guardar"}
      </button>
      {note && (
        <p role="status" className="text-sm text-muted-foreground">
          {note}
        </p>
      )}
      {/* Muitas ideias anotadas no celular: cola tudo de uma vez. */}
      <button type="button" onClick={() => setPasting(true)} className="flex min-h-11 items-center gap-2 self-start text-sm font-semibold underline">
        <ClipboardPaste className="size-4" strokeWidth={1.75} aria-hidden="true" />
        Colar várias do bloco de notas
      </button>
      {pasting && <ColarNotas folderId={folder?.id} onClose={() => setPasting(false)} />}
    </form>
  );
}

// Um cartão: lê-se de relance; um toque no texto abre para editar, e "+ Acrescentar" leva o cursor ao fim.
// O ⋯ abre a folha com as pastas, o arquivo e apagar.
function IdeaCard({ idea, onUse, onRemove }: { idea: SavedIdea; onUse: () => void; onRemove: () => void }) {
  const own = idea.source === "pessoa";
  const folderNames = useFolderNames("ideia", idea.id);
  const [options, setOptions] = useState(false);
  const shown = (own && idea.brief) || idea.situation || idea.hook;
  const [editing, setEditing] = useState<null | "inteira" | "fim">(null);
  const [title, setTitle] = useState(idea.title);
  const [text, setText] = useState(shown);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const textBox = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    if (editing !== "fim") return;
    const el = textBox.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);

  function open(where: "inteira" | "fim") {
    setTitle(idea.title);
    setText(where === "fim" && shown.trim() ? `${shown.trimEnd()}\n` : shown);
    setError(null);
    setEditing(where);
  }

  async function save() {
    setBusy(true);
    const ok = await updateSavedIdea(idea, title, text);
    setBusy(false);
    if (ok) setEditing(null);
    else setError("Não deu para salvar. Tente de novo.");
  }

  const detail = [idea.payoff && `Como termina: ${idea.payoff}`, idea.why].filter(Boolean).join(" ");

  return (
    <article className="flex flex-col gap-2 rounded-2xl bg-card p-4">
      <div className="flex items-center justify-between gap-2">
        <span className="label-set min-w-0 text-muted-foreground">
          {[own ? "Sua ideia" : "Sugerida", idea.video_id && "Em vídeo", idea.archived_at && "Arquivada", ...folderNames].filter(Boolean).join(" · ")}
        </span>
        <button type="button" onClick={() => setOptions(true)} aria-label={`Opções da ideia: ${idea.title}`} className="-my-2.5 -mr-2.5 flex size-11 shrink-0 items-center justify-center">
          <MoreHorizontal className="size-5" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
      {options && (
        <FolderSheet kind="ideia" id={idea.id} title={idea.title} onClose={() => setOptions(false)}>
          <SheetAction
            onClick={async () => {
              setOptions(false);
              await archiveSavedIdea(idea, !idea.archived_at);
            }}
            icon={idea.archived_at ? <ArchiveRestore className="size-5" strokeWidth={1.75} aria-hidden="true" /> : <Archive className="size-5" strokeWidth={1.75} aria-hidden="true" />}
          >
            {idea.archived_at ? "Tirar do arquivo" : "Arquivar"}
          </SheetAction>
          <SheetAction
            danger={own}
            onClick={() => {
              setOptions(false);
              onRemove();
            }}
            icon={own ? <Trash2 className="size-5" strokeWidth={1.75} aria-hidden="true" /> : <BookmarkMinus className="size-5" strokeWidth={1.75} aria-hidden="true" />}
          >
            {own ? "Apagar a ideia" : "Tirar das guardadas"}
          </SheetAction>
        </FolderSheet>
      )}

      {editing ? (
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            save();
          }}
        >
          <label className="flex flex-col gap-1">
            <span className="sr-only">Título</span>
            <input value={title} maxLength={140} autoFocus={editing === "inteira"} onChange={(e) => setTitle(e.target.value)} className={`${line} idea-title`} />
          </label>
          <label className="flex flex-col gap-1">
            <span className="sr-only">Ideia</span>
            <textarea ref={textBox} value={text} rows={4} maxLength={own ? 1500 : 600} onChange={(e) => setText(e.target.value)} className={`${line} resize-none text-[15px]`} />
          </label>
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex items-center gap-4">
            <button type="submit" disabled={busy || text.trim().length < 8} className="min-h-11 rounded-full bg-primary px-6 text-sm font-bold text-primary-foreground disabled:opacity-40">
              {busy ? "Salvando…" : "Salvar"}
            </button>
            <button type="button" onClick={() => setEditing(null)} className="min-h-11 text-sm font-semibold text-muted-foreground">
              Cancelar
            </button>
          </div>
        </form>
      ) : (
        <>
          <button type="button" onClick={() => open("inteira")} aria-label={`Editar a ideia: ${idea.title}`} className="flex flex-col gap-2 text-left">
            <h3 className="idea-title">{idea.title}</h3>
            <p className="whitespace-pre-line text-[15px] leading-relaxed">{shown}</p>
          </button>
          <div className="flex items-end justify-between gap-3">
            <span className="flex min-w-0 flex-1 flex-col items-start gap-1">
              {detail && (
                <Explain id="ideia-porque" question="Ver como termina" closed className="min-w-0">
                  {detail}
                </Explain>
              )}
              <button type="button" onClick={() => open("fim")} aria-label={`Acrescentar à ideia: ${idea.title}`} className="-ml-1 flex min-h-11 items-center gap-1 px-1 text-sm font-semibold text-muted-foreground">
                <Plus className="size-4" strokeWidth={1.75} aria-hidden="true" />
                Acrescentar
              </button>
            </span>
            <span className="ml-auto">{idea.video_id ? <OpenVideoLink href={`/video/${idea.video_id}`} /> : <UseIdeaButton onClick={onUse} ariaLabel={`Usar a ideia: ${idea.title}`} />}</span>
          </div>
        </>
      )}
    </article>
  );
}

// Ideias: as que a pessoa guardou com o marcador e as que ela mesma escreveu.
// Com muitas ideias, a busca e as pastas ajudam a achar; o arquivo tira da frente sem apagar.
export function IdeiasGuardadas() {
  const { confirm, sheet } = useConfirm();
  const saved = useSavedIdeas();
  const folders = useFolders();
  const [platforms, setPlatforms] = useState<string[]>([]);
  const [picked, setPicked] = useState<SavedIdea | null>(null);
  const [query, setQuery] = useState("");
  const [chosenFilter, setFilter] = useState<FolderFilter>("todas");
  const onFilter = useCallback((f: FolderFilter) => setFilter(f), []);

  const active = useMemo(() => (saved ?? []).filter((i) => !i.archived_at), [saved]);
  const archived = (saved ?? []).length - active.length;
  // Tirou a última do arquivo: volta para Todas.
  const filter = chosenFilter === "arquivadas" && archived === 0 ? "todas" : chosenFilter;
  const counts = useMemo(() => folderCounts("ideia", folders?.items ?? [], new Set(active.map((i) => i.id))), [folders, active]);
  const openFolder = typeof filter === "object" ? folders?.folders.find((f) => f.id === filter.folder) : undefined;
  const shown = (filter === "arquivadas" ? (saved ?? []).filter((i) => i.archived_at) : active)
    .filter((i) => typeof filter !== "object" || foldersOf("ideia", i.id, folders?.items ?? []).includes(filter.folder))
    .filter((i) => matchesSearch(query, i.title, i.brief, i.situation, i.hook, i.payoff));


  useEffect(() => {
    createClient()
      .from("creator_profiles")
      .select("platforms")
      .maybeSingle()
      .then(({ data }) => setPlatforms(data?.platforms ?? []));
  }, []);

  if (saved === null) return <p className="label-set text-muted-foreground">Carregando…</p>;
  async function remove(idea: SavedIdea) {
    const own = idea.source === "pessoa";
    const ok = await confirm(
      own
        ? { title: "Apagar a sua ideia?", text: "O texto que você escreveu sai das guardadas. Se só quiser tirar da frente, use Arquivar.", action: "Apagar", danger: true }
        : { title: "Tirar das guardadas?", text: "A ideia sugerida sai da lista. Se só quiser tirar da frente, use Arquivar.", action: "Tirar" },
    );
    if (ok) await deleteOwnIdea(idea);
  }

  const emptyText = query.trim()
    ? `Nenhuma ideia com “${query.trim()}”${openFolder ? ` em ${openFolder.name}` : ""}.`
    : openFolder
      ? "Nada nesta pasta ainda. No ⋯ de uma ideia, marque esta pasta."
      : "Nenhuma ideia aqui.";

  return (
    <section aria-label="Ideias guardadas" className="flex flex-col gap-2.5">
      {sheet}
      {/* O formulário fica sempre no mesmo lugar: a primeira ideia guardada não pode fechar a colagem aberta. */}
      <OwnIdeaForm folder={openFolder} />
      {saved.length === 0 ? (
        <p className="mt-2 rounded-2xl bg-card p-4 text-sm leading-relaxed text-muted-foreground">
          Nenhuma ideia guardada ainda. Escreva a sua aqui em cima ou toque no marcador de uma ideia sugerida.
        </p>
      ) : (
        <>
          <div className="mt-2 flex flex-col gap-2.5">
            <SearchField label="Buscar nas ideias" value={query} onChange={setQuery} />
            <FolderBar label="Pastas das ideias" value={filter} onChange={onFilter} total={active.length} counts={counts} archived={archived} />
          </div>
          {filter === "arquivadas" && <h2 className="label-set text-muted-foreground">Arquivo</h2>}
          {shown.length === 0 && <p className="rounded-2xl bg-card p-4 text-sm leading-relaxed text-muted-foreground">{emptyText}</p>}
        </>
      )}
      {shown.map((idea) => (
        <IdeaCard key={idea.id} idea={idea} onUse={() => setPicked(idea)} onRemove={() => remove(idea)} />
      ))}
      {picked && <StartSheet idea={picked} platforms={platforms} onStart={(a) => startFromSaved(picked, a)} onClose={() => setPicked(null)} />}
    </section>
  );
}
