// A pessoa guarda a própria ideia (título opcional), edita, acrescenta depois e anota a partir do Início;
// também pelo "Guardar para depois" de "Já tenho a ideia". Supabase de mentira; as guardadas ficam em memória do teste.
import path from "node:path";
import { APP, abrir, check, estado, reset } from "./base-mock.mjs";

const out = process.argv[2];
await reset();
const e0 = await estado();
const { b, p, erros } = await abrir();
let lista = [];
await p.route("**/rest/v1/saved_ideas*", async (route) => {
  const req = route.request();
  const json = (body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
  const id = new URL(req.url()).searchParams.get("id")?.replace("eq.", "");
  if (req.method() === "GET") return json(lista);
  if (req.method() === "POST") {
    const row = { id: `s${lista.length + 1}`, source_id: `auto${lista.length + 1}`, payoff: "", video_id: null, created_at: "2026-12-01T12:00:00Z", ...req.postDataJSON() };
    lista = [row, ...lista];
    return json(row, 201);
  }
  if (req.method() === "PATCH") {
    lista = lista.map((i) => (i.id === id ? { ...i, ...req.postDataJSON() } : i));
    return json([]);
  }
  if (req.method() === "DELETE") {
    lista = lista.filter((i) => i.id !== id);
    return json([]);
  }
  return json([]);
});
const texto = "Minha mãe ligando três vezes para saber se eu comi. Na última ela já está na porta.";

// ── Do Início, "Anotar uma ideia" leva ao campo com o cursor
await p.goto(`${APP}/inicio`, { waitUntil: "networkidle" });
await p.getByRole("link", { name: "Anotar uma ideia" }).click();
await p.waitForURL("**/ideias/guardadas?anotar=1");
await p.waitForTimeout(300);
check("Anotar uma ideia abre com o cursor na ideia", await p.getByLabel("Sua ideia", { exact: true }).evaluate((el) => el === document.activeElement));

// ── Guardar com título
await p.getByLabel("Título (opcional)", { exact: true }).fill("Mãe na porta");
await p.getByLabel("Sua ideia", { exact: true }).fill(texto);
await p.getByRole("button", { name: "Guardar", exact: true }).click();
await p.getByText("Guardada. Pode escrever a próxima.").waitFor();
let t = await p.locator("body").innerText();
check("guarda com o título escrito", lista[0]?.title === "Mãe na porta" && t.includes("Mãe na porta") && t.includes(texto), JSON.stringify(lista[0] ?? {}).slice(0, 160));
check("os dois campos ficam limpos", (await p.getByLabel("Título (opcional)", { exact: true }).inputValue()) === "" && (await p.getByLabel("Sua ideia", { exact: true }).inputValue()) === "");

// ── Sem título: as primeiras palavras
await p.getByLabel("Sua ideia", { exact: true }).fill("Gato derrubando tudo da mesa enquanto eu gravo");
await p.getByRole("button", { name: "Guardar", exact: true }).click();
await p.waitForTimeout(300);
check("sem título, vale o começo da ideia", lista[0]?.title === "Gato derrubando tudo da mesa", lista[0]?.title);
await p.getByRole("dialog").getByRole("button", { name: "Fechar" }).click();
await p.waitForTimeout(400);
await p.screenshot({ path: path.join(out, "ip-1-guardadas.png"), fullPage: true });

// ── Editar: tocar no texto abre a edição
await p.getByRole("button", { name: "Editar a ideia: Mãe na porta" }).click();
const titulo = p.locator("article").filter({ has: p.getByRole("button", { name: "Salvar" }) }).locator("input");
await titulo.fill("Mãe na porta com marmita");
await p.getByRole("button", { name: "Salvar" }).click();
await p.waitForTimeout(300);
check("editar troca o título e grava", lista.find((i) => i.brief === texto)?.title === "Mãe na porta com marmita" && (await p.getByText("Mãe na porta com marmita").count()) === 1);

// ── Acrescentar: o cursor vai para o fim, numa linha nova
await p.getByRole("button", { name: "Acrescentar à ideia: Mãe na porta com marmita" }).click();
const caixa = p.locator("article textarea");
const noFim = await caixa.evaluate((el) => el === document.activeElement && el.selectionStart === el.value.length && el.value.endsWith("\n"));
check("Acrescentar põe o cursor no fim, numa linha nova", noFim);
await p.keyboard.type("E ela traz marmita.");
await p.screenshot({ path: path.join(out, "ip-3-acrescentar.png") });
await p.getByRole("button", { name: "Salvar" }).click();
await p.waitForTimeout(300);
const editada = lista.find((i) => i.title === "Mãe na porta com marmita");
check("o acréscimo fica no texto dela", editada?.brief === `${texto}\nE ela traz marmita.`, JSON.stringify(editada?.brief));

// ── Cancelar não muda nada
await p.getByRole("button", { name: "Editar a ideia: Mãe na porta com marmita" }).click();
await p.locator("article textarea").fill("Outra coisa qualquer aqui");
await p.getByRole("button", { name: "Cancelar" }).click();
check("Cancelar deixa como estava", lista.find((i) => i.title === "Mãe na porta com marmita")?.brief === `${texto}\nE ela traz marmita.`);

// ── Apagar
await p.getByRole("button", { name: /Opções da ideia: Gato/ }).click();
await p.getByRole("button", { name: "Apagar a ideia" }).click();
await p.getByRole("button", { name: "Apagar", exact: true }).click();
await p.waitForTimeout(300);
check("apagar pede confirmação e tira da lista", lista.length === 1);

// ── Em "Já tenho a ideia"
lista = [];
await reset({ videos: e0.videos.map((v) => (v.id === "draft" ? { ...v, start_door: "ideia" } : v)) });
await p.goto(`${APP}/video/draft/ideia`, { waitUntil: "networkidle" });
await p.getByLabel("Sua ideia", { exact: true }).fill(texto);
await p.getByRole("button", { name: "Guardar para depois" }).click();
await p.waitForURL("**/ideias/guardadas");
await p.getByRole("article").getByText("Sua ideia", { exact: true }).first().waitFor();
check("Guardar para depois leva às guardadas, com a ideia lá", lista.length === 1 && lista[0].brief === texto);
const e = await estado();
check("e o vídeo não anda para o roteiro", e.videos.find((v) => v.id === "draft").stage === "ideia");
check("sem erros", erros.length === 0, erros.join(" | "));
await b.close();
