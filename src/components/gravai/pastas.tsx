"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { Check, Plus, Search, X } from "lucide-react";
import { useConfirm } from "@/components/gravai/confirm";
import { Folha } from "@/components/gravai/folha";
import { createClient } from "@/lib/supabase/client";
import { FOLDER_NAME_MAX, cleanFolderName, folderDiff, foldersOf, sortFolders, type Folder, type FolderFilter, type FolderItem, type FolderKind } from "@/lib/pastas";
import { cn } from "@/lib/utils";

// Pastas da pessoa, uma lista só para o app inteiro: criar uma pasta na folha já aparece na barra.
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
export function SearchField({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) {
  return (
    <label className="relative flex items-center">
      <span className="sr-only">{label}</span>
      <Search className="pointer-events-none absolute left-4 size-4 text-muted-foreground" strokeWidth={1.75} aria-hidden="true" />
      <input type="search" value={value} onChange={(e) => onChange(e.target.value)} placeholder={label} className={cn(field, "min-h-12 pl-10 pr-11 [&::-webkit-search-cancel-button]:appearance-none")} />
      {value && (
        <button type="button" onClick={() => onChange("")} aria-label="Limpar a busca" className="absolute right-1 flex size-11 items-center justify-center text-muted-foreground">
          <X className="size-4" strokeWidth={1.75} aria-hidden="true" />
        </button>
      )}
    </label>
  );
}

const same = (a: FolderFilter, b: FolderFilter) => (typeof a === "string" || typeof b === "string" ? a === b : a.folder === b.folder);

// Barra de pastas: Todas, cada pasta com quantos itens tem, + Nova pasta e, nas ideias, o arquivo.
// Com uma pasta escolhida, aparecem Renomear e Apagar pasta logo abaixo.
export function FolderBar({
  label,
  value,
  onChange,
  total,
  counts,
  archived,
}: {
  label: string;
  value: FolderFilter;
  onChange: (f: FolderFilter) => void;
  total: number;
  counts: Map<string, number>;
  archived?: number; // sem ele, a barra não mostra o arquivo
}) {
  const s = useFolders();
  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const { confirm, sheet } = useConfirm();
  const folders = s?.folders ?? [];
  const picked = typeof value === "object" ? folders.find((f) => f.id === value.folder) : undefined;

  // A pasta escolhida foi apagada: volta para Todas.
  useEffect(() => {
    if (s && typeof value === "object" && !picked) onChange("todas");
  }, [s, value, picked, onChange]);

  async function removeFolder(folder: Folder) {
    const ok = await confirm({
      title: `Apagar a pasta “${folder.name}”?`,
      text: "Só a pasta some. O que estava nela continua em Todas.",
      action: "Apagar pasta",
      danger: true,
    });
    if (ok && (await deleteFolder(folder.id))) onChange("todas");
  }

  const option = (f: FolderFilter, text: string, n?: number, key?: string) => (
    <button key={key ?? text} type="button" aria-pressed={same(value, f)} onClick={() => onChange(f)} className={cn(chip, same(value, f) && chipOn)}>
      {text}
      {n !== undefined && <span className={cn("font-mono text-xs", same(value, f) ? "text-background/70" : "text-muted-foreground")}>{n}</span>}
    </button>
  );

  return (
    <div className="flex flex-col gap-2">
      {sheet}
      <div role="group" aria-label={label} className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 [scrollbar-width:none]">
        {option("todas", "Todas", total)}
        {folders.map((f) => option({ folder: f.id }, f.name, counts.get(f.id) ?? 0, f.id))}
        {!creating && (
          <button type="button" onClick={() => setCreating(true)} className={cn(chip, "border-dashed text-muted-foreground")}>
            <Plus className="size-4" strokeWidth={1.75} aria-hidden="true" />
            Nova pasta
          </button>
        )}
        {archived !== undefined && archived > 0 && option("arquivadas", "Arquivadas", archived)}
      </div>

      {creating && (
        <NameField
          label="Nome da pasta nova"
          action="Criar"
          onCancel={() => setCreating(false)}
          onDone={async (name) => {
            const r = await createFolder(name);
            if (typeof r === "string") return r;
            setCreating(false);
            onChange({ folder: r.id });
            return null;
          }}
        />
      )}

      {picked && !creating && (
        renaming ? (
          <NameField
            label={`Novo nome da pasta ${picked.name}`}
            initial={picked.name}
            action="Salvar"
            onCancel={() => setRenaming(false)}
            onDone={async (name) => {
              const why = await renameFolder(picked.id, name);
              if (!why) setRenaming(false);
              return why;
            }}
          />
        ) : (
          <div className="flex items-center gap-4 px-1">
            <button type="button" onClick={() => setRenaming(true)} className="min-h-11 text-sm font-semibold underline">
              Renomear pasta
            </button>
            <button type="button" onClick={() => removeFolder(picked)} className="min-h-11 text-sm font-semibold text-muted-foreground underline">
              Apagar pasta
            </button>
          </div>
        )
      )}
    </div>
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
