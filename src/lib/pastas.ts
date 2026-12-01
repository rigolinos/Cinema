// Pastas e busca: as regras que não dependem do banco.

export interface Folder {
  id: string;
  name: string;
  created_at: string;
}

export interface FolderItem {
  id: string;
  folder_id: string;
  saved_idea_id: string | null;
  video_id: string | null;
}

export type FolderKind = "ideia" | "video";

// O filtro escolhido na barra: tudo, uma pasta ou o arquivo.
export type FolderFilter = "todas" | "arquivadas" | { folder: string };

export const FOLDER_NAME_MAX = 40;

// O nome como a pessoa escreveu, sem espaços sobrando.
export function cleanFolderName(name: string): string {
  return name.trim().replace(/\s+/g, " ").slice(0, FOLDER_NAME_MAX);
}

export function itemKey(kind: FolderKind, item: FolderItem): string | null {
  return kind === "ideia" ? item.saved_idea_id : item.video_id;
}

// As pastas em que cada ideia ou vídeo está.
export function foldersOf(kind: FolderKind, id: string, items: FolderItem[]): string[] {
  return items.filter((i) => itemKey(kind, i) === id).map((i) => i.folder_id);
}

// Quantos itens de cada pasta estão entre os que a pessoa vê agora (o arquivo não conta).
export function folderCounts(kind: FolderKind, items: FolderItem[], visibleIds: Set<string>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const i of items) {
    const key = itemKey(kind, i);
    if (key && visibleIds.has(key)) counts.set(i.folder_id, (counts.get(i.folder_id) ?? 0) + 1);
  }
  return counts;
}

// O que pôr e o que tirar para a ideia ou o vídeo ficar exatamente nas pastas escolhidas.
export function folderDiff(current: string[], wanted: string[]): { add: string[]; remove: string[] } {
  return { add: wanted.filter((f) => !current.includes(f)), remove: current.filter((f) => !wanted.includes(f)) };
}

// Busca sem ligar para acento nem maiúscula: "mae" acha "Mãe". Todas as palavras precisam aparecer.
export function normalizeSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

export function matchesSearch(query: string, ...fields: (string | null | undefined)[]): boolean {
  const words = normalizeSearch(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return true;
  const haystack = normalizeSearch(fields.filter(Boolean).join(" "));
  return words.every((w) => haystack.includes(w));
}

// Pastas em ordem alfabética, do jeito que a pessoa lê.
export function sortFolders(folders: Folder[]): Folder[] {
  return [...folders].sort((a, b) => a.name.localeCompare(b.name, "pt-BR", { sensitivity: "base" }));
}
