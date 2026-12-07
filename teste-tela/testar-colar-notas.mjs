// Colar do bloco de notas: a pessoa cola, vê a prévia, desmarca uma, escolhe a pasta e guarda tudo de uma vez.
// Supabase de mentira; a rota /api/notas é simulada com a resposta da prova real do Groq (sem gastar IA).
import path from "node:path";
import { APP, abrir, check, reset } from "./base-mock.mjs";

const out = process.argv[2];
await reset();
const { b, p, erros } = await abrir();

let ideias = [];
let pastas = [{ id: "f1", name: "Gravar em dezembro", created_at: "2026-12-01T12:00:00Z" }];
let itens = [];
let pedido = null;
let n = 0;
const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });

await p.route("**/rest/v1/saved_ideas*", async (route) => {
  const req = route.request();
  if (req.method() === "GET") return json(route, ideias);
  if (req.method() === "POST") {
    const rows = [].concat(req.postDataJSON()).map((r) => ({ id: `s${++n}`, source_id: `auto${n}`, payoff: "", video_id: null, archived_at: null, created_at: "2026-12-01T12:00:00Z", ...r }));
    ideias = [...rows, ...ideias];
    return json(route, rows, 201);
  }
  return json(route, []);
});
await p.route("**/rest/v1/folders*", (route) => json(route, pastas));
await p.route("**/rest/v1/folder_items*", async (route) => {
  const req = route.request();
  if (req.method() === "POST") {
    const rows = [].concat(req.postDataJSON()).map((r) => ({ id: `x${++n}`, saved_idea_id: null, video_id: null, ...r }));
    itens.push(...rows);
    return json(route, rows, 201);
  }
  return json(route, itens);
});
await p.route("**/api/notas", async (route) => {
  pedido = route.request().postDataJSON();
  return json(route, {
    by: "ia",
    ideas: [
      { title: "gato derrubando tudo da mesa", text: "gato derrubando tudo da mesa enqto eu gravo\ne no final ele olha pra camera tipo e dai" },
      { title: "vizinho tocando bateria", text: "vizinho tocando bateria 7 da manha" },
      { title: "Mercado", text: "eu com lista de 3 coisas e saio com 40" },
    ],
    left: ["IDEIAS PRA GRAVAR", "12/11", "feito"],
  });
});

const texto = "IDEIAS PRA GRAVAR\n12/11\ngato derrubando tudo da mesa enqto eu gravo\ne no final ele olha pra camera tipo e dai\nvizinho tocando bateria 7 da manha\nfeito\nMercado:\neu com lista de 3 coisas e saio com 40";

await p.goto(`${APP}/ideias/guardadas`, { waitUntil: "networkidle" });
await p.getByRole("button", { name: "Guardar uma ideia" }).click();
await p.getByRole("dialog").getByRole("button", { name: "Colar do bloco de notas" }).click();
await p.getByLabel("Suas anotações").fill(texto);
check("avisa que o texto passa pela IA", (await p.getByText("O texto passa pela IA só para separar as ideias").count()) === 1);
await p.getByRole("button", { name: "Separar as ideias" }).click();
await p.getByRole("checkbox", { name: "Mercado" }).waitFor();
check("manda o texto como ela colou", pedido?.text === texto);
check("mostra a prévia com todas marcadas", (await p.getByRole("checkbox", { checked: true }).count()) === 3 && (await p.getByRole("button", { name: "Guardar 3 ideias" }).count()) === 1);
check("diz o que ficou de fora", (await p.getByText("Ficaram de fora (3)").count()) === 1);
await p.screenshot({ path: path.join(out, "colar-1-previa.png") });

await p.getByRole("checkbox", { name: "vizinho tocando bateria" }).click();
check("desmarcar muda a contagem", (await p.getByRole("button", { name: "Guardar 2 ideias" }).count()) === 1);
await p.getByRole("button", { name: "Gravar em dezembro" }).click();
await p.getByRole("button", { name: "Guardar 2 ideias" }).click();
await p.getByText("2 ideias guardadas em Gravar em dezembro.").waitFor();
check("guarda só as marcadas, com o texto dela", ideias.length === 2 && ideias.some((i) => i.title === "Mercado" && i.brief === "eu com lista de 3 coisas e saio com 40") && !ideias.some((i) => i.brief.includes("vizinho")));
check("e põe na pasta escolhida", itens.length === 2 && itens.every((x) => x.folder_id === "f1"));
await p.getByRole("button", { name: "Ver as ideias" }).click();
await p.waitForTimeout(400);
const titulos = (await p.locator("article h3").allInnerTexts()).map((t) => t.trim());
check("as ideias aparecem na lista", titulos.includes("Mercado") && titulos.includes("gato derrubando tudo da mesa"), titulos.join(" | "));
await p.screenshot({ path: path.join(out, "colar-2-lista.png"), fullPage: true });
check("sem erros", erros.length === 0, erros.join(" | "));
await b.close();
