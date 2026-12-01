import { describe, expect, it } from "vitest";
import { cleanFolderName, folderCounts, folderDiff, foldersOf, matchesSearch, sortFolders, type FolderItem } from "@/lib/pastas";

const item = (folder_id: string, saved_idea_id: string | null, video_id: string | null = null): FolderItem => ({ id: `${folder_id}-${saved_idea_id ?? video_id}`, folder_id, saved_idea_id, video_id });

describe("busca", () => {
  it("acha sem acento e sem maiúscula", () => {
    expect(matchesSearch("mae", "Mãe na porta")).toBe(true);
    expect(matchesSearch("MARMITA", "", "Ela traz marmita")).toBe(true);
  });
  it("todas as palavras precisam aparecer, em qualquer campo", () => {
    expect(matchesSearch("mãe marmita", "Mãe na porta", "Ela traz marmita")).toBe(true);
    expect(matchesSearch("mãe gato", "Mãe na porta", "Ela traz marmita")).toBe(false);
  });
  it("busca vazia mostra tudo", () => {
    expect(matchesSearch("   ", "qualquer")).toBe(true);
  });
  it("ignora campos vazios", () => {
    expect(matchesSearch("gato", null, undefined, "Gato na mesa")).toBe(true);
  });
});

describe("pastas", () => {
  const items = [item("natal", "i1"), item("publi", "i1"), item("natal", "i2"), item("natal", null, "v1")];

  it("uma ideia pode estar em mais de uma pasta", () => {
    expect(foldersOf("ideia", "i1", items).sort()).toEqual(["natal", "publi"]);
    expect(foldersOf("video", "v1", items)).toEqual(["natal"]);
  });
  it("conta só o que está à vista e só do tipo da página", () => {
    const counts = folderCounts("ideia", items, new Set(["i1"]));
    expect(counts.get("natal")).toBe(1);
    expect(counts.get("publi")).toBe(1);
    expect(folderCounts("video", items, new Set(["v1"])).get("natal")).toBe(1);
  });
  it("diz o que pôr e o que tirar", () => {
    expect(folderDiff(["a", "b"], ["b", "c"])).toEqual({ add: ["c"], remove: ["a"] });
    expect(folderDiff([], [])).toEqual({ add: [], remove: [] });
  });
  it("nome limpo e com limite", () => {
    expect(cleanFolderName("  Gravar   em dezembro ")).toBe("Gravar em dezembro");
    expect(cleanFolderName("x".repeat(60))).toHaveLength(40);
  });
  it("ordem alfabética sem ligar para acento", () => {
    const f = (name: string) => ({ id: name, name, created_at: "" });
    expect(sortFolders([f("Publis"), f("ásia"), f("Natal")]).map((x) => x.name)).toEqual(["ásia", "Natal", "Publis"]);
  });
});
