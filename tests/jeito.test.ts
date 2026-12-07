import { describe, expect, it } from "vitest";
import { EMPTY_JEITO, jeitoFromRow, jeitoLines, jeitoSummary, jeitoToRow, likesHumor } from "@/lib/jeito";
import { ideasRequest } from "@/lib/prompts/montagem";
import { personTag } from "@/lib/prompts/tarefas";

const video = { objective: "vender" as const, platforms: ["reels" as const], durationS: 30, resources: ["sozinho" as const], brief: "" };

describe("jeito da pessoa", () => {
  it("lê do banco só o que é válido", () => {
    const j = jeitoFromRow({ humor_styles: ["ironia", "palhaçada"], tone: "gritado", audience: "  Mães que trabalham fora ", politics_ok: null, religion_ok: true, avoid_topics: "" });
    expect(j).toEqual({ humor: ["ironia"], tone: null, audience: "Mães que trabalham fora", politics: false, religion: true, avoid: "" });
    expect(jeitoFromRow(null)).toEqual(EMPTY_JEITO);
  });

  it("volta para o banco com campo vazio como nulo", () => {
    expect(jeitoToRow({ ...EMPTY_JEITO, audience: "  ", avoid: "Dieta" })).toEqual({
      humor_styles: [],
      tone: null,
      audience: null,
      politics_ok: false,
      religion_ok: false,
      avoid_topics: "Dieta",
    });
  });

  it("o resumo da seção fechada diz o que está escolhido", () => {
    expect(jeitoSummary(EMPTY_JEITO)).toBeNull();
    expect(jeitoSummary({ ...EMPTY_JEITO, humor: ["ironia", "absurdo", "mico"], tone: "leve", politics: true })).toBe("Ironia, Absurdo e mais 1 · Leve · pode política");
    expect(jeitoSummary({ ...EMPTY_JEITO, avoid: "dieta" })).toBe("evita dieta");
  });

  it("sem nada escolhido, nada vai para a IA", () => {
    expect(jeitoLines(EMPTY_JEITO)).toEqual([]);
    expect(personTag({ niche: "doces", jeito: EMPTY_JEITO })).not.toContain("Preferências");
  });

  it("vai para a IA com o nome do tipo de humor, o tom, o público e os assuntos", () => {
    const tag = personTag({
      niche: "doces",
      jeito: { humor: ["dia_a_dia", "ironia"], tone: "leve", audience: "Mães que trabalham fora", politics: true, religion: false, avoid: "Dieta, corpo" },
    });
    expect(tag).toContain("uma escolha feita agora, no pedido ou no briefing, vale mais que estas");
    expect(tag).toContain("Humor que combina com ela: observacional e de identificação; ironia e sarcasmo.");
    expect(tag).toContain("Tom de sempre: leve.");
    expect(tag).toContain("Fala para: Mães que trabalham fora");
    expect(tag).toContain("Política pode entrar quando servir à ideia.");
    expect(tag).not.toContain("Religião");
    expect(tag).toContain("Assuntos que ela não quer nos vídeos: Dieta, corpo");
  });

  it("quem escolheu algum humor recebe o bloco de humor, mesmo vendendo", () => {
    const person = { niche: "bolo de pote", product: "Bolo de pote", memory: [] };
    expect(likesHumor({ ...EMPTY_JEITO, humor: ["absurdo"] })).toBe(true);
    expect(ideasRequest({ video, person, seen: [], trends: [] }).system).not.toContain("TIPOS DE HUMOR");
    const comHumor = ideasRequest({ video, person: { ...person, jeito: { ...EMPTY_JEITO, humor: ["absurdo"] } }, seen: [], trends: [] });
    expect(comHumor.system).toContain("TIPOS DE HUMOR");
    expect(comHumor.prompt).toContain("Humor que combina com ela: absurdo.");
  });
});
