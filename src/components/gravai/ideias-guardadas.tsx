"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Archive, ArchiveRestore, BookmarkMinus, ChevronLeft, ClipboardPaste, FolderPlus, MoreHorizontal, PenLine, Plus, Trash2 } from "lucide-react";
import { ColarNotas } from "@/components/gravai/colar-notas";
import { Explain } from "@/components/gravai/explain";
import { useConfirm } from "@/components/gravai/confirm";
import { archiveSavedIdea, deleteOwnIdea, saveOwnIdea, updateSavedIdea, useSavedIdeas, type SavedIdea } from "@/components/gravai/guardar";
import { OpenVideoLink, UseIdeaButton } from "@/components/gravai/idea-action";
import { StartSheet } from "@/components/gravai/ideias-quinzena";
import {
  BackToFolders,
  FolderList,
  FolderMenu,
  FolderSheet,
  LibraryChips,
  LibraryIcon,
  LibraryTop,
  PickSheet,
  SheetAction,
  toggleInFolder,
  useDeleteFolder,
  useFolderNames,
  useFolders,
  type LibraryView,
} from "@/components/gravai/pastas";
import { Folha } from "@/components/gravai/folha";
import { BackLink } from "@/components/gravai/voltar";
import { createClient } from "@/lib/supabase/client";
import { folderCounts, foldersOf, matchesSearch } from "@/lib/pastas";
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
// Fica numa folha aberta pelo +; com uma pasta aberta, a ideia nova já entra nela.
// Depois de guardar, a folha continua aberta para a próxima.
function OwnIdeaForm({ folder }: { folder?: { id: string; name: string } }) {
  const [title, setTitle] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);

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
    setNote(idea ? (folder ? `Guardada em ${folder.name}. Pode escrever a próxima.` : "Guardada. Pode escrever a próxima.") : "Não deu para guardar. Tente de novo.");
  }

  return (
    <form
      className="flex flex-col gap-3 px-2"
      onSubmit={(e) => {
        e.preventDefault();
        keep();
      }}
    >
      <label className="flex flex-col gap-1.5">
        <span className="text-sm font-semibold">Sua ideia</span>
        <textarea
          autoFocus
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setNote(null);
          }}
          rows={4}
          maxLength={1500}
          placeholder="O que acontece, quem aparece, como termina"
          className={`${box} resize-none`}
        />
      </label>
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
      <button type="submit" disabled={busy || text.trim().length < 8} className="min-h-12 rounded-full bg-primary font-bold text-primary-foreground disabled:opacity-40">
        {busy ? "Guardando…" : "Guardar"}
      </button>
      {note && (
        <p role="status" className="text-sm text-muted-foreground">
          {note}
        </p>
      )}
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
// Como a biblioteca do Spotify: no topo, a lupa e o + (escrever, colar, nova pasta); embaixo, Todas ou Pastas.
// Uma pasta abre como página, com o ⋯ para escolher ideias, renomear e apagar. O arquivo é a última linha das pastas.
export function IdeiasGuardadas() {
  const { confirm, sheet } = useConfirm();
  const { remove: removeFolder, sheet: folderSheet } = useDeleteFolder();
  const saved = useSavedIdeas();
  const folders = useFolders();
  const [platforms, setPlatforms] = useState<string[]>([]);
  const [picked, setPicked] = useState<SavedIdea | null>(null);
  const [query, setQuery] = useState("");
  const [chosenView, setView] = useState<LibraryView>({ at: "todas" });
  // Vindo de "Anotar uma ideia" no Início (?anotar=1), já abre para escrever.
  const anotar = useSearchParams().has("anotar");
  const [open, setOpen] = useState<null | "mais" | "escrever" | "colar" | "menu" | "escolher">(anotar ? "escrever" : null);
  const [creating, setCreating] = useState(false);

  const active = useMemo(() => (saved ?? []).filter((i) => !i.archived_at), [saved]);
  const archived = (saved ?? []).length - active.length;
  const folder = chosenView.at === "pasta" ? folders?.folders.find((f) => f.id === chosenView.id) : undefined;
  // A pasta aberta foi apagada, ou o arquivo ficou vazio: volta para a lista de pastas.
  const view: LibraryView = (chosenView.at === "pasta" && folders && !folder) || (chosenView.at === "arquivadas" && archived === 0) ? { at: "pastas" } : chosenView;
  const counts = useMemo(() => folderCounts("ideia", folders?.items ?? [], new Set(active.map((i) => i.id))), [folders, active]);
  const searching = query.trim() !== "";
  // Buscando na lista de pastas, a busca olha todas as ideias.
  const listing = view.at !== "pastas" || searching;
  const shown = (view.at === "arquivadas" ? (saved ?? []).filter((i) => i.archived_at) : active)
    .filter((i) => view.at !== "pasta" || foldersOf("ideia", i.id, folders?.items ?? []).includes(view.id))
    .filter((i) => matchesSearch(query, i.title, i.brief, i.situation, i.hook, i.payoff));

  useEffect(() => {
    createClient()
      .from("creator_profiles")
      .select("platforms")
      .maybeSingle()
      .then(({ data }) => setPlatforms(data?.platforms ?? []));
  }, []);

  async function remove(idea: SavedIdea) {
    const own = idea.source === "pessoa";
    const ok = await confirm(
      own
        ? { title: "Apagar a sua ideia?", text: "O texto que você escreveu sai das guardadas. Se só quiser tirar da frente, use Arquivar.", action: "Apagar", danger: true }
        : { title: "Tirar das guardadas?", text: "A ideia sugerida sai da lista. Se só quiser tirar da frente, use Arquivar.", action: "Tirar" },
    );
    if (ok) await deleteOwnIdea(idea);
  }

  const goTo = (v: LibraryView) => {
    setView(v);
    setQuery("");
    setCreating(false);
  };
  const inside = view.at === "pasta" || view.at === "arquivadas";
  const icon = "size-5";

  const emptyText = searching
    ? `Nenhuma ideia com “${query.trim()}”${folder ? ` em ${folder.name}` : ""}.`
    : saved && saved.length === 0
      ? "Nenhuma ideia guardada ainda. Toque no + para escrever a sua, ou no marcador de uma ideia sugerida."
      : "Nenhuma ideia aqui.";

  return (
    <section aria-label="Ideias guardadas" className="flex flex-col gap-4">
      {sheet}
      {folderSheet}
      <LibraryTop
        eyebrow={view.at === "pasta" ? "Pasta" : "Ideias"}
        title={folder?.name ?? (view.at === "arquivadas" ? "Arquivadas" : "Guardadas")}
        back={
          inside ? (
            <BackToFolders onClick={() => goTo({ at: "pastas" })} />
          ) : (
            <BackLink href="/novo" className="-ml-3 flex size-11 items-center justify-center">
              <ChevronLeft className="size-6" strokeWidth={1.75} aria-hidden="true" />
            </BackLink>
          )
        }
        search={{ label: folder ? `Buscar em ${folder.name}` : "Buscar nas ideias", value: query, onChange: setQuery }}
      >
        {view.at !== "arquivadas" && (
          <LibraryIcon label={folder ? `Guardar uma ideia em ${folder.name}` : "Guardar uma ideia"} onClick={() => setOpen("mais")}>
            <Plus className={icon} strokeWidth={1.75} aria-hidden="true" />
          </LibraryIcon>
        )}
        {folder && (
          <LibraryIcon label={`Opções da pasta ${folder.name}`} onClick={() => setOpen("menu")}>
            <MoreHorizontal className={icon} strokeWidth={1.75} aria-hidden="true" />
          </LibraryIcon>
        )}
      </LibraryTop>

      {saved === null && <p className="label-set text-muted-foreground">Carregando…</p>}

      {saved && !inside && (
        <LibraryChips all="Todas" total={active.length} folders={folders?.folders.length ?? 0} view={view.at === "pastas" ? "pastas" : "todas"} onChange={(v) => goTo({ at: v })} />
      )}

      {saved && !listing && <FolderList unit={["ideia", "ideias"]} counts={counts} onOpen={goTo} creating={creating} onCreating={setCreating} archived={archived} />}

      {saved && listing && shown.length === 0 && (
        <div className="flex flex-col items-start gap-3 rounded-2xl bg-card p-4">
          <p className="text-sm leading-relaxed text-muted-foreground">{folder && !searching ? "Nada nesta pasta ainda." : emptyText}</p>
          {folder && !searching && active.length > 0 && (
            <button type="button" onClick={() => setOpen("escolher")} className="min-h-11 rounded-full border border-foreground px-5 text-sm font-bold">
              Escolher ideias
            </button>
          )}
        </div>
      )}
      {listing && shown.map((idea) => <IdeaCard key={idea.id} idea={idea} onUse={() => setPicked(idea)} onRemove={() => remove(idea)} />)}

      {open === "mais" && (
        <Folha title={folder ? `Guardar em ${folder.name}` : "Guardar"} onClose={() => setOpen(null)}>
          <div className="flex flex-col gap-1 px-2">
            <SheetAction onClick={() => setOpen("escrever")} icon={<PenLine className={icon} strokeWidth={1.75} aria-hidden="true" />}>
              Escrever uma ideia
            </SheetAction>
            <SheetAction onClick={() => setOpen("colar")} icon={<ClipboardPaste className={icon} strokeWidth={1.75} aria-hidden="true" />}>
              Colar do bloco de notas
            </SheetAction>
            {!folder && (
              <SheetAction
                onClick={() => {
                  setOpen(null);
                  goTo({ at: "pastas" });
                  setCreating(true);
                }}
                icon={<FolderPlus className={icon} strokeWidth={1.75} aria-hidden="true" />}
              >
                Nova pasta
              </SheetAction>
            )}
          </div>
        </Folha>
      )}
      {open === "escrever" && (
        <Folha title={folder ? `Escrever em ${folder.name}` : "Escrever uma ideia"} focusTitle={false} onClose={() => setOpen(null)}>
          <OwnIdeaForm folder={folder} />
        </Folha>
      )}
      {open === "colar" && <ColarNotas folderId={folder?.id} onClose={() => setOpen(null)} />}
      {open === "menu" && folder && (
        <FolderMenu
          folder={folder}
          pickLabel="Escolher ideias"
          onPick={() => setOpen("escolher")}
          onDelete={async () => {
            if (await removeFolder(folder)) goTo({ at: "pastas" });
          }}
          onClose={() => setOpen((o) => (o === "menu" ? null : o))}
        />
      )}
      {open === "escolher" && folder && (
        <PickSheet
          kind="ideia"
          folder={folder}
          title="Escolher ideias"
          items={active.map((i) => ({ id: i.id, title: i.title, detail: (i.source === "pessoa" && i.brief) || i.situation || i.hook }))}
          onClose={() => setOpen(null)}
        />
      )}
      {picked && <StartSheet idea={picked} platforms={platforms} onStart={(a) => startFromSaved(picked, a)} onClose={() => setPicked(null)} />}
    </section>
  );
}
