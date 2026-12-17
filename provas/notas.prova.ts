// Banco de provas do "Colar do bloco de notas": um bloco de notas bagunçado, do jeito que se anota no celular,
// vira ideias separadas. Mede se as ideias de várias linhas ficam inteiras, se as de uma linha não se juntam
// e se o que não é ideia (título da lista, data, "feito") fica de fora. 1 chamada, no Groq (padrão) ou no Gemini.
// Texto inventado, sem dado de ninguém.
//   PROVAS_SO=groq npx vitest run --config vitest.provas.config.ts provas/notas.prova.ts
//   PROVAS_SO=gemini npx vitest run --config vitest.provas.config.ts provas/notas.prova.ts
import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { generateJson } from "../src/lib/ai";
import { normalizeNotesSplit, noteLines, numberedLines, splitNotesLocally } from "../src/lib/notas";
import { tag } from "../src/lib/prompts/base";
import { notesTask } from "../src/lib/prompts/tarefas";

const only = process.env.PROVAS_SO ?? "groq";
for (const raw of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = raw.match(/^(GEMINI_API_KEY|GEMINI_MODEL|GEMINI_MODEL_LEVE|GROQ_API_KEY|GROQ_MODEL)=(.*)$/);
  if (!m || process.env[m[1]]) continue;
  if (only === "groq" && m[1].startsWith("GEMINI")) continue;
  if (only === "gemini" && m[1].startsWith("GROQ")) continue;
  process.env[m[1]] = m[2].trim().replace(/^"|"$/g, "");
}
const who = only === "gemini" ? "Gemini" : "Groq";

// 9 ideias: 3 de várias linhas (gato, academia, vó), 1 com título próprio (Mercado:), o resto de uma linha.
const notes = `IDEIAS PRA GRAVAR
12/11
gato derrubando tudo da mesa enqto eu gravo
e no final ele olha pra camera tipo e dai
vizinho tocando bateria 7 da manha
pov vc chega na academia e so tem aparelho ocupado
fica rodando com a garrafinha
no final senta no chão e mexe no cel
mae ligando 3x pra saber se eu comi
feito
Mercado:
eu com lista de 3 coisas e saio com 40
quando a amiga fala "é rapidinho" e são 3 horas
vó aprendendo a mandar audio
ela grava 2 min de silencio
e manda "recebeu?"
os 5 tipos de gente no grupo da familia
eu tentando ser fitness segunda feira`;

it("bloco de notas bagunçado vira ideias separadas", async () => {
  const out: string[] = [];
  const log = (...a: unknown[]) => out.push(a.map(String).join(" "));
  const lines = noteLines(notes);
  const raw = await generateJson({ ...notesTask(), prompt: tag("anotacoes", numberedLines(lines)) });
  log("resposta crua:", JSON.stringify(raw));
  const split = normalizeNotesSplit(raw, lines);
  expect(split).not.toBeNull();
  log(`\nIA: ${split!.ideas.length} ideias (esperado 9)`);
  split!.ideas.forEach((i, n) => log(`${n + 1}. [${i.title}]\n   ${i.text.replace(/\n/g, "\n   ")}`));
  log("de fora:", JSON.stringify(split!.left));
  const local = splitNotesLocally(notes);
  log(`\nSem IA (reserva): ${local.ideas.length} ideias`);
  writeFileSync(`provas/resultados/notas-${only === "gemini" ? "principal" : "reserva"}.md`, [`# Bloco de notas colado (${who})`, "", "```", ...out, "```", ""].join("\n"));
}, 120_000);
