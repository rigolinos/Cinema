import { describe, expect, it } from "vitest";
import { EMPTY_JEITO } from "@/lib/jeito";
import { ideasRequest, judgeRequest } from "@/lib/prompts/montagem";
import { judgeTask, judgedOrder } from "@/lib/prompts/tarefas";

const video = { objective: "divertir" as const, platforms: ["reels" as const], durationS: 30, resources: ["sozinho" as const], brief: "" };
const person = { niche: "vida de solteira", memory: [], jeito: { ...EMPTY_JEITO, humor: ["ironia" as const] } };

describe("juiz das ideias", () => {
  it("a IA escreve 10 quando há juiz, e 5 sem ele", () => {
    expect(ideasRequest({ video, person, seen: [], trends: [], count: 10 }).system).toContain("TAREFA: sugerir 10 ideias");
    expect(ideasRequest({ video, person, seen: [], trends: [] }).system).toContain("TAREFA: sugerir 5 ideias");
  });

  it("o juiz roda no modelo de cota maior e só escolhe", () => {
    const t = judgeTask({ objective: "vender" });
    expect(t.tier).toBe("rotina");
    expect(t.system).toContain("Não reescreva nenhuma");
    expect(t.system).toContain("CRITÉRIOS POR OBJETIVO");
    expect(t.system).toContain("não escolha duas com a mesma situação ou a mesma graça");
  });

  it("recebe as ideias numeradas, o pedido de agora e o jeito da pessoa", () => {
    const { prompt } = judgeRequest({
      video,
      person,
      ask: "mais absurdo",
      ideas: [
        { title: "Pote de conserva", hook: "Três métodos, zero potes abertos", situation: "Ela tenta abrir o pote.", payoff: "Come arroz puro." },
        { title: "Grupo da família", hook: "A tia mandou áudio de 4 minutos", situation: "Ela responde.", payoff: "" },
      ],
    });
    expect(prompt).toContain("1. Pote de conserva\n   Começo: Três métodos, zero potes abertos");
    expect(prompt).toContain("2. Grupo da família");
    expect(prompt).toContain("mais absurdo");
    expect(prompt).toContain("Humor que combina com ela: ironia e sarcasmo.");
  });

  it("a escolha vira posições válidas, sem repetir, e completa quando falta", () => {
    const raw = { escolhidas: [{ n: 7 }, { n: 7 }, { n: 0 }, { n: 12 }, { n: "3" }, { n: 9 }] };
    expect(judgedOrder(raw, 10)).toEqual([6, 2, 8, 0, 1]);
    expect(judgedOrder({ escolhidas: [{ n: 2 }, { n: 4 }, { n: 6 }, { n: 8 }, { n: 10 }, { n: 1 }] }, 10)).toEqual([1, 3, 5, 7, 9]);
  });

  it("sem resposta do juiz, ficam as primeiras na ordem de quem escreveu", () => {
    expect(judgedOrder(null, 10)).toEqual([0, 1, 2, 3, 4]);
    expect(judgedOrder({ escolhidas: "nada" }, 3)).toEqual([0, 1, 2]);
  });
});
