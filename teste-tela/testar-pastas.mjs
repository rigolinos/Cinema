// Pastas, busca e arquivo nas ideias guardadas e nos vídeos, no jeito da biblioteca do Spotify. Supabase de mentira; pastas e guardadas ficam em memória do teste.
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
    // Uma linha ou várias de uma vez (Escolher ideias).
    const body = req.postDataJSON();
    const rows = (Array.isArray(body) ? body : [body]).map((r) => ({ id: `x${++n}`, saved_idea_id: null, video_id: null, ...r }));
    itens.push(...rows);
    return json(route, objeto(req) ? rows[0] : rows, 201);
  }
  if (req.method() === "DELETE") {
    // eq.id ou in.(id1,id2): tirar uma ou várias de uma vez.
    const [f, s, v] = ["folder_id", "saved_idea_id", "video_id"].map((c) => {
      const raw = new URL(req.url()).searchParams.get(c);
      return raw ? (raw.startsWith("in.(") ? raw.slice(4, -1).split(",").map((x) => x.replace(/"/g, "")) : [raw.replace("eq.", "")]) : null;
    });
    itens = itens.filter((x) => !(x.folder_id === f[0] && (!s || s.includes(x.saved_idea_id)) && (!v || v.includes(x.video_id))));
    return json(route, []);
  }
  return json(route, []);
});

const cartoes = async () => (await p.locator("article h3").allInnerTexts()).map((t) => t.trim());
const folha = () => p.getByRole("dialog");
const fecharFolha = async () => {
  await folha().getByRole("button", { name: "Fechar" }).click();
  await p.waitForTimeout(400);
};

// ── Abre limpo: sem formulário, com lupa, + e Todas ou Pastas
await p.goto(`${APP}/ideias/guardadas`, { waitUntil: "networkidle" });
await p.getByRole("article").first().waitFor();
check("abre direto nas ideias, sem o formulário", (await p.getByLabel("Sua ideia", { exact: true }).count()) === 0 && (await cartoes()).length === 3);
check("Todas e Pastas no lugar da fila de pastas", (await p.getByRole("group", { name: "Mostrar" }).getByRole("button").count()) === 2);
await p.screenshot({ path: path.join(out, "pastas-0-todas.png") });

// ── Busca pela lupa, sem acento
await p.getByRole("button", { name: "Buscar nas ideias" }).click();
await p.getByRole("searchbox", { name: "Buscar nas ideias" }).fill("mae");
await p.waitForTimeout(150);
check("a busca acha sem acento", (await cartoes()).join() === "Mãe na porta", (await cartoes()).join());
await p.getByRole("searchbox", { name: "Buscar nas ideias" }).fill("pinguim");
await p.waitForTimeout(150);
check("busca sem resultado diz o que buscou", (await p.getByText("Nenhuma ideia com “pinguim”").count()) === 1);
await p.getByRole("button", { name: "Buscar nas ideias" }).click();
check("a lupa de novo fecha e limpa a busca", (await p.getByRole("searchbox").count()) === 0 && (await cartoes()).length === 3);

// ── Pastas: Nova pasta na lista, e a pasta abre como página
await p.getByRole("button", { name: /^Pastas/ }).click();
await p.getByRole("button", { name: "Nova pasta" }).click();
await p.getByLabel("Nome da pasta nova").fill("  Gravar   em dezembro ");
await p.getByRole("button", { name: "Criar", exact: true }).click();
await p.getByRole("heading", { name: "Gravar em dezembro" }).waitFor();
check("cria a pasta com o nome limpo e abre ela", pastas.length === 1 && pastas[0].name === "Gravar em dezembro" && (await p.getByText("Nada nesta pasta ainda.").count()) === 1);
check("a pasta vazia oferece Escolher ideias", (await p.getByRole("button", { name: "Escolher ideias" }).count()) === 1);
await p.screenshot({ path: path.join(out, "pastas-1-vazia.png") });
await p.getByRole("button", { name: "Voltar para as pastas" }).click();
await p.getByRole("button", { name: "Nova pasta" }).click();
await p.getByLabel("Nome da pasta nova").fill("gravar em dezembro");
await p.getByRole("button", { name: "Criar", exact: true }).click();
check("não repete o nome", (await p.getByText("Já existe uma pasta com esse nome.").count()) === 1 && pastas.length === 1);
await p.getByRole("button", { name: "Cancelar" }).click();
check("a lista mostra a pasta com quantas ideias tem", (await p.getByRole("button", { name: /Gravar em dezembro.*0 ideias/ }).count()) === 1);
await p.screenshot({ path: path.join(out, "pastas-2-lista.png") });

// ── Dentro da pasta, o + escreve uma ideia que já entra nela
await p.getByRole("button", { name: /Gravar em dezembro/ }).click();
await p.getByRole("button", { name: "Guardar uma ideia em Gravar em dezembro" }).click();
await folha().getByRole("button", { name: "Escrever uma ideia" }).click();
check("o cursor já está na ideia", await p.getByLabel("Sua ideia", { exact: true }).evaluate((el) => el === document.activeElement));
await p.getByLabel("Sua ideia", { exact: true }).fill("Vizinho tocando bateria às sete da manhã.");
await p.getByRole("button", { name: "Guardar", exact: true }).click();
await p.getByText("Guardada em Gravar em dezembro. Pode escrever a próxima.").waitFor();
check("com a pasta aberta, a ideia nova entra nela", itens.length === 1);
await fecharFolha();
check("e aparece na pasta", (await cartoes()).length === 1);

// ── Escolher ideias: várias de uma vez, e desmarcar tira
await p.getByRole("button", { name: "Opções da pasta Gravar em dezembro" }).click();
await folha().getByRole("button", { name: "Escolher ideias" }).click();
await p.getByRole("checkbox", { name: /Mãe na porta/ }).click();
await p.getByRole("checkbox", { name: /Gato na mesa/ }).click();
await p.screenshot({ path: path.join(out, "pastas-3-escolher.png") });
await p.getByRole("button", { name: "Pronto: 3 escolhidas" }).click();
await p.waitForTimeout(400);
check("escolher põe as marcadas na pasta", itens.filter((x) => x.folder_id === pastas[0].id).length === 3 && (await cartoes()).length === 3);
await p.getByRole("button", { name: "Opções da pasta Gravar em dezembro" }).click();
await folha().getByRole("button", { name: "Escolher ideias" }).click();
await p.getByRole("checkbox", { name: /Gato na mesa/ }).click();
await p.getByRole("button", { name: "Pronto: 2 escolhidas" }).click();
await p.waitForTimeout(400);
check("desmarcar tira da pasta", itens.filter((x) => x.folder_id === pastas[0].id).length === 2 && !(await cartoes()).includes("Gato na mesa"));

// ── O ⋯ da ideia continua pondo em pastas, e cria pasta na hora
await p.getByRole("button", { name: "Voltar para as pastas" }).click();
await p.getByRole("button", { name: /^Todas/ }).click();
await p.getByRole("button", { name: "Opções da ideia: Mãe na porta" }).click();
await folha().getByRole("button", { name: "Nova pasta" }).click();
await folha().getByLabel("Nome da pasta nova").fill("Família");
await folha().getByRole("button", { name: "Criar", exact: true }).click();
await p.waitForTimeout(300);
check("na folha, a pasta criada já fica marcada", (await p.getByRole("checkbox", { name: "Família" }).getAttribute("aria-checked")) === "true");
await fecharFolha();
const rotulo = await p.getByRole("article").filter({ hasText: "Mãe na porta" }).locator(".label-set").first().innerText();
check("o cartão mostra as pastas", /família/i.test(rotulo) && /gravar em dezembro/i.test(rotulo), rotulo);

// ── Renomear e apagar pelo ⋯ da pasta; busca dentro da pasta
await p.getByRole("button", { name: /^Pastas/ }).click();
await p.getByRole("button", { name: /Família.*1 ideia/ }).click();
await p.getByRole("button", { name: "Buscar em Família" }).click();
await p.getByRole("searchbox", { name: "Buscar em Família" }).fill("gato");
check("busca dentro da pasta", (await p.getByText("Nenhuma ideia com “gato” em Família.").count()) === 1);
await p.getByRole("button", { name: "Buscar em Família" }).click();
await p.getByRole("button", { name: "Opções da pasta Família" }).click();
await folha().getByRole("button", { name: "Renomear pasta" }).click();
await p.getByLabel("Novo nome da pasta Família").fill("Família e casa");
await p.getByRole("button", { name: "Salvar", exact: true }).click();
await p.getByRole("heading", { name: "Família e casa" }).waitFor();
check("renomeia a pasta", pastas.some((f) => f.name === "Família e casa"));
await p.waitForTimeout(400);
await p.getByRole("button", { name: "Opções da pasta Família e casa" }).click();
await folha().getByRole("button", { name: "Apagar pasta" }).click();
await p.getByRole("alertdialog").getByRole("button", { name: "Apagar pasta" }).click();
await p.waitForTimeout(400);
check("apagar a pasta não apaga a ideia e volta para a lista", pastas.length === 1 && ideias.some((i) => i.id === "i1") && (await p.getByRole("button", { name: "Nova pasta" }).count()) === 1);

// ── Arquivar: o arquivo é a última linha das pastas
await p.getByRole("button", { name: /^Todas/ }).click();
await p.getByRole("button", { name: "Opções da ideia: Gato na mesa" }).click();
await folha().getByRole("button", { name: "Arquivar" }).click();
await p.waitForTimeout(400);
check("arquivar tira da frente", ideias.find((i) => i.id === "i2")?.archived_at && !(await cartoes()).includes("Gato na mesa"));
await p.getByRole("button", { name: /^Pastas/ }).click();
await p.getByRole("button", { name: /Arquivadas.*1 ideia/ }).click();
check("o arquivo mostra a arquivada", (await cartoes()).join() === "Gato na mesa");
await p.getByRole("button", { name: "Opções da ideia: Gato na mesa" }).click();
await folha().getByRole("button", { name: "Tirar do arquivo" }).click();
await p.waitForTimeout(400);
check("tirar a última do arquivo volta para a lista de pastas", !ideias.find((i) => i.id === "i2")?.archived_at && (await p.getByRole("button", { name: /Arquivadas/ }).count()) === 0);

// ── Ideia sugerida: Tirar das guardadas
await p.getByRole("button", { name: /^Todas/ }).click();
await p.getByRole("button", { name: "Opções da ideia: Publi do café" }).click();
check("ideia sugerida tem Tirar das guardadas, não Apagar", (await p.getByRole("button", { name: "Tirar das guardadas" }).count()) === 1 && (await p.getByRole("button", { name: "Apagar a ideia" }).count()) === 0);
await fecharFolha();

// ── Vídeos: o mesmo jeito
await p.goto(`${APP}/videos`, { waitUntil: "networkidle" });
await p.getByRole("button", { name: "Opções de Meu vídeo antigo" }).click();
await p.getByRole("menuitem", { name: "Pastas" }).click();
await p.getByRole("checkbox", { name: "Gravar em dezembro" }).click();
await p.waitForTimeout(300);
check("o vídeo vai para a pasta", itens.some((x) => x.video_id === "v2"));
await fecharFolha();
await p.getByRole("button", { name: /^Pastas/ }).click();
await p.getByRole("button", { name: /Gravar em dezembro.*1 vídeo/ }).click();
const naPasta = async () => p.getByRole("link").filter({ hasText: /vídeo|erros|gravado/i }).allInnerTexts();
check("a pasta mostra só o vídeo dela, sem abas", (await naPasta()).some((t) => t.includes("Meu vídeo antigo")) && !(await naPasta()).some((t) => t.includes("3 erros no arroz")) && (await p.getByRole("tab").count()) === 0);
await p.getByRole("button", { name: "Mais opções em Gravar em dezembro" }).click();
await folha().getByRole("button", { name: "Escolher vídeos" }).click();
await p.getByRole("checkbox", { name: /3 erros no arroz/ }).click();
await p.getByRole("button", { name: "Pronto: 2 escolhidas" }).click();
await p.waitForTimeout(400);
check("escolher vídeos põe na pasta", itens.filter((x) => x.video_id).length === 2 && (await naPasta()).some((t) => t.includes("3 erros no arroz")));
await p.screenshot({ path: path.join(out, "pastas-4-videos-pasta.png"), fullPage: true });
await p.getByRole("button", { name: "Voltar para as pastas" }).click();
await p.getByRole("button", { name: /^Todos/ }).click();
await p.getByRole("button", { name: "Buscar nos vídeos" }).click();
await p.getByRole("searchbox", { name: "Buscar nos vídeos" }).fill("arroz");
await p.waitForTimeout(150);
const achados = await p.getByRole("link").filter({ hasText: /arroz|antigo/ }).allInnerTexts();
check("a busca nos vídeos acha em qualquer aba", achados.length === 1 && achados[0].includes("3 erros no arroz") && (await p.getByText("1 vídeo encontrado").count()) === 1, achados.join(" | "));
await p.getByRole("button", { name: "Buscar nos vídeos" }).click();
await p.getByRole("button", { name: "Novo vídeo ou pasta" }).click();
check("o + dos vídeos tem Novo vídeo e Nova pasta", (await folha().getByRole("link", { name: "Novo vídeo" }).count()) === 1 && (await folha().getByRole("button", { name: "Nova pasta" }).count()) === 1);
await fecharFolha();
await p.screenshot({ path: path.join(out, "pastas-5-videos.png") });

// ── Celular: nada passa da largura
const largura = await p.evaluate(() => document.documentElement.scrollWidth);
check("nada passa da largura do celular", largura <= 375, String(largura));
check("sem erros", erros.length === 0, erros.join(" | "));
await b.close();
