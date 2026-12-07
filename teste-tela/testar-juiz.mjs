// A espera das ideias com o juiz: "Pensando nas ideias: N de 10", depois "Pensei em 10 ideias" e
// "Escolhendo as 5…", e no fim as 5 escolhidas. A resposta da IA é de mentira e chega aos poucos.
import path from "node:path";
import { APP, abrir, check, reset } from "./base-mock.mjs";

const out = process.argv[2];
await reset();
const { b, c, p, erros } = await abrir();

// O fetch de /api/ideias responde em linhas, com pausas, como a rota de verdade.
await c.addInitScript(() => {
  const real = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    if (!String(input).includes("/api/ideias")) return real(input, init);
    const enc = new TextEncoder();
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const ideia = (n) => ({ id: `j${n}`, round: 2, title: `Escolhida ${n}`, hook: `Gancho ${n}`, situation: `Situação ${n}`, payoff: `Final ${n}`, why: "", format_slug: null, chosen: false });
    const body = new ReadableStream({
      async start(ctrl) {
        const send = (o) => ctrl.enqueue(enc.encode(`${JSON.stringify(o)}\n`));
        for (let i = 1; i <= 10; i++) {
          await wait(250);
          send({ type: "progress", made: i, total: 10 });
        }
        send({ type: "judging", made: 10 });
        await wait(2500);
        send({ type: "done", ideas: [1, 2, 3, 4, 5].map(ideia) });
        ctrl.close();
      },
    });
    return new Response(body, { status: 200, headers: { "Content-Type": "application/x-ndjson" } });
  };
});

await p.goto(`${APP}/video/draft/ideia`, { waitUntil: "networkidle" });
await p.getByRole("button", { name: "Outras ideias" }).first().click();
await p.getByText(/Pensando nas ideias: \d+ de 10/).waitFor({ timeout: 5000 });
check("mostra quantas a IA já escreveu", true);
await p.getByText("Escolhendo as 5 que mais combinam com você").waitFor({ timeout: 6000 });
check("depois mostra que pensou em 10 e está escolhendo", (await p.getByText("Pensei em 10 ideias").count()) === 1);
await p.screenshot({ path: path.join(out, "juiz-1-escolhendo.png") });
await p.getByText("Escolhida 1", { exact: true }).waitFor({ timeout: 6000 });
check("no fim aparecem as 5 escolhidas", (await p.getByText(/^Escolhida \d$/).count()) === 5);
check("a espera some quando chegam", (await p.getByText("Escolhendo as 5 que mais combinam com você").count()) === 0);
await p.screenshot({ path: path.join(out, "juiz-2-escolhidas.png") });

const largura = await p.evaluate(() => document.documentElement.scrollWidth);
check("nada passa da largura do celular", largura <= 375, String(largura));
check("sem erros", erros.length === 0, erros.join(" | "));
await b.close();
