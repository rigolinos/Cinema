// Banco de provas do juiz: a IA escreve 10 ideias e o juiz escolhe 5. Mostra as 10, as escolhidas com o motivo e o tempo.
// 2 chamadas (escrever: Flash; julgar: Lite). Caso inventado, sem dado de ninguém.
//   PROVAS_SO=gemini npx vitest run --config vitest.provas.config.ts provas/juiz.prova.ts   (resultado em juiz-gemini.md)
//   PROVAS_SO=groq npx vitest run --config vitest.provas.config.ts provas/juiz.prova.ts     (resultado em juiz-groq.md)
import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { generateJson } from "../src/lib/ai";
import { normalizeIdeas } from "../src/lib/ideas";
import { EMPTY_JEITO } from "../src/lib/jeito";
import { ideasRequest, judgeRequest } from "../src/lib/prompts/montagem";
import { judgedOrder } from "../src/lib/prompts/tarefas";
import { tidyIdeas } from "../src/lib/qualidade";

const only = process.env.PROVAS_SO ?? "gemini";
for (const raw of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = raw.match(/^(GEMINI_API_KEY|GEMINI_MODEL|GROQ_API_KEY|GROQ_MODEL)=(.*)$/);
  if (!m || process.env[m[1]]) continue;
  if (only === "groq" && m[1].startsWith("GEMINI")) continue;
  if (only === "gemini" && m[1].startsWith("GROQ")) continue;
  process.env[m[1]] = m[2].trim().replace(/^"|"$/g, "");
}

const video = { objective: "divertir" as const, platforms: ["reels" as const], durationS: 30, resources: ["sozinho" as const, "em_casa" as const], brief: "" };
const person = { niche: "vida de quem mora sozinha", memory: [], jeito: { ...EMPTY_JEITO, humor: ["dia_a_dia" as const, "ironia" as const], tone: "leve" as const } };

it("o juiz escolhe 5 entre 10", async () => {
  let t = Date.now();
  let who = "";
  const raw = await generateJson({ ...ideasRequest({ video, person, seen: [], trends: [], count: 10, seed: "juiz" }), log: (m) => void (who = `${m.model}`) });
  const ideas = tidyIdeas(normalizeIdeas(raw, 10));
  const writeS = (Date.now() - t) / 1000;
  t = Date.now();
  let judgeWho = "";
  const verdict = await generateJson({ ...judgeRequest({ video, person, ideas }), log: (m) => void (judgeWho = `${m.model}`) }).catch((e) => ({ erro: String(e) }));
  const judgeS = (Date.now() - t) / 1000;
  const order = judgedOrder(verdict, ideas.length);
  expect(ideas.length).toBeGreaterThan(5);
  const why = new Map(((verdict as { escolhidas?: { n: number; motivo: string }[] }).escolhidas ?? []).map((e) => [Math.round(e.n) - 1, e.motivo]));
  const out = [
    `# Juiz das ideias (${only})`,
    "",
    `Escrever: ${who}, ${writeS.toFixed(1)} s, ${ideas.length} ideias. Julgar: ${judgeWho || "falhou"}, ${judgeS.toFixed(1)} s.`,
    "",
    "## As escolhidas, na ordem do juiz",
    "",
    ...order.map((i, k) => `${k + 1}. **${ideas[i].title}** (era a ${i + 1}ª)\n   ${ideas[i].situation}\n   Termina: ${ideas[i].payoff}\n   Juiz: ${why.get(i) ?? "(completada)"}`),
    "",
    "## As que ficaram de fora",
    "",
    ...ideas.map((idea, i) => (order.includes(i) ? "" : `- ${i + 1}. **${idea.title}**: ${idea.situation} Termina: ${idea.payoff}`)).filter(Boolean),
    "",
  ];
  // Um arquivo por IA, para uma rodada não apagar a outra.
  writeFileSync(`provas/resultados/juiz-${only}.md`, out.join("\n"));
}, 180_000);
