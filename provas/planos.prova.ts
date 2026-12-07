// Banco de provas da decupagem: o exemplo do especialista (Ana e Bruno na cozinha). Quatro momentos no roteiro
// devem virar poucos planos, um por configuração de câmera, cada um listando o que captar na ordem.
// 1 chamada. Texto inventado, sem dado de ninguém.
//   PROVAS_SO=groq npx vitest run --config vitest.provas.config.ts provas/planos.prova.ts    (reserva)
//   PROVAS_SO=gemini npx vitest run --config vitest.provas.config.ts provas/planos.prova.ts  (principal)
import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { generateJson } from "../src/lib/ai";
import { normalizeShots } from "../src/lib/planos";
import { context, line, tag } from "../src/lib/prompts/base";
import { castTag, shotsTask, termsTag, videoTag } from "../src/lib/prompts/tarefas";
import { scriptForPrompt, type ScriptBlock } from "../src/lib/roteiro";

const only = process.env.PROVAS_SO ?? "groq";
const file = `provas/resultados/planos-${only === "gemini" ? "principal" : "reserva"}.md`;
for (const raw of readFileSync(".env.local", "utf8").split(/\r?\n/)) {
  const m = raw.match(/^(GEMINI_API_KEY|GEMINI_MODEL|GROQ_API_KEY|GROQ_MODEL)=(.*)$/);
  if (!m || process.env[m[1]]) continue;
  if (only === "groq" && m[1].startsWith("GEMINI")) continue;
  if (only === "gemini" && m[1].startsWith("GROQ")) continue;
  process.env[m[1]] = m[2].trim().replace(/^"|"$/g, "");
}

const block = (position: number, kind: ScriptBlock["kind"], speech: string, action: string, on_screen = ""): ScriptBlock & { id: string } =>
  ({ id: `b${position}`, position, kind, label: "", heading: "INT. COZINHA – DIA", speech, on_screen, action, person_id: null, same_scene: position > 1 }) as unknown as ScriptBlock & { id: string };

const script = [
  block(1, "gancho", "Ana: Tu pegou meu celular?", "Ana entra na cozinha procurando alguma coisa; Bruno está mexendo a panela."),
  block(2, "conteudo", "Bruno: Nem vi teu celular hoje.\nAna: Então por que ele tá no teu bolso?", "Ana escuta desconfiada e aponta para o bolso dele."),
  block(3, "virada", "", "Bruno olha para o bolso e fica em silêncio. O celular toca dentro do bolso dele."),
];
const people = [
  { name: "Ana", role: "eu", roles: ["ator"] },
  { name: "Bruno", role: "ator", roles: ["ator"] },
];

it("diálogo vira um plano por configuração de câmera", async () => {
  const out: string[] = [];
  const raw = await generateJson({
    ...shotsTask({ objective: "divertir" }),
    prompt: context([
      tag("roteiro", scriptForPrompt(script)),
      tag("limite", "No máximo 6 planos no total."),
      castTag("Ana", people),
      videoTag({ objective: "divertir", platforms: ["reels"], durationS: 30, resources: ["com_alguem", "em_casa"] }),
      tag("orientacao", line("Orientação padrão", "vertical")),
      termsTag(),
    ]),
  });
  const shots = normalizeShots(raw, script.map((b) => b.id), { orientation: "vertical", max: 6, solo: false, people: people.map((p, i) => ({ id: `p${i}`, ...p })) });
  expect(shots.length).toBeGreaterThan(0);
  out.push(`${shots.length} planos (o especialista faria 2 ou 3: Ana, Bruno e talvez o detalhe do celular)`, "");
  shots.forEach((s, i) => out.push(`${i + 1}. [${s.framing} · ${s.angle} · bloco ${script.findIndex((b) => b.id === s.block_id) + 1}] ${s.description}`));
  writeFileSync(file, [`# Decupagem do diálogo Ana e Bruno (${only === "gemini" ? "Gemini" : "Groq"})`, "", "```", ...out, "```", "", "Resposta crua:", "", "```json", JSON.stringify(raw, null, 2), "```", ""].join("\n"));
}, 120_000);
