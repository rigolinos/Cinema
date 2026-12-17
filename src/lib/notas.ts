// Colar do bloco de notas: o texto inteiro vira várias ideias guardadas.
// A IA só diz onde cada ideia começa e termina (pelos números das linhas) e dá um título;
// o texto de cada ideia é sempre o que a pessoa escreveu, linha por linha.
import { LOOSE_END, ownIdeaParts } from "./ideas";
import { fold } from "./texto";

export const NOTES_MAX_CHARS = 20000;
export const NOTES_MAX_LINES = 400;
export const NOTES_MAX_IDEAS = 150;

export interface NoteIdea {
  title: string;
  text: string;
}

export interface NotesSplit {
  ideas: NoteIdea[];
  left: string[]; // linhas que não viraram ideia (títulos de lista, datas), para a pessoa ver que nada sumiu
}

// Marcador de lista no começo da linha: "- ", "• ", "* ", "1. ", "2) ", "☐ ". É formatação, não palavra dela.
const BULLET = /^\s*(?:[-–—•*·▪●○◦☐☑✅✔→>]+|\d{1,3}[.)-])\s+/;

export function stripBullet(line: string): string {
  return line.replace(BULLET, "").trim();
}

const isBullet = (line: string) => BULLET.test(line);
const isTitleLine = (line: string) => /:\s*$/.test(line) && stripBullet(line).split(/\s+/).length <= 7;

// As linhas com texto, na ordem. Linha em branco não entra (mas separa ideias na divisão sem IA).
export function noteLines(text: string): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .slice(0, NOTES_MAX_CHARS)
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .slice(0, NOTES_MAX_LINES);
}

// As linhas numeradas para a IA: "1| texto".
export function numberedLines(lines: string[]): string {
  return lines.map((l, i) => `${i + 1}| ${l}`).join("\n");
}

const clampTitle = (t: string) => {
  const clean = t.trim().replace(/\s+/g, " ");
  if (clean.length <= 60) return clean;
  const cut = clean.slice(0, 60);
  return cut.slice(0, cut.lastIndexOf(" ") > 20 ? cut.lastIndexOf(" ") : 60).trim();
};

const bare = (w: string) => fold(w).replace(/[^\p{L}\p{N}]/gu, "");
const loose = (w: string) => LOOSE_END.test(bare(w));

// A IA às vezes corta as primeiras palavras da nota no meio da frase ("mae ligando 3x pra saber se").
// Título que termina em palavra solta: se é o começo da primeira linha e ela é curta, a linha entra inteira;
// senão, sai a palavra solta do fim. Título que já faz sentido fica como veio.
function mendTitle(title: string, firstLine: string): string {
  const t = clampTitle(title);
  const parts = t.split(" ");
  if (!loose(parts[parts.length - 1] ?? "")) return t;
  const tw = parts.map(bare).filter(Boolean);
  const lw = firstLine.split(/\s+/).map(bare).filter(Boolean);
  if (tw.length < lw.length && tw.every((w, i) => w === lw[i]) && firstLine.trim().length <= 60) return clampTitle(firstLine);
  while (parts.length > 2 && loose(parts[parts.length - 1])) parts.pop();
  return parts.join(" ");
}

// Uma ideia a partir das linhas dela. Linha curta no começo terminada em dois-pontos ("Mãe na porta:"), seguida de
// mais texto, é o título que ela deu. Sem isso, nenhuma linha é tirada do texto: nota sem pontuação é o normal.
export function ideaFromLines(lines: string[], title = ""): NoteIdea | null {
  const body = lines.map(stripBullet).filter(Boolean);
  if (body.length === 0) return null;
  const first = body[0];
  const ownTitle = body.length > 1 && isTitleLine(first) ? first.replace(/:\s*$/, "").trim() : "";
  const text = (ownTitle ? body.slice(1) : body).join("\n");
  if (text.replace(/\s/g, "").length < 4) return null;
  const t = (ownTitle ? clampTitle(ownTitle) : mendTitle(title, text.split("\n")[0])) || ownIdeaParts(text).title;
  return { title: t, text: text.slice(0, 1500) };
}

// Sem IA (ou quando ela falha): blocos separados por linha em branco; um bloco só, com marcadores de lista,
// vira uma ideia por marcador; um bloco só sem marcadores, uma ideia por linha.
export function splitNotesLocally(text: string): NotesSplit {
  const blocks = text
    .replace(/\r\n?/g, "\n")
    .slice(0, NOTES_MAX_CHARS)
    .split(/\n\s*\n/)
    .map((b) => b.split("\n").map((l) => l.trim()).filter(Boolean))
    .filter((b) => b.length > 0);
  let groups: string[][] = blocks;
  if (blocks.length === 1) {
    const lines = blocks[0];
    if (lines.filter(isBullet).length >= 2) {
      groups = [];
      for (const l of lines) {
        if (isBullet(l) || groups.length === 0) groups.push([l]);
        else groups[groups.length - 1].push(l);
      }
    } else {
      groups = lines.map((l) => [l]);
    }
  }
  const ideas: NoteIdea[] = [];
  const left: string[] = [];
  for (const g of groups) {
    const idea = ideaFromLines(g);
    if (idea) ideas.push(idea);
    else left.push(...g);
  }
  return { ideas: ideas.slice(0, NOTES_MAX_IDEAS), left };
}

// Confere a resposta da IA: cada ideia é um trecho de linhas seguidas, sem repetir linha, na ordem.
export function normalizeNotesSplit(raw: unknown, lines: string[]): NotesSplit | null {
  const list = (raw as { ideas?: unknown })?.ideas;
  if (!Array.isArray(list)) return null;
  const ranges = list
    .map((x) => {
      const r = x as { first?: unknown; last?: unknown; title?: unknown };
      const first = Number(r.first);
      const last = Number(r.last ?? r.first);
      return { first, last, title: typeof r.title === "string" ? r.title : "" };
    })
    .filter((r) => Number.isInteger(r.first) && Number.isInteger(r.last) && r.first >= 1 && r.last >= r.first && r.last <= lines.length)
    .sort((a, b) => a.first - b.first);
  const used = new Set<number>();
  const ideas: NoteIdea[] = [];
  for (const r of ranges) {
    let first = r.first;
    while (first <= r.last && used.has(first)) first++;
    if (first > r.last) continue;
    let last = first;
    while (last < r.last && !used.has(last + 1)) last++;
    // A IA às vezes deixa de fora a linha de título que a pessoa escreveu logo acima ("Mercado:"). Ela volta para a ideia.
    if (first > 1 && !used.has(first - 1) && isTitleLine(lines[first - 2])) first--;
    for (let n = first; n <= last; n++) used.add(n);
    const idea = ideaFromLines(lines.slice(first - 1, last), r.title);
    if (idea) ideas.push(idea);
  }
  if (ideas.length === 0) return null;
  const left = lines.filter((_, i) => !used.has(i + 1));
  return { ideas: ideas.slice(0, NOTES_MAX_IDEAS), left };
}
