import { describe, expect, it } from "vitest";
import { FORMATS } from "@/lib/formats";
import { durationLabel, ownIdeaParts, mainPlatform, nicheInSentence, mixesOrientation, nextQuestion, normalizeIdeas, platformsLabel, questionsFor, samePlaces, videoPlatforms, withPlaces, withWho, type Answers } from "@/lib/ideas";
import { parseJson } from "@/lib/ai";

const full: Answers = { niche: "treino em casa", objective: "crescer", platforms: ["reels"], durationS: 30, resources: ["sozinho"] };

describe("nextQuestion", () => {
  it("pergunta na ordem e libera as ideias quando tudo foi respondido", () => {
    expect(nextQuestion({ ...full, niche: "  " })).toBe("niche");
    expect(nextQuestion({ ...full, objective: null })).toBe("objective");
    expect(nextQuestion({ ...full, platforms: [] })).toBe("platform");
    expect(nextQuestion({ ...full, durationS: null })).toBe("duration");
    expect(nextQuestion({ ...full, resources: [] })).toBe("resources");
    expect(nextQuestion(full)).toBeNull();
  });

  it("roteiro pronto: só pergunta onde o vídeo sai", () => {
    const empty: Answers = { niche: null, objective: null, platforms: [], durationS: null, resources: [] };
    expect(nextQuestion(empty, "roteiro")).toBe("platform");
    expect(nextQuestion({ ...empty, platforms: ["reels"] }, "roteiro")).toBeNull();
    expect(questionsFor("roteiro")).toEqual(["platform"]);
    expect(questionsFor("zero")).toContain("resources");
  });
});

describe("quem grava e onde", () => {
  it("cada grupo é escolha única e não mexe no outro", () => {
    expect(withWho(["sozinho", "em_casa"], "com_alguem")).toEqual(["com_alguem", "em_casa"]);
    expect(withPlaces(["com_alguem", "em_casa"], ["na_rua"])).toEqual(["com_alguem", "na_rua"]);
    expect(withPlaces(["sozinho"], ["em_casa", "na_rua"])).toEqual(["sozinho", "em_casa", "na_rua"]);
  });

  it("reconhece a opção de lugar marcada, inclusive Nos dois", () => {
    expect(samePlaces(["sozinho", "na_rua", "em_casa"], ["em_casa", "na_rua"])).toBe(true);
    expect(samePlaces(["sozinho", "em_casa"], ["em_casa", "na_rua"])).toBe(false);
    expect(samePlaces(["sozinho"], ["em_casa"])).toBe(false);
  });
});

describe("várias plataformas", () => {
  it("a principal é a primeira em pé; YouTube sozinho grava deitado", () => {
    expect(mainPlatform(["youtube", "tiktok", "reels"])).toBe("tiktok");
    expect(mainPlatform(["youtube"])).toBe("youtube");
    expect(mainPlatform([])).toBeNull();
    expect(mixesOrientation(["youtube", "reels"])).toBe(true);
    expect(mixesOrientation(["tiktok", "reels"])).toBe(false);
  });

  it("nomes juntos e vídeos antigos com uma plataforma só", () => {
    expect(platformsLabel(["reels"])).toBe("Reels");
    expect(platformsLabel(["reels", "tiktok", "youtube"])).toBe("Reels, TikTok e YouTube");
    expect(videoPlatforms({ platform: "reels", platforms: [] })).toEqual(["reels"]);
    expect(videoPlatforms({ platform: "reels", platforms: ["tiktok", "reels"] })).toEqual(["tiktok", "reels"]);
    expect(videoPlatforms({ platform: null })).toEqual([]);
  });
});

describe("normalizeIdeas", () => {
  it("guarda só ideias completas, com formato conhecido, no máximo 5", () => {
    const ideas = normalizeIdeas({
      ideas: [
        { title: " 3 erros  no treino ", format_slug: "tres-erros", hook: "“Você erra isso.”", why: "Lista curta." },
        { title: "Sem gancho", format_slug: "pov" },
        { title: "Formato inventado", format_slug: "danca-viral", hook: "Olha isso" },
        ...Array.from({ length: 6 }, (_, i) => ({ title: `Extra ${i}`, hook: "Gancho" })),
      ],
    });
    expect(ideas).toHaveLength(5);
    expect(ideas[0]).toEqual({ title: "3 erros no treino", format_slug: "tres-erros", hook: "Você erra isso.", situation: "", payoff: "", why: "Lista curta." });
    expect(ideas[1].format_slug).toBeNull();
    expect(normalizeIdeas(null)).toEqual([]);
    expect(normalizeIdeas({ ideas: "nada" })).toEqual([]);
  });
});

describe("parseJson", () => {
  it("aceita JSON cercado por markdown e recusa texto solto", () => {
    expect(parseJson('```json\n{"ideas":[]}\n```')).toEqual({ ideas: [] });
    expect(() => parseJson("Claro! Aqui estão as ideias")).toThrow(/fora do formato/);
  });
});

describe("biblioteca de formatos", () => {
  it("cada formato tem slug único, estrutura e gancho de exemplo", () => {
    expect(new Set(FORMATS.map((f) => f.slug)).size).toBe(FORMATS.length);
    for (const f of FORMATS) {
      expect(f.structure.length).toBeGreaterThanOrEqual(3);
      expect(f.hookExample).toBeTruthy();
      expect(f.idealSeconds[0]).toBeLessThan(f.idealSeconds[1]);
    }
  });
});

describe("durationLabel", () => {
  it("mostra segundos e minutos", () => {
    expect(durationLabel(15)).toBe("15 s");
    expect(durationLabel(60)).toBe("1 min");
    expect(durationLabel(90)).toBe("1 min 30 s");
  });
});

describe("nicho no meio da frase", () => {
  it("baixa a inicial só das sugestões do app; o que a pessoa digitou fica igual", () => {
    expect(nicheInSentence("Humor")).toBe("humor");
    expect(nicheInSentence("Treino em casa")).toBe("treino em casa");
    expect(nicheInSentence("Minecraft")).toBe("Minecraft");
    expect(nicheInSentence("receitas baratas")).toBe("receitas baratas");
  });
});

describe("a ideia da própria pessoa", () => {
  it("título são as primeiras palavras, o começo é a primeira frase, e o texto inteiro fica", () => {
    const p = ownIdeaParts("  minha mãe ligando três vezes para saber se eu comi. Na última ela já está na porta  ");
    expect(p.title).toBe("minha mãe ligando três vezes");
    expect(ownIdeaParts("gato, cachorro e eu no sofá").title).toBe("gato");
    expect(ownIdeaParts("treino de perna sem academia em casa").title).toBe("treino de perna sem academia");
    expect(p.hook).toBe("minha mãe ligando três vezes para saber se eu comi.");
    expect(p.brief).toBe("minha mãe ligando três vezes para saber se eu comi. Na última ela já está na porta");
  });
});

describe("título da ideia sem palavra solta no fim", () => {
  it("tira conjunção e pronome do fim", () => {
    expect(ownIdeaParts("Gato derrubando tudo da mesa enquanto eu gravo").title).toBe("Gato derrubando tudo da mesa");
  });
});
