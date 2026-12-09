// Banco de provas das cenas no roteiro colado sem "CENA 1, CENA 2": uma discussão num lugar só, um
// flashback no meio e a volta. Cena é lugar e momento: a discussão fica numa cena, o flashback é outra,
// a volta é a terceira. Texto inventado no mesmo jeito do bloco de notas, sem dado de ninguém.
// 2 chamadas (leitura e montagem).
//   PROVAS_SO=groq npx vitest run --silent=false --config vitest.provas.config.ts provas/cenas.prova.ts
//   PROVAS_SO=gemini npx vitest run --silent=false --config vitest.provas.config.ts provas/cenas.prova.ts
import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { generateJson } from "../src/lib/ai";
import { assembleFromReading, faithful, normalizeReading, readingLines, readingSegments, scenesFromText, screenFromText } from "../src/lib/leitura";
import { assembleTask, readingTask } from "../src/lib/prompts/tarefas";
import { context, tag } from "../src/lib/prompts/base";
import { sceneGroups, sceneHeading } from "../src/lib/roteiro";

const only = process.env.PROVAS_SO ?? "groq";
for (const raw of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = raw.match(/^(GEMINI_API_KEY|GEMINI_MODEL|GEMINI_MODEL_LEVE|GROQ_API_KEY|GROQ_MODEL)=(.*)$/);
  if (!m || process.env[m[1]]) continue;
  if (only === "groq" && m[1].startsWith("GEMINI")) continue;
  if (only === "gemini" && m[1].startsWith("GROQ")) continue;
  process.env[m[1]] = m[2].trim().replace(/^"|"$/g, "");
}

const pasted = `Quando vc percebe que perdeu a discussao
(Lia é a que grita mais)

LIA: eu nunca disse isso

TECO: disse sim

LIA: para de inventar, eu nao falei

TECO: eu tava do lado, para de mentir

LIA: EU NAO TO MENTINDO

TECO: vc falou que so foi no churrasco por causa da picanha (bem calmo)

FLASHBACK — “eu so fui no churrasco por causa da picanha”

Lia fica vermelha, sem graça, se ajeita no sofa (exagerado)

Enfim, nao gosto de brigar ne kkk. Nao vamo discutir por isso (sem graça)`;

it("roteiro colado sem cenas marcadas: discussão, flashback e volta", async () => {
  const out: string[] = [];
  const log = (...a: unknown[]) => out.push(a.map(String).join(" "));
  const who: string[] = [];
  const read = normalizeReading(await generateJson({ ...readingTask(), prompt: tag("roteiro_colado", pasted), log: (m) => void who.push(m.model) }));
  expect(read).not.toBeNull();
  // Como no app: o texto dela confere a leitura.
  const reading = scenesFromText(screenFromText(read!, pasted), pasted);
  log("cenas que a IA deu:", read!.items.map((i) => i.scene).join(" "));
  log("fiel ao texto:", faithful(reading, pasted));
  log("cena de cada item:", reading.items.map((i) => `${i.scene}:${i.kind}`).join(" "));
  log("cabeçalhos:", JSON.stringify(reading.headings));
  const raw = await generateJson({ ...assembleTask(), prompt: context([tag("itens", readingSegments(reading)), tag("leitura", readingLines(reading))]), log: (m) => void who.push(m.model) });
  const blocks = assembleFromReading(reading, raw);
  expect(blocks).not.toBeNull();
  const groups = sceneGroups(blocks!);
  blocks!.forEach((b, i) => {
    const head = groups[i].show ? sceneHeading(groups[i].number, b.heading) : "   (continua)";
    log(`${head}\n   ação: ${b.action}\n   fala: ${b.speech.replace(/\n/g, " / ")}\n   tela: ${b.on_screen}`);
  });
  const scenes = groups.filter((g) => g.show).length;
  log("cenas na tela:", scenes, "(o certo: 3 — discussão, flashback, volta)");
  log("modelos:", who.join(", "));
  writeFileSync(`provas/resultados/cenas-${only}.md`, [`# Roteiro colado sem cenas marcadas (${only})`, "", "```", ...out, "```", ""].join("\n"));
}, 180_000);
