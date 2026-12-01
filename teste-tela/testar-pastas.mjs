// Pastas, busca e arquivo nas ideias guardadas e nos vídeos. Supabase de mentira; pastas e guardadas ficam em memória do teste.
import path from "node:path";
import { APP, abrir, check, reset } from "./base-mock.mjs";

const out = process.argv[2];
await reset();
const { b, p, erros } = await abrir();

const ideia = (id, title, brief, extra = {}) => ({ id, title, brief, hook: brief, situation: brief, payoff: "", why: null, source: "pessoa", source_id: `s-${id}`, format_slug: null, video_id: null, archived_at: null, created_at: "2026-11-20T12:00:00Z", ...extra });
let ideias = [
  ideia("i1", "Mãe na porta", "Minha mãe ligando três vezes para saber se eu comi."),
  ideia("i2", "Gato na mesa", "Gato derrubando tudo da mesa enquanto eu gravo."),
  ideia("i3", "Publi do café", "Café da manhã com o produto da marca.", { source: "quinzena", situation: "Café da manhã com o produto da marca." }),
];
let pastas = [];
let itens = [];
let n = 0;

const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
const eq = (url, col) => new URL(url).searchParams.get(col)?.replace("eq.", "");
const objeto = (req) => String(req.headers().accept).includes("vnd.pgrst.object");

await p.route("**/rest/v1/saved_ideas*", async (route) => {
  const req = route.request();
  const id = eq(req.url(), "id");
  if (req.method() === "GET") return json(route, ideias);
  if (req.method() === "PATCH") {
    ideias = ideias.map((i) => (i.id === id ? { ...i, ...req.postDataJSON() } : i));
    return json(route, []);
  }
  if (req.method() === "DELETE") {
    ideias = ideias.filter((i) => i.id !== id);
    itens = itens.filter((x) => x.saved_idea_id !== id);
    return json(route, []);
  }
  if (req.method() === "POST") {
    const row = ideia(`nova${++n}`, "", "", req.postDataJSON());
    ideias = [row, ...ideias];
    return json(route, row, 201);
  }
  return json(route, []);
});
await p.route("**/rest/v1/folders*", async (route) => {
  const req = route.request();
  const id = eq(req.url(), "id");
  if (req.method() === "GET") return json(route, pastas);
  if (req.method() === "POST") {
    const row = { id: `f${++n}`, created_at: "2026-12-01T12:00:00Z", ...req.postDataJSON() };
    if (pastas.some((f) => f.name === row.name)) return json(route, { code: "23505", message: "duplicate" }, 409);
    pastas.push(row);
    return json(route, objeto(req) ? row : [row], 201);
  }
  if (req.method() === "PATCH") {
    pastas = pastas.map((f) => (f.id === id ? { ...f, ...req.postDataJSON() } : f));
    return json(route, []);
  }
  if (req.method() === "DELETE") {
    pastas = pastas.filter((f) => f.id !== id);
    itens = itens.filter((x) => x.folder_id !== id);
    return json(route, []);
  }
  return json(route, []);
});
await p.route("**/rest/v1/folder_items*", async (route) => {
  const req = route.request();
  if (req.method() === "GET") return json(route, itens);
  if (req.method() === "POST") {
    const row = { id: `x${++n}`, saved_idea_id: null, video_id: null, ...req.postDataJSON() };
    itens.push(row);
    return json(route, objeto(req) ? row : [row], 201);
  }
  if (req.method() === "DELETE") {
    const [f, s, v] = ["folder_id", "saved_idea_id", "video_id"].map((c) => eq(req.url(), c));
    itens = itens.filter((x) => !(x.folder_id === f && (!s || x.saved_idea_id === s) && (!v || x.video_id === v)));
    return json(route, []);
  }
  return json(route, []);
});

const cartoes = async () => (await p.locator("article h3").allInnerTexts()).map((t) => t.trim());

// ── Busca sem acento
await p.goto(`${APP}/ideias/guardadas`, { waitUntil: "networkidle" });
await p.getByRole("article").first().waitFor();
await p.getByLabel("Buscar nas ideias").fill("mae");
await p.waitForTimeout(150);
check("a busca acha sem acento", (await cartoes()).join() === "Mãe na porta", (await cartoes()).join());
await p.getByLabel("Buscar nas ideias").fill("pinguim");
await p.waitForTimeout(150);
check("busca sem resultado diz o que buscou", (await p.getByText("Nenhuma ideia com “pinguim”").count()) === 1);
await p.getByRole("button", { name: "Limpar a busca" }).click();
check("limpar a busca volta tudo", (await cartoes()).length === 3);

// ── Criar pasta pela barra
await p.getByRole("button", { name: "Nova pasta" }).first().click();
await p.getByLabel("Nome da pasta nova").fill("  Gravar   em dezembro ");
await p.getByRole("button", { name: "Criar", exact: true }).click();
await p.waitForTimeout(300);
check("cria a pasta com o nome limpo", pastas.length === 1 && pastas[0].name === "Gravar em dezembro", JSON.stringify(pastas));
check("a pasta nova já fica aberta (vazia)", (await p.getByRole("button", { name: /Gravar em dezembro/, pressed: true }).count()) === 1 && (await p.getByText("Nada nesta pasta ainda").count()) === 1);
await p.getByRole("button", { name: "Nova pasta" }).first().click();
await p.getByLabel("Nome da pasta nova").fill("gravar em dezembro");
await p.getByRole("button", { name: "Criar", exact: true }).click();
check("não repete o nome", (await p.getByText("Já existe uma pasta com esse nome.").count()) === 1 && pastas.length === 1);
await p.getByRole("button", { name: "Cancelar" }).click();

// ── Ideia nova numa pasta aberta já entra nela
await p.getByLabel("Sua ideia", { exact: true }).fill("Vizinho tocando bateria às sete da manhã.");
await p.getByRole("button", { name: "Guardar", exact: true }).click();
await p.getByText("Guardada em Gravar em dezembro").waitFor();
check("com a pasta aberta, a ideia nova entra nela", itens.length === 1 && (await cartoes()).length === 1);

// ── Pôr uma ideia em duas pastas pela folha do ⋯
await p.getByRole("button", { name: /^Todas/ }).click();
await p.getByRole("button", { name: "Opções da ideia: Mãe na porta" }).click();
await p.getByRole("checkbox", { name: "Gravar em dezembro" }).click();
await p.getByRole("dialog").getByRole("button", { name: "Nova pasta" }).click();
await p.getByRole("dialog").getByLabel("Nome da pasta nova").fill("Família");
await p.getByRole("dialog").getByRole("button", { name: "Criar", exact: true }).click();
await p.waitForTimeout(300);
check("na folha, a pasta criada já fica marcada", (await p.getByRole("checkbox", { name: "Família" }).getAttribute("aria-checked")) === "true");
check("a ideia fica nas duas pastas", itens.filter((x) => x.saved_idea_id === "i1").length === 2);
await p.screenshot({ path: path.join(out, "pastas-1-folha.png") });
await p.getByRole("button", { name: "Fechar" }).click();
await p.waitForTimeout(400);
const rotulo = await p.getByRole("article").filter({ hasText: "Mãe na porta" }).locator(".label-set").first().innerText();
check("o cartão mostra as pastas", /família/i.test(rotulo) && /gravar em dezembro/i.test(rotulo), rotulo);
await p.getByRole("button", { name: /^Família/ }).click();
check("a pasta mostra só as ideias dela", (await cartoes()).join() === "Mãe na porta");
await p.getByLabel("Buscar nas ideias").fill("gato");
check("busca dentro da pasta", (await p.getByText("Nenhuma ideia com “gato” em Família.").count()) === 1);
await p.getByRole("button", { name: "Limpar a busca" }).click();

// ── Renomear e apagar a pasta
await p.getByRole("button", { name: "Renomear pasta" }).click();
await p.getByLabel("Novo nome da pasta Família").fill("Família e casa");
await p.getByRole("button", { name: "Salvar", exact: true }).click();
await p.waitForTimeout(300);
check("renomeia a pasta", pastas.some((f) => f.name === "Família e casa") && (await p.getByRole("button", { name: /Família e casa/ }).count()) === 1);
await p.getByRole("button", { name: "Apagar pasta" }).click();
await p.getByRole("alertdialog").getByRole("button", { name: "Apagar pasta" }).click();
await p.waitForTimeout(300);
check("apagar a pasta não apaga a ideia e volta para Todas", pastas.length === 1 && ideias.some((i) => i.id === "i1") && (await p.getByRole("button", { name: /^Todas/, pressed: true }).count()) === 1);
await p.screenshot({ path: path.join(out, "pastas-2-guardadas.png"), fullPage: true });

// ── Arquivar
await p.getByRole("button", { name: "Opções da ideia: Gato na mesa" }).click();
await p.getByRole("button", { name: "Arquivar" }).click();
await p.waitForTimeout(300);
check("arquivar tira da frente", ideias.find((i) => i.id === "i2")?.archived_at && !(await cartoes()).includes("Gato na mesa"));
await p.getByRole("button", { name: /^Arquivadas/ }).click();
check("o arquivo mostra a arquivada", (await cartoes()).join() === "Gato na mesa");
await p.getByRole("button", { name: "Opções da ideia: Gato na mesa" }).click();
await p.getByRole("button", { name: "Tirar do arquivo" }).click();
await p.waitForTimeout(300);
check("tirar do arquivo volta para Todas", !ideias.find((i) => i.id === "i2")?.archived_at && (await cartoes()).includes("Gato na mesa"));

// ── Ideia sugerida: Tirar das guardadas
await p.getByRole("button", { name: "Opções da ideia: Publi do café" }).click();
check("ideia sugerida tem Tirar das guardadas, não Apagar", (await p.getByRole("button", { name: "Tirar das guardadas" }).count()) === 1 && (await p.getByRole("button", { name: "Apagar a ideia" }).count()) === 0);
await p.getByRole("button", { name: "Fechar" }).click();
await p.waitForTimeout(400);

// ── Vídeos: busca e pasta
await p.goto(`${APP}/videos`, { waitUntil: "networkidle" });
await p.getByLabel("Buscar nos vídeos").waitFor();
await p.getByRole("button", { name: "Opções de Meu vídeo antigo" }).click();
await p.getByRole("menuitem", { name: "Pastas" }).click();
await p.getByRole("checkbox", { name: "Gravar em dezembro" }).click();
await p.waitForTimeout(300);
check("o vídeo vai para a pasta", itens.some((x) => x.video_id === "v2"));
await p.getByRole("button", { name: "Fechar" }).click();
await p.waitForTimeout(400);
await p.getByRole("button", { name: /^Gravar em dezembro/ }).click();
const videos = await p.getByRole("link").filter({ hasText: /vídeo|erros|ideia/i }).allInnerTexts();
check("a pasta mostra só o vídeo dela", videos.some((t) => t.includes("Meu vídeo antigo")) && !videos.some((t) => t.includes("3 erros no arroz")), videos.join(" | ").slice(0, 200));
await p.getByRole("button", { name: /^Todas/ }).click();
await p.getByLabel("Buscar nos vídeos").fill("arroz");
await p.waitForTimeout(150);
await p.screenshot({ path: path.join(out, "pastas-3-videos.png"), fullPage: true });
const achados = await p.getByRole("link").filter({ hasText: /arroz|antigo/ }).allInnerTexts();
check("a busca nos vídeos acha em qualquer aba", achados.length === 1 && achados[0].includes("3 erros no arroz") && (await p.getByText("1 vídeo encontrado").count()) === 1, achados.join(" | "));

// ── Celular: a barra de pastas não alarga a página
const largura = await p.evaluate(() => document.documentElement.scrollWidth);
check("nada passa da largura do celular", largura <= 375, String(largura));
check("sem erros", erros.length === 0, erros.join(" | "));
await b.close();
