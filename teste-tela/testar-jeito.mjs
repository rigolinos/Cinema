// "Seu jeito" no Perfil: humor, tom, público e assuntos delicados. Supabase de mentira; o perfil fica em memória do teste.
import path from "node:path";
import { APP, abrir, check, reset } from "./base-mock.mjs";

const out = process.argv[2];
await reset();
const { b, p, erros } = await abrir();

let perfil = { display_name: "Lia", niche: "Confeitaria caseira", platforms: ["reels"], humor_styles: ["ironia"], tone: "leve", audience: null, politics_ok: false, religion_ok: false, avoid_topics: null };
let salvo = null;
const json = (route, body, status = 200) => route.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
await p.route("**/rest/v1/creator_profiles*", async (route) => {
  const req = route.request();
  if (req.method() === "POST") {
    salvo = req.postDataJSON();
    perfil = { ...perfil, ...salvo };
    return json(route, [perfil], 201);
  }
  return json(route, String(req.headers().accept).includes("vnd.pgrst.object") ? perfil : [perfil]);
});

await p.goto(`${APP}/perfil`, { waitUntil: "networkidle" });
const abrirJeito = p.getByRole("button", { name: /^Seu jeito/ });
await abrirJeito.waitFor();
check("começa fechado, com o resumo do que está escolhido", (await abrirJeito.getAttribute("aria-expanded")) === "false" && (await abrirJeito.innerText()).includes("Ironia · Leve") && (await p.getByText("Que humor combina com você").count()) === 0);
await p.screenshot({ path: path.join(out, "jeito-0-fechado.png"), fullPage: true });
await abrirJeito.click();
await p.getByText("Que humor combina com você").waitFor();
const pressed = async (name) => (await p.getByRole("button", { name, exact: true }).first().getAttribute("aria-pressed")) === "true";
check("abre com o humor e o tom que estavam salvos", (await pressed("Ironia")) && (await pressed("Leve")) && !(await pressed("Absurdo")));
check("política e religião começam em Evitar", (await p.getByRole("group", { name: "Política" }).getByRole("button", { name: "Evitar" }).getAttribute("aria-pressed")) === "true");

await p.getByRole("button", { name: "Absurdo", exact: true }).click();
await p.getByRole("button", { name: "Ironia", exact: true }).click();
await p.getByRole("button", { name: "Direto", exact: true }).click();
await p.getByLabel("Pra quem você fala").fill("Mães que trabalham fora");
await p.getByRole("group", { name: "Política" }).getByRole("button", { name: "Pode" }).click();
await p.getByLabel("Outros assuntos para evitar").fill("Dieta, corpo");
await p.screenshot({ path: path.join(out, "jeito-1-perfil.png"), fullPage: true });

await p.getByRole("button", { name: "Salvar", exact: true }).click();
await p.getByText("Salvo. Vou usar isso nas próximas ideias.").waitFor();
check(
  "salva o jeito junto com o perfil",
  salvo && JSON.stringify(salvo.humor_styles) === '["absurdo"]' && salvo.tone === "direto" && salvo.audience === "Mães que trabalham fora" && salvo.politics_ok === true && salvo.religion_ok === false && salvo.avoid_topics === "Dieta, corpo" && salvo.niche === "Confeitaria caseira",
  JSON.stringify(salvo),
);

await p.getByRole("button", { name: "Direto", exact: true }).click();
await abrirJeito.click();
check("fechado de novo, o resumo mostra a escolha nova", (await abrirJeito.innerText()).includes("Absurdo · para Mães que trabalham fora · pode política"), await abrirJeito.innerText());
await p.getByRole("button", { name: "Salvar", exact: true }).click();
await p.getByText("Salvo. Vou usar isso nas próximas ideias.").waitFor();
check("tocar de novo no tom tira a escolha, e salva mesmo com a seção fechada", salvo.tone === null && JSON.stringify(salvo.humor_styles) === '["absurdo"]', JSON.stringify(salvo));

const largura = await p.evaluate(() => document.documentElement.scrollWidth);
check("nada passa da largura do celular", largura <= 375, String(largura));
check("sem erros", erros.length === 0, erros.join(" | "));
await b.close();
