// Atualização do app (29/12/2026, Jafé), no Chrome de verdade, com o service worker de verdade.
// Compara a versão ANTIGA (a que está no ar) com a NOVA ao publicar outra versão por cima. Nada vai para a produção.
// Uso: node scripts/teste-atualizacao.mjs <dist-antiga> <dist-nova-1> <dist-nova-2>   (as novas: FC_VERSAO=v1 / v2 npx vite build --outDir …)
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";

const [ANTIGA, NOVA1, NOVA2] = process.argv.slice(2).map((p) => path.resolve(p));
const TIPOS = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png", ".woff2": "font/woff2" };
let raiz = ANTIGA;
const pedidos = [];
const srv = http.createServer((q, r) => { // imita o Pages: sem cache e com index.html para rota desconhecida
  const u = new URL(q.url, "http://x").pathname; pedidos.push(u);
  let f = path.join(raiz, u); if (u.endsWith("/") || !fs.existsSync(f)) f = path.join(raiz, "index.html");
  r.writeHead(200, { "content-type": TIPOS[path.extname(f)] ?? "application/octet-stream", "cache-control": "public, max-age=0, must-revalidate" }); fs.createReadStream(f).pipe(r);
}).listen(0);
await new Promise((ok) => srv.once("listening", ok));
const BASE = `http://localhost:${srv.address().port}`;
const browser = await chromium.launch({ channel: "chrome", headless: true });
const principal = (dist) => fs.readFileSync(path.join(dist, "index.html"), "utf8").match(/assets\/(index-[^"]+\.js)/)[1];
const rodando = (page) => page.evaluate(() => document.querySelector('script[src*="assets/index-"]').getAttribute("src").split("/").pop());
const abrir = async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: "pt-BR" });
  await ctx.route(/supabase\.co|frankfurter/, (r) => r.fulfill({ status: 200, contentType: "application/json", body: "[]", headers: { "access-control-allow-origin": "*" } }));
  const page = await ctx.newPage();
  return { ctx, page };
};
const instalar = async (page) => { await page.goto(BASE); await page.evaluate(() => navigator.serviceWorker.ready); await page.waitForFunction(() => !!navigator.serviceWorker.controller); await page.waitForTimeout(800); };
/** O iPhone "volta da memória": a página não recarrega, só avisa que ficou visível de novo. */
const irEVoltar = (page) => page.evaluate(async () => {
  for (const v of ["hidden", "visible"]) { Object.defineProperty(document, "visibilityState", { value: v, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); await new Promise((ok) => setTimeout(ok, 50)); }
});
const espera = (ms) => new Promise((ok) => setTimeout(ok, ms));
/** Passa o intervalo mínimo entre duas procuras sem esperar 20 s de verdade. */
const adiantarRelogio = (page) => page.evaluate(() => { const o = Date.now; Date.now = () => o() + 60_000; });

try {
  { // 1) A versão que está no ar
    raiz = ANTIGA; const { ctx, page } = await abrir(); await instalar(page);
    raiz = NOVA1; pedidos.length = 0;
    await irEVoltar(page); await espera(5000);
    assert.ok(!pedidos.includes("/sw.js"), "antiga: voltar para a tela não procura versão");
    assert.equal(await rodando(page), principal(ANTIGA));
    console.log("CAUSA  versão no ar: voltar ao app NÃO procura versão nova (0 pedidos ao servidor)");
    await page.reload(); await page.waitForTimeout(4000);
    assert.equal(await rodando(page), principal(ANTIGA), "antiga: a 1ª abertura completa ainda mostra a velha");
    console.log("CAUSA  versão no ar: a 1ª abertura completa ainda mostra a tela velha (baixa a nova por trás)");
    await page.reload(); await page.waitForTimeout(1000);
    assert.equal(await rodando(page), principal(NOVA1));
    console.log("SAÍDA  a 2ª abertura completa já mostra a nova (é o passo único do dono)");
    await ctx.close();
  }
  { // 2) A nova, parada na tela de entrada: troca sozinha ao voltar
    raiz = NOVA1; const { ctx, page } = await abrir(); await instalar(page);
    raiz = NOVA2; await adiantarRelogio(page);
    await irEVoltar(page);
    await page.waitForFunction((n) => document.querySelector('script[src*="assets/index-"]')?.getAttribute("src").endsWith(n), principal(NOVA2), { timeout: 20000 });
    console.log("ok     nova: ao voltar para a tela, procura e troca sozinha, sem ninguém tocar");
    let recargas = 0; page.on("framenavigated", () => recargas++); await espera(5000);
    assert.equal(recargas, 0, "sem ciclo de recargas");
    console.log("ok     nova: recarrega uma vez só");
    await ctx.close();
  }
  { // 3) A nova, com texto digitado: não perde nada, avisa, e o toque atualiza
    raiz = NOVA1; const { ctx, page } = await abrir(); await instalar(page);
    await page.locator("input").first().fill("texto que não pode sumir");
    raiz = NOVA2; await adiantarRelogio(page); await irEVoltar(page);
    const aviso = page.getByRole("button", { name: "Nova versão: atualizar" });
    await aviso.waitFor({ timeout: 20000 });
    assert.equal(await page.locator("input").first().inputValue(), "texto que não pode sumir");
    assert.equal(await rodando(page), principal(NOVA1));
    // Os arquivos da versão em uso continuam guardados enquanto a nova espera.
    assert.ok(await page.evaluate(async (n) => !!(await caches.match(`/assets/${n}`, { ignoreSearch: true })), principal(NOVA1)), "a versão em uso continua no cache");
    if (process.env.PRINT) await page.screenshot({ path: process.env.PRINT });
    console.log("ok     nova: com texto digitado não recarrega, mostra o aviso e mantém a versão em uso inteira");
    await aviso.click();
    await page.waitForFunction((n) => document.querySelector('script[src*="assets/index-"]')?.getAttribute("src").endsWith(n), principal(NOVA2), { timeout: 15000 });
    console.log("ok     nova: tocar no aviso atualiza");
    // Sem internet: o app abre pelo que está guardado, e o push continua no mesmo service worker.
    await ctx.setOffline(true); await page.reload(); await page.locator("input").first().waitFor();
    assert.equal(await rodando(page), principal(NOVA2));
    const regs = await page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).map((r) => [new URL(r.scope).pathname, new URL(r.active.scriptURL).pathname]));
    assert.deepEqual(regs, [["/", "/sw.js"]]);
    console.log("ok     sem internet abre a versão nova; um só service worker (/sw.js, o mesmo do push)");
    await ctx.close();
  }
  { // 4) Duas abas: a parada não troca por baixo da que está em uso; e, se um pedaço sumir, aparece "Atualizar" e não tela branca
    raiz = NOVA1; const { ctx, page } = await abrir(); await instalar(page);
    await page.locator("input").first().fill("rascunho na aba A");
    raiz = NOVA2; const outra = await ctx.newPage(); await outra.goto(BASE);
    await outra.getByRole("button", { name: "Nova versão: atualizar" }).waitFor({ timeout: 20000 });
    await espera(2000);
    assert.equal(await rodando(page), principal(NOVA1)); assert.equal(await rodando(outra), principal(NOVA1));
    assert.equal(await page.locator("input").first().inputValue(), "rascunho na aba A");
    console.log("ok     duas abas: a parada espera, a que tem texto não perde nada");
    await outra.getByRole("button", { name: "Nova versão: atualizar" }).click();
    await outra.waitForFunction((n) => document.querySelector('script[src*="assets/index-"]')?.getAttribute("src").endsWith(n), principal(NOVA2), { timeout: 15000 });
    await espera(1000);
    assert.equal(await page.locator("input").first().inputValue(), "rascunho na aba A");
    await page.evaluate(() => { history.pushState({}, "", "/fc-control-panel"); dispatchEvent(new PopStateEvent("popstate")); });
    await page.getByText("Esta tela não abriu. Atualize o app para continuar.").waitFor({ timeout: 10000 });
    await page.getByRole("button", { name: "Atualizar", exact: true }).click();
    await page.getByText("Acesso só para a equipe").waitFor({ timeout: 15000 });
    console.log("ok     pedaço que saiu do ar: mostra \"Atualizar\" (nunca tela branca) e o toque resolve");
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }
