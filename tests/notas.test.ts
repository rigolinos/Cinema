import { describe, expect, it } from "vitest";
import { ideaFromLines, normalizeNotesSplit, noteLines, numberedLines, splitNotesLocally, stripBullet } from "@/lib/notas";

describe("linhas do bloco de notas", () => {
  it("tira linhas em branco e numera", () => {
    const lines = noteLines("IDEIAS\r\n\r\n- gato na mesa\n  mae na porta  \n");
    expect(lines).toEqual(["IDEIAS", "- gato na mesa", "mae na porta"]);
    expect(numberedLines(lines)).toBe("1| IDEIAS\n2| - gato na mesa\n3| mae na porta");
  });
  it("tira só o marcador de lista, não as palavras", () => {
    expect(stripBullet("- gato na mesa")).toBe("gato na mesa");
    expect(stripBullet("2) mãe na porta")).toBe("mãe na porta");
    expect(stripBullet("• Café")).toBe("Café");
    expect(stripBullet("-5 graus lá fora")).toBe("-5 graus lá fora");
    expect(stripBullet("2026 foi o ano")).toBe("2026 foi o ano");
  });
});

describe("uma ideia a partir das linhas", () => {
  it("linha curta no começo vira o título dela", () => {
    expect(ideaFromLines(["Mãe na porta:", "minha mãe liga 3x", "na última já tá na porta"])).toEqual({ title: "Mãe na porta", text: "minha mãe liga 3x\nna última já tá na porta" });
  });
  it("sem título, usa o da IA ou o começo do texto", () => {
    expect(ideaFromLines(["gato derrubando tudo da mesa enquanto eu gravo"], "Gato na mesa")?.title).toBe("Gato na mesa");
    expect(ideaFromLines(["gato derrubando tudo da mesa enquanto eu gravo"])?.title).toBe("gato derrubando tudo da mesa");
  });
  it("título da IA cortado no meio da frase: a linha curta entra inteira", () => {
    expect(ideaFromLines(["mae ligando 3x pra saber se eu comi"], "mae ligando 3x pra saber se")?.title).toBe("mae ligando 3x pra saber se eu comi");
    expect(ideaFromLines(['quando a amiga fala "é rapidinho" e são 3 horas'], "quando a amiga fala e")?.title).toBe('quando a amiga fala "é rapidinho" e são 3 horas');
  });
  it("título da IA cortado numa linha longa: tira a palavra solta do fim", () => {
    const long = "pov vc chega na academia e so tem aparelho ocupado e fica rodando com a garrafinha";
    expect(ideaFromLines([long], "pov vc chega na academia e")?.title).toBe("pov vc chega na academia");
  });
  it("título da IA que já faz sentido fica como veio", () => {
    expect(ideaFromLines(["vó aprendendo a mandar audio", "ela grava 2 min de silencio"], "vó aprendendo a mandar audio")?.title).toBe("vó aprendendo a mandar audio");
    expect(ideaFromLines(["mae ligando 3x pra saber se eu comi"], "Mãe preocupada com a comida")?.title).toBe("Mãe preocupada com a comida");
  });
  it("linha vazia de sentido não vira ideia", () => {
    expect(ideaFromLines(["ok"])).toBeNull();
  });
});

describe("divisão sem IA", () => {
  it("blocos separados por linha em branco", () => {
    const r = splitNotesLocally("gato na mesa derrubando tudo\ne eu gravando\n\nmãe ligando três vezes");
    expect(r.ideas.map((i) => i.text)).toEqual(["gato na mesa derrubando tudo\ne eu gravando", "mãe ligando três vezes"]);
  });
  it("um bloco com marcadores: uma ideia por marcador, com as linhas seguintes", () => {
    const r = splitNotesLocally("- gato na mesa derrubando\n  e eu gravando tudo\n- mãe ligando três vezes");
    expect(r.ideas.map((i) => i.text)).toEqual(["gato na mesa derrubando\ne eu gravando tudo", "mãe ligando três vezes"]);
  });
  it("um bloco sem marcadores: uma ideia por linha", () => {
    expect(splitNotesLocally("gato na mesa derrubando\nmãe ligando três vezes").ideas).toHaveLength(2);
  });
});

describe("resposta da IA", () => {
  const lines = ["IDEIAS PRA GRAVAR", "gato derrubando tudo da mesa", "e no final ele me olha", "mãe ligando três vezes", "feito"];
  it("usa só os números das linhas: o texto é o dela", () => {
    const r = normalizeNotesSplit({ ideas: [{ first: 2, last: 3, title: "Gato na mesa" }, { first: 4, last: 4, title: "Mãe liga" }] }, lines);
    expect(r?.ideas).toEqual([
      { title: "Gato na mesa", text: "gato derrubando tudo da mesa\ne no final ele me olha" },
      { title: "Mãe liga", text: "mãe ligando três vezes" },
    ]);
    expect(r?.left).toEqual(["IDEIAS PRA GRAVAR", "feito"]);
  });
  it("não repete linha nem aceita número fora do texto", () => {
    const r = normalizeNotesSplit({ ideas: [{ first: 2, last: 4, title: "A" }, { first: 3, last: 4, title: "B" }, { first: 9, last: 12, title: "C" }] }, lines);
    expect(r?.ideas).toHaveLength(1);
    expect(r?.ideas[0].text.split("\n")).toHaveLength(3);
  });
  it("a linha de título que a IA deixou de fora volta para a ideia de baixo", () => {
    const r = normalizeNotesSplit({ ideas: [{ first: 2, last: 2, title: "eu com lista" }] }, ["Mercado:", "eu com lista de 3 coisas e saio com 40"]);
    expect(r?.ideas).toEqual([{ title: "Mercado", text: "eu com lista de 3 coisas e saio com 40" }]);
    expect(r?.left).toEqual([]);
  });
  it("ordem da resposta não importa", () => {
    const r = normalizeNotesSplit({ ideas: [{ first: 4, last: 4, title: "Mãe" }, { first: 2, last: 3, title: "Gato" }] }, lines);
    expect(r?.ideas.map((i) => i.title)).toEqual(["Gato", "Mãe"]);
  });
  it("resposta sem nada aproveitável: null (cai na divisão sem IA)", () => {
    expect(normalizeNotesSplit({ ideas: [] }, lines)).toBeNull();
    expect(normalizeNotesSplit("lixo", lines)).toBeNull();
  });
});
