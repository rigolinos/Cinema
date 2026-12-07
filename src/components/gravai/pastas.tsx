"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Archive, Check, ChevronLeft, Folder as FolderIcon, ListChecks, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { useConfirm } from "@/components/gravai/confirm";
import { Folha } from "@/components/gravai/folha";
import { createClient } from "@/lib/supabase/client";
import { FOLDER_NAME_MAX, cleanFolderName, folderDiff, foldersOf, itemKey, matchesSearch, sortFolders, type Folder, type FolderItem, type FolderKind } from "@/lib/pastas";
import { cn } from "@/lib/utils";

// Pastas da pessoa, uma lista só para o app inteiro: criar uma pasta na folha já aparece na lista.
interface State {
  folders: Folder[];
  items: FolderItem[];
}

let state: State | null = null;
let loading = false;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((l) => l());
const set = (next: State) => {
  state = next;
  notify();
};

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

async function load() {
  if (loading) return;
  loading = true;
  const db = createClient();
  const [f, i] = await Promise.all([db.from("folders").select("id, name, created_at"), db.from("folder_items").select("id, folder_id, saved_idea_id, video_id")]);
  loading = false;
  set({ folders: sortFolders((f.data ?? []) as Folder[]), items: (i.data ?? []) as FolderItem[] });
}

export function useFolders(): State | null {
  const s = useSyncExternalStore(subscribe, () => state, () => null);
  useEffect(() => {
    if (state === null) load();
  }, []);
  return s;
}

// Devolve a pasta criada, ou o motivo de não ter dado.
export async function createFolder(name: string): Promise<Folder | string> {
  const clean = cleanFolderName(name);
  if (!clean) return "Escreva o nome da pasta.";
  if (state?.folders.some((f) => f.name.toLowerCase() === clean.toLowerCase())) return "Já existe uma pasta com esse nome.";
  const { data, error } = await createClient().from("folders").insert({ name: clean }).select("id, name, created_at").single();
  if (error || !data) return error?.code === "23505" ? "Já existe uma pasta com esse nome." : "Não deu para criar a pasta. Tente de novo.";
  const folder = data as Folder;
  set({ folders: sortFolders([...(state?.folders ?? []), folder]), items: state?.items ?? [] });
  return folder;
}

export async function renameFolder(id: string, name: string): Promise<string | null> {
  const clean = cleanFolderName(name);
  if (!clean) return "Escreva o nome da pasta.";
  if (state?.folders.some((f) => f.id !== id && f.name.toLowerCase() === clean.toLowerCase())) return "Já existe uma pasta com esse nome.";
  const { error } = await createClient().from("folders").update({ name: clean }).eq("id", id);
  if (error) return error.code === "23505" ? "Já existe uma pasta com esse nome." : "Não deu para renomear. Tente de novo.";
  set({ folders: sortFolders((state?.folders ?? []).map((f) => (f.id === id ? { ...f, name: clean } : f))), items: state?.items ?? [] });
  return null;
}

// Apagar a pasta não apaga o que estava nela.
export async function deleteFolder(id: string): Promise<boolean> {
  const { error } = await createClient().from("folders").delete().eq("id", id);
  if (error) return false;
  set({ folders: (state?.folders ?? []).filter((f) => f.id !== id), items: (state?.items ?? []).filter((i) => i.folder_id !== id) });
  return true;
}

// Põe ou tira a ideia (ou o vídeo) de uma pasta.
export async function toggleInFolder(kind: FolderKind, id: string, folderId: string, on: boolean): Promise<boolean> {
  const db = createClient();
  const current = foldersOf(kind, id, state?.items ?? []);
  const { add, remove } = folderDiff(current, on ? [...current, folderId] : current.filter((f) => f !== folderId));
  const column = kind === "ideia" ? "saved_idea_id" : "video_id";
  if (add.length) {
    const { data, error } = await db
      .from("folder_items")
      .insert({ folder_id: folderId, [column]: id })
      .select("id, folder_id, saved_idea_id, video_id")
      .single();
    if (error || !data) return false;
    set({ folders: state?.folders ?? [], items: [...(state?.items ?? []), data as FolderItem] });
  }
  if (remove.length) {
    const { error } = await db.from("folder_items").delete().eq("folder_id", folderId).eq(column, id);
    if (error) return false;
    set({ folders: state?.folders ?? [], items: (state?.items ?? []).filter((i) => !(i.folder_id === folderId && i[column] === id)) });
  }
  return true;
}

// Põe várias ideias (ou vídeos) de uma vez numa pasta.
export async function addAllToFolder(kind: FolderKind, ids: string[], folderId: string): Promise<boolean> {
  if (ids.length === 0) return true;
  const column = kind === "ideia" ? "saved_idea_id" : "video_id";
  const { data, error } = await createClient()
    .from("folder_items")
    .insert(ids.map((id) => ({ folder_id: folderId, [column]: id })))
    .select("id, folder_id, saved_idea_id, video_id");
  if (error || !data) return false;
  set({ folders: state?.folders ?? [], items: [...(state?.items ?? []), ...(data as FolderItem[])] });
  return true;
}

// Nomes das pastas de um item, para mostrar no cartão.
export function useFolderNames(kind: FolderKind, id: string): string[] {
  const s = useFolders();
  if (!s) return [];
  const ids = foldersOf(kind, id, s.items);
  return s.folders.filter((f) => ids.includes(f.id)).map((f) => f.name);
}

const chip = "flex min-h-11 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-input px-4 text-sm font-semibold";
const chipOn = "border-foreground bg-foreground text-background";
const field = "min-w-0 flex-1 rounded-full border border-input bg-card px-4 text-base outline-none focus:border-foreground";

// Nome novo (criar ou renomear) num campo só, sem abrir outra tela.
function NameField({ label, initial = "", action, onDone, onCancel }: { label: string; initial?: string; action: string; onDone: (name: string) => Promise<string | null>; onCancel: () => void }) {
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    const why = await onDone(name);
    setBusy(false);
    setError(why);
  }

  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="flex items-center gap-2">
        <label className="contents">
          <span className="sr-only">{label}</span>
          <input
            autoFocus
            value={name}
            maxLength={FOLDER_NAME_MAX}
            placeholder="Ex.: Gravar em dezembro"
            onChange={(e) => {
              setName(e.target.value);
              setError(null);
            }}
            onKeyDown={(e) => e.key === "Escape" && onCancel()}
            className={cn(field, "min-h-11")}
          />
        </label>
        <button type="submit" disabled={busy || !name.trim()} className="min-h-11 shrink-0 rounded-full bg-primary px-5 text-sm font-bold text-primary-foreground disabled:opacity-40">
          {action}
        </button>
        <button type="button" onClick={onCancel} aria-label="Cancelar" className="flex size-11 shrink-0 items-center justify-center text-muted-foreground">
          <X className="size-5" strokeWidth={1.75} aria-hidden="true" />
        </button>
      </div>
      {error && (
        <p role="alert" className="px-1 text-sm text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}

// Campo de busca da lista.
export function SearchField({ label, value, onChange, autoFocus = false }: { label: string; value: string; onChange: (v: string) => void; autoFocus?: boolean }) {
  return (
    <label className="relative flex items-center">
      <span className="sr-only">{label}</span>
      <Search className="pointer-events-none absolute left-4 size-4 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
      <input type="search" autoFocus={autoFocus} value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} className={cn(field, "min-h-12 pl-10 pr-11 [&::-webkit-search-cancel-button]:appearance-none")} />
      {value && (
        <button type="button" onClick={() => onChange("")} aria-label="Limpar a busca" className="absolute right-1 flex size-11 items-center justify-center text-muted-foreground">
          <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}
    </label>
  );
}

// ── Biblioteca (como a do Spotify): topo com lupa e +, Todas ou Pastas, e a pasta aberta como página ──

// Onde a pessoa está na lista: tudo, a lista de pastas, dentro de uma pasta ou no arquivo.
export type LibraryView = { at: "todas" } | { at: "pastas" } | { at: "pasta"; id: string } | { at: "arquivadas" };

// Botão redondo só com ícone, do topo da lista.
export function LibraryIcon({ label, onClick, expanded, children }: { label: string; onClick: () => void; expanded?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} aria-label={label} aria-expanded={expanded} className="flex size-11 shrink-0 items-center justify-center rounded-full border border-input">
      {children}
    </button>
  );
}

// Topo: o nome da lista (ou da pasta), a lupa, que abre a busca, e as ações (+, ⋯).
export function LibraryTop({
  eyebrow,
  title,
  back,
  search,
  children,
}: {
  eyebrow?: string; // a linha pequena acima do título ("Pasta")
  title: string;
  back?: React.ReactNode; // a seta de voltar, quando houver
  search: { label: string; value: string; onChange: (v: string) => void };
  children?: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const showing = open || search.value !== "";
  return (
    <div className="flex flex-col gap-3">
      {/* Os botões ficam na linha da seta: o nome da pasta, mesmo comprido, tem a largura toda. */}
      <div className="-mt-3 flex min-h-11 items-center justify-between gap-2">
        {back ?? <span />}
        <div className="flex shrink-0 gap-2">
          <LibraryIcon
            label={search.label}
            expanded={showing}
            onClick={() => {
              if (showing) search.onChange("");
              setOpen(!showing);
            }}
          >
            <Search className="size-5" strokeWidth={1.75} aria-hidden="true" />
          </LibraryIcon>
          {children}
        </div>
      </div>
      <header className="flex min-w-0 flex-col gap-1.5">
        {eyebrow && <p className="label-set text-muted-foreground">{eyebrow}</p>}
        <h1 className="font-display text-[30px] leading-tight [overflow-wrap:break-word]">{title}</h1>
      </header>
      {showing && <SearchField label={search.label} value={search.value} onChange={search.onChange} autoFocus />}
    </div>
  );
}

// Todas ou Pastas: dois filtros, em vez de uma fila com todas as pastas.
export function LibraryChips({ all, total, folders, view, onChange }: { all: string; total: number; folders: number; view: "todas" | "pastas"; onChange: (v: "todas" | "pastas") => void }) {
  const option = (v: "todas" | "pastas", text: string, n: number) => (
    <button type="button" aria-pressed={view === v} onClick={() => onChange(v)} className={cn(chip, view === v && chipOn)}>
      {text}
      <span className={cn("font-mono text-xs", view === v ? "text-background/70" : "text-muted-foreground")}>{n}</span>
    </button>
  );
  return (
    <div role="group" aria-label="Mostrar" className="flex gap-2">
      {option("todas", all, total)}
      {option("pastas", "Pastas", folders)}
    </div>
  );
}

const row = "flex min-h-16 w-full items-center gap-3 border-b border-border py-2 text-left";
const rowIcon = "flex size-11 shrink-0 items-center justify-center rounded-xl border border-input";

// A lista de pastas: Nova pasta primeiro, depois cada pasta com quantos itens tem e, nas ideias, o arquivo.
export function FolderList({
  unit,
  counts,
  onOpen,
  creating,
  onCreating,
  archived,
}: {
  unit: [string, string]; // ["ideia", "ideias"]
  counts: Map<string, number>;
  onOpen: (v: LibraryView) => void;
  creating: boolean;
  onCreating: (on: boolean) => void;
  archived?: number;
}) {
  const s = useFolders();
  const many = (n: number) => `${n} ${n === 1 ? unit[0] : unit[1]}`;
  return (
    <div className="flex flex-col">
      {creating ? (
        <div className="border-b border-border py-2">
          <NameField
            label="Nome da pasta nova"
            action="Criar"
            onCancel={() => onCreating(false)}
            onDone={async (name) => {
              const r = await createFolder(name);
              if (typeof r === "string") return r;
              onCreating(false);
              onOpen({ at: "pasta", id: r.id });
              return null;
            }}
          />
        </div>
      ) : (
        <button type="button" onClick={() => onCreating(true)} className={row}>
          <span className={cn(rowIcon, "border-dashed")}>
            <Plus className="size-5" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <span className="font-semibold">Nova pasta</span>
        </button>
      )}
      {s === null && <p className="label-set py-3 text-muted-foreground">Carregando…</p>}
      {s?.folders.map((f) => (
        <button key={f.id} type="button" onClick={() => onOpen({ at: "pasta", id: f.id })} className={row}>
          <span className={rowIcon}>
            <FolderIcon className="size-5" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-semibold">{f.name}</span>
            <span className="text-sm text-muted-foreground">{many(counts.get(f.id) ?? 0)}</span>
          </span>
        </button>
      ))}
      {archived !== undefined && archived > 0 && (
        <button type="button" onClick={() => onOpen({ at: "arquivadas" })} className={row}>
          <span className={rowIcon}>
            <Archive className="size-5" strokeWidth={1.75} aria-hidden="true" />
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="font-semibold">Arquivadas</span>
            <span className="text-sm text-muted-foreground">{many(archived)}</span>
          </span>
        </button>
      )}
      {s && s.folders.length === 0 && !creating && (
        <p className="py-3 text-sm leading-relaxed text-muted-foreground">Nenhuma pasta ainda. Crie uma com o nome que quiser, como “Gravar em dezembro” ou “Publis”.</p>
      )}
    </div>
  );
}

// O ⋯ da pasta aberta: escolher o que entra nela, renomear e apagar.
export function FolderMenu({ folder, pickLabel, onPick, onDelete, onClose }: { folder: Folder; pickLabel: string; onPick: () => void; onDelete: () => void; onClose: () => void }) {
  const [renaming, setRenaming] = useState(false);
  return (
    <Folha title={folder.name} summary="Pasta" onClose={onClose}>
      <div className="flex flex-col gap-1 px-2">
        <SheetAction
          onClick={() => {
            onClose();
            onPick();
          }}
          icon={<ListChecks className="size-5" strokeWidth={1.75} aria-hidden="true" />}
        >
          {pickLabel}
        </SheetAction>
        {renaming ? (
          <div className="py-1">
            <NameField
              label={`Novo nome da pasta ${folder.name}`}
              initial={folder.name}
              action="Salvar"
              onCancel={() => setRenaming(false)}
              onDone={async (name) => {
                const why = await renameFolder(folder.id, name);
                if (!why) onClose();
                return why;
              }}
            />
          </div>
        ) : (
          <SheetAction onClick={() => setRenaming(true)} icon={<Pencil className="size-5" strokeWidth={1.75} aria-hidden="true" />}>
            Renomear pasta
          </SheetAction>
        )}
        <SheetAction
          danger
          onClick={() => {
            onClose();
            onDelete();
          }}
          icon={<Trash2 className="size-5" strokeWidth={1.75} aria-hidden="true" />}
        >
          Apagar pasta
        </SheetAction>
      </div>
    </Folha>
  );
}

// Apagar a pasta, com a pergunta antes. Devolve se apagou.
export function useDeleteFolder() {
  const { confirm, sheet } = useConfirm();
  const remove = async (folder: Folder) => {
    const ok = await confirm({
      title: `Apagar a pasta “${folder.name}”?`,
      text: "Só a pasta some. O que estava nela continua em Todas.",
      action: "Apagar pasta",
      danger: true,
    });
    return ok && (await deleteFolder(folder.id));
  };
  return { remove, sheet };
}

// Deixa na pasta exatamente as escolhidas entre `among` (o que a lista mostrava). O resto da pasta não muda.
export async function setFolderMembers(kind: FolderKind, folderId: string, wanted: string[], among: string[]): Promise<boolean> {
  const column = kind === "ideia" ? "saved_idea_id" : "video_id";
  const current = (state?.items ?? []).filter((i) => i.folder_id === folderId).map((i) => itemKey(kind, i)).filter((id): id is string => Boolean(id));
  const add = wanted.filter((id) => !current.includes(id));
  const remove = current.filter((id) => among.includes(id) && !wanted.includes(id));
  if (add.length && !(await addAllToFolder(kind, add, folderId))) return false;
  if (remove.length) {
    const { error } = await createClient().from("folder_items").delete().eq("folder_id", folderId).in(column, remove);
    if (error) return false;
    set({ folders: state?.folders ?? [], items: (state?.items ?? []).filter((i) => !(i.folder_id === folderId && remove.includes(itemKey(kind, i) ?? ""))) });
  }
  return true;
}

// Escolher várias de uma vez para a pasta: marca e desmarca, e Pronto guarda.
export function PickSheet({
  kind,
  folder,
  title,
  items,
  onClose,
}: {
  kind: FolderKind;
  folder: Folder;
  title: string; // "Escolher ideias"
  items: { id: string; title: string; detail?: string }[];
  onClose: () => void;
}) {
  const s = useFolders();
  const [picked, setPicked] = useState<string[]>(() => items.filter((i) => foldersOf(kind, i.id, s?.items ?? []).includes(folder.id)).map((i) => i.id));
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const shown = items.filter((i) => matchesSearch(query, i.title, i.detail));

  async function done() {
    setBusy(true);
    const ok = await setFolderMembers(kind, folder.id, picked, items.map((i) => i.id));
    setBusy(false);
    if (ok) onClose();
    else setError("Não deu para guardar. Tente de novo.");
  }

  return (
    <Folha title={title} summary={folder.name} onClose={onClose}>
      <div className="flex flex-col gap-2 px-2">
        {items.length > 6 && <SearchField label="Buscar" value={query} onChange={setQuery} />}
        {items.length === 0 && <p className="px-2 text-sm text-muted-foreground">Nada para escolher ainda.</p>}
        <div className="flex flex-col">
          {shown.map((i) => {
            const on = picked.includes(i.id);
            return (
              <button
                key={i.id}
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => setPicked((list) => (on ? list.filter((x) => x !== i.id) : [...list, i.id]))}
                className="flex min-h-14 items-center gap-3 rounded-xl px-2 text-left"
              >
                <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-md border-2", on ? "border-foreground bg-foreground text-background" : "border-input")}>
                  {on && <Check className="size-4" strokeWidth={2.5} aria-hidden="true" />}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-[15px] font-semibold">{i.title}</span>
                  {i.detail && <span className="truncate text-sm text-muted-foreground">{i.detail}</span>}
                </span>
              </button>
            );
          })}
        </div>
        {error && (
          <p role="alert" className="px-2 text-sm text-destructive">
            {error}
          </p>
        )}
        <button type="button" onClick={done} disabled={busy} className="sticky bottom-0 mt-2 min-h-12 rounded-full bg-primary font-bold text-primary-foreground disabled:opacity-40">
          {busy ? "Guardando…" : picked.length === 1 ? "Pronto: 1 escolhida" : `Pronto: ${picked.length} escolhidas`}
        </button>
      </div>
    </Folha>
  );
}

// A seta de voltar de dentro da pasta ou do arquivo: volta para a lista de pastas.
export function BackToFolders({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-label="Voltar para as pastas" className="-ml-3 flex size-11 items-center justify-center">
      <ChevronLeft className="size-6" strokeWidth={1.75} aria-hidden="true" />
    </button>
  );
}

// Folha de um item: em que pastas ele está (marca e desmarca na hora) e, embaixo, as ações do item.
export function FolderSheet({ kind, id, title, onClose, children }: { kind: FolderKind; id: string; title: string; onClose: () => void; children?: React.ReactNode }) {
  const s = useFolders();
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inside = s ? foldersOf(kind, id, s.items) : [];

  async function flip(folderId: string, on: boolean) {
    setError(null);
    if (!(await toggleInFolder(kind, id, folderId, on))) setError("Não deu para mudar. Tente de novo.");
  }

  return (
    <Folha title={title} summary="Pastas" onClose={onClose}>
      <div className="flex flex-col gap-1 px-2">
        {s === null && <p className="label-set px-2 text-muted-foreground">Carregando…</p>}
        {s && s.folders.length === 0 && !creating && (
          <p className="px-2 pb-2 text-sm leading-relaxed text-muted-foreground">Nenhuma pasta ainda. Crie uma com o nome que quiser, como “Gravar em dezembro” ou “Publis”.</p>
        )}
        {s?.folders.map((f) => {
          const on = inside.includes(f.id);
          return (
            <button key={f.id} type="button" role="checkbox" aria-checked={on} onClick={() => flip(f.id, !on)} className="flex min-h-12 items-center gap-3 rounded-xl px-2 text-left text-[15px] font-semibold">
              <span className={cn("flex size-6 shrink-0 items-center justify-center rounded-md border-2", on ? "border-foreground bg-foreground text-background" : "border-input")}>
                {on && <Check className="size-4" strokeWidth={2.5} aria-hidden="true" />}
              </span>
              {f.name}
            </button>
          );
        })}
        {creating ? (
          <div className="py-1">
            <NameField
              label="Nome da pasta nova"
              action="Criar"
              onCancel={() => setCreating(false)}
              onDone={async (name) => {
                const r = await createFolder(name);
                if (typeof r === "string") return r;
                setCreating(false);
                await flip(r.id, true);
                return null;
              }}
            />
          </div>
        ) : (
          <button type="button" onClick={() => setCreating(true)} className="flex min-h-12 items-center gap-3 px-2 text-left text-sm font-semibold text-muted-foreground">
            <Plus className="size-5" strokeWidth={1.75} aria-hidden="true" />
            Nova pasta
          </button>
        )}
        {error && (
          <p role="alert" className="px-2 text-sm text-destructive">
            {error}
          </p>
        )}
        {children && <div className="mt-2 flex flex-col border-t border-border pt-2">{children}</div>}
      </div>
    </Folha>
  );
}

// Uma ação da folha (Arquivar, Apagar…).
export function SheetAction({ onClick, icon, danger = false, children }: { onClick: () => void; icon: React.ReactNode; danger?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} className={cn("flex min-h-12 items-center gap-3 px-2 text-left text-[15px] font-semibold", danger && "text-destructive")}>
      {icon}
      {children}
    </button>
  );
}
