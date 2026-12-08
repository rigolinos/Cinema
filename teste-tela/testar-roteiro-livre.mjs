// Roteiro mais livre (feedback da Natasha): sem quadro de avisos no topo; a chamada final só cobrada em
// vídeo de venda, no fim; Nova fala e Nova ação no menu ⋯ da cena; Mover falas e ações arrastando ou
// pelas setas do teclado. Supabase de mentira, sem IA.
import path from "node:path";
import { APP, abrir, check, estado, reset } from "./base-mock.mjs";

const out = process.argv[2];
await reset();
const e0 = await estado();
const { b, p, erros } = await abrir();
const comVenda = e0.videos.map((v) => (v.id === "v1" ? { ...v, objective: "vender", script_reading: { people: ["Natasha", "Kira"] } } : v));
const blocks = [
  { id: "c1", video_id: "v1", position: 0, kind: "gancho", label: null, speech: "Natasha: Eu não falei isso\nKira: Falou sim!", on_screen: "", action: "Natasha entra brava na sala.", person_id: null, heading: "INT. SALA – DIA", same_scene: false },
  { id: "c2", video_id: "v1", position: 1, kind: "conteudo", label: null, speech: "Natasha: Para de inventar", on_screen: "", action: "Kira cruza os braços.", person_id: null, heading: "INT. SALA – DIA", same_scene: true },
  { id: "c3", video_id: "v1", position: 2, kind: "virada", label: null, speech: "Natasha: Só fui porque tinha comida", on_screen: "", action: "", person_id: null, heading: "INT. FESTA – NOITE (FLASHBACK)", same_scene: false },
];
const abrirRoteiro = async (videos = comVenda) => {
  await reset({ videos, blocks, shots: [] });
  await p.goto(`${APP}/video/v1/roteiro`, { waitUntil: "networkidle" });
  await p.getByRole("heading", { name: "1. INT. SALA – DIA" }).waitFor();
};
const partes = async () => (await estado()).blocks.filter((x) => x.video_id === "v1").sort((a, c) => a.position - c.position);
const menu = async (n) => {
  await p.getByRole("button", { name: `Opções da cena ${n}` }).click();
  return (await p.getByRole("menuitem").allInnerTexts()).map((x) => x.trim());
};

// ── Sem avisos no topo; a chamada só no fim, e só em venda
await abrirRoteiro();
let t = await p.locator("body").innerText();
check("sem quadro de avisos", !t.includes("Gancho longo") && !t.includes("Sem chamada final") && !t.includes("CORTE") && (await p.getByLabel("Revisão do roteiro").count()) === 0);
check("duas cenas: as partes da sala ficam numa cena só", (await p.locator("article h2").allInnerTexts()).join("|") === "1. INT. SALA – DIA|2. INT. FESTA – NOITE (FLASHBACK)");
check("sem botão + Fala solto na cena", (await p.getByRole("button", { name: /Adicionar fala/ }).count()) === 0);
check("em venda, a falta de chamada aparece no fim", t.includes("Falta a chamada final") && t.indexOf("Falta a chamada final") > t.indexOf("tinha comida"));
await p.screenshot({ path: path.join(out, "rl-1-limpo.png"), fullPage: true });
await abrirRoteiro(comVenda.map((v) => (v.id === "v1" ? { ...v, objective: "divertir" } : v)));
check("em humor, nada de chamada", !(await p.locator("body").innerText()).includes("Falta a chamada final"));

// ── O menu ⋯ da cena
await abrirRoteiro();
const itens = await menu(1);
check("menu com Nova fala, Nova ação, Texto na tela e Mover falas e ações", ["Nova fala", "Nova ação", "Texto na tela", "Mover falas e ações"].every((x) => itens.includes(x)), itens.join(" | "));
await p.screenshot({ path: path.join(out, "rl-2-menu.png") });

// ── Nova fala: no fim da cena, da outra pessoa, já com o cursor
await p.getByRole("menuitem", { name: "Nova fala" }).click();
const nova = p.locator("textarea:focus");
check("a fala nova é da Kira (a última foi da Natasha)", (await nova.getAttribute("aria-label")) === "Fala de Kira na cena 1", await nova.getAttribute("aria-label"));
await nova.fill("Peguei nada.");
await nova.blur();
await p.waitForTimeout(300);
check("e fica gravada no fim da cena", (await partes()).find((x) => x.id === "c2").speech === "Natasha: Para de inventar\nKira: Peguei nada.");

// ── Nova ação: parte nova que continua a cena, com o cursor na ação
await menu(1);
await p.getByRole("menuitem", { name: "Nova ação" }).click();
await p.waitForTimeout(400);
const acao = p.locator("textarea:focus");
check("o cursor vai para a ação nova", (await acao.getAttribute("aria-label")) === "O que acontece na cena 1");
await acao.fill("Kira esconde o carregador no bolso.");
await acao.blur();
await p.waitForTimeout(300);
let lista = await partes();
const criada = lista[2];
check("entra depois da sala, na mesma cena", lista.map((x) => x.id).slice(0, 2).join(",") === "c1,c2" && criada.same_scene === true && criada.action === "Kira esconde o carregador no bolso." && lista[3].id === "c3", lista.map((x) => `${x.id}:${x.same_scene}`).join(","));
check("continuam duas cenas", (await p.locator("article h2").count()) === 2);
// Ação pedida e não escrita: sai sozinha.
await menu(1);
await p.getByRole("menuitem", { name: "Nova ação" }).click();
await p.waitForTimeout(400);
await p.locator("textarea:focus").blur();
await p.waitForTimeout(400);
check("ação vazia não fica", (await partes()).length === 4, String((await partes()).length));

// ── Mover falas e ações pelo teclado
await abrirRoteiro();
await menu(1);
await p.getByRole("menuitem", { name: "Mover falas e ações" }).click();
const cartoes = async () => (await p.locator("ol li").allInnerTexts()).map((x) => x.replace(/\s+/g, " ").trim());
check("a cena vira cartões na ordem", (await cartoes()).join(" / ") === "AÇÃO Natasha entra brava na sala. / NATASHA Eu não falei isso / KIRA Falou sim! / AÇÃO Kira cruza os braços. / NATASHA Para de inventar", (await cartoes()).join(" / "));
await p.screenshot({ path: path.join(out, "rl-3-mover.png") });
await p.getByRole("button", { name: /^Mover: Natasha, Para de inventar/ }).focus();
await p.keyboard.press("ArrowUp");
check("a seta sobe a fala para antes da ação", (await cartoes())[3] === "NATASHA Para de inventar", (await cartoes()).join(" / "));
await p.getByRole("button", { name: "Pronto", exact: true }).click();
await p.getByRole("heading", { name: "1. INT. SALA – DIA" }).waitFor();
await p.waitForTimeout(300);
lista = await partes();
check("no banco: as falas juntas e a ação no fim da cena", lista[0].speech === "Natasha: Eu não falei isso\nKira: Falou sim!\nNatasha: Para de inventar" && lista[1].action === "Kira cruza os braços." && lista[1].speech === "" && lista[1].same_scene === true && lista[2].id === "c3", JSON.stringify(lista.map((x) => [x.id, x.action, x.speech])));

// ── Mover arrastando: a ação do fim vai para o meio da conversa
await menu(1);
await p.getByRole("menuitem", { name: "Mover falas e ações" }).click();
const alca = (n) => p.locator("ol li").nth(n).getByRole("button");
const de = await alca(4).boundingBox();
const para = await p.locator("ol li").nth(2).boundingBox();
await p.mouse.move(de.x + de.width / 2, de.y + de.height / 2);
await p.mouse.down();
for (let k = 1; k <= 8; k++) await p.mouse.move(de.x + de.width / 2, de.y + de.height / 2 - ((de.y - para.y + 4) * k) / 8);
await p.mouse.up();
check("arrastar leva a ação para o meio", (await cartoes()).join(" / ") === "AÇÃO Natasha entra brava na sala. / NATASHA Eu não falei isso / AÇÃO Kira cruza os braços. / KIRA Falou sim! / NATASHA Para de inventar", (await cartoes()).join(" / "));
await p.getByRole("button", { name: "Pronto", exact: true }).click();
await p.getByRole("heading", { name: "1. INT. SALA – DIA" }).waitFor();
await p.waitForTimeout(300);
lista = await partes();
check("no banco: a ação abre uma parte e as falas seguem depois dela", lista[1].action === "Kira cruza os braços." && lista[1].speech === "Kira: Falou sim!\nNatasha: Para de inventar", JSON.stringify(lista.map((x) => [x.id, x.action, x.speech])));
check("na tela, a ação aparece entre as falas", (await p.getByLabel("O que acontece na cena 1").nth(1).inputValue()) === "Kira cruza os braços.");
await p.screenshot({ path: path.join(out, "rl-4-depois.png"), fullPage: true });

// ── Escrever a chamada
await p.getByRole("button", { name: "Escrever a chamada" }).click();
await p.waitForTimeout(400);
const chamada = p.locator("textarea:focus");
check("a chamada entra como cena nova no fim, com o cursor na fala", (await chamada.getAttribute("aria-label"))?.endsWith("na cena 3"), await chamada.getAttribute("aria-label"));
await chamada.fill("Link na bio.");
await chamada.blur();
await p.waitForTimeout(300);
lista = await partes();
check("gravada como chamada, e o aviso some", lista.at(-1).kind === "chamada" && !(await p.locator("body").innerText()).includes("Falta a chamada final"));
// ── Arrastar com o dedo (toque de verdade), e Cancelar não muda nada
await menu(1);
await p.getByRole("menuitem", { name: "Mover falas e ações" }).click();
const toque = await p.context().newCDPSession(p);
const d = await alca(4).boundingBox();
const alvo = await p.locator("ol li").nth(1).boundingBox();
const x = d.x + d.width / 2;
await toque.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y: d.y + d.height / 2 }] });
for (let k = 1; k <= 10; k++) await toque.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x, y: d.y + d.height / 2 - ((d.y - alvo.y + 4) * k) / 10 }] });
await toque.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
check("com o dedo, a última fala sobe para o segundo lugar", (await cartoes())[1] === "NATASHA Para de inventar", (await cartoes()).join(" / "));
await p.getByRole("button", { name: "Cancelar" }).click();
check("Cancelar deixa como estava", (await partes())[1].speech === "Kira: Falou sim!\nNatasha: Para de inventar");
check("sem erros", erros.length === 0, erros.join(" | "));
await b.close();
