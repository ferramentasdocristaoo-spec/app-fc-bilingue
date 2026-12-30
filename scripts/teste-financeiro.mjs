// Financeiro do Admin (29/12/2026, Jafé): percorre a tela no Chrome em 390×844 e 1440×900, claro e escuro, confere
// legibilidade e tira os prints. DADOS DE EXEMPLO; banco simulado (scripts/previa-financeiro). Cotação fixa para o teste.
// Uso: npx vite build --config scripts/previa-financeiro/vite.config.ts --outDir /tmp/fc-fin/previa
//      node scripts/teste-financeiro.mjs /tmp/fc-fin/previa <pasta-dos-prints>
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";

const DIST = path.resolve(process.argv[2]), PRINTS = path.resolve(process.argv[3]);
fs.mkdirSync(PRINTS, { recursive: true });
const TIPOS = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html", ".woff2": "font/woff2", ".png": "image/png" };
const srv = http.createServer((q, r) => { let f = path.join(DIST, new URL(q.url, "http://x").pathname); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, "index.html"); r.writeHead(200, { "content-type": TIPOS[path.extname(f)] ?? "application/octet-stream" }); fs.createReadStream(f).pipe(r); }).listen(0);
await new Promise((ok) => srv.once("listening", ok));
const BASE = `http://localhost:${srv.address().port}/`;

/** Texto < 15 px (14 no eixo e na barra), toque < 48 px (47,5 com arredondamento) e qualquer coisa passando da borda. */
const conferir = (page) => page.evaluate(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(), s = getComputedStyle(el); return r.width > 1 && r.height > 1 && s.visibility !== "hidden" && s.display !== "none"; };
  const achados = new Set();
  for (const el of document.querySelectorAll(".adm-main *")) {
    if (!vis(el) || el.closest(".adm-wm, svg, option, thead")) continue;
    const r = el.getBoundingClientRect();
    const nome = `${el.tagName}.${String(el.className).slice(0, 30)} "${(el.textContent || "").trim().slice(0, 28)}"`;
    if (r.right > innerWidth + 1 || r.left < -1) achados.add(`fora da tela: ${nome}`);
    if ([...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) {
      const px = parseFloat(getComputedStyle(el).fontSize);
      if (px < (el.closest(".adm-fin-plot, .adm-rc-eixo, .adm-pill") ? 13.9 : 14.9)) achados.add(`letra ${px}px: ${nome}`);
      if (el.scrollWidth > el.clientWidth + 2 && getComputedStyle(el).display !== "inline") achados.add(`texto cortado: ${nome}`);
    }
  }
  for (const el of document.querySelectorAll(".adm-main :is(button, a[href], select, summary, input:not([type=checkbox]):not([type=radio]), .adm-fin-check)")) {
    if (vis(el) && el.getBoundingClientRect().height < 47.5) achados.add(`toque ${Math.round(el.getBoundingClientRect().height)}px: "${(el.textContent || el.getAttribute("aria-label") || el.tagName).trim().slice(0, 28)}"`);
  }
  for (const el of document.querySelectorAll(".adm-bnav-tab span:last-child")) if (vis(el) && el.scrollWidth > el.clientWidth) achados.add(`barra cortada: ${el.textContent}`);
  if (document.documentElement.scrollWidth > innerWidth + 1) achados.add("rolagem lateral");
  return [...achados];
});

const browser = await chromium.launch({ channel: "chrome", headless: true });
const problemas = [];
try {
  for (const [w, h, tam] of [[390, 844, "celular"], [1440, 900, "computador"]]) for (const tema of ["claro", "escuro"]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, locale: "pt-BR", timezoneId: "America/Sao_Paulo", isMobile: w < 500, hasTouch: w < 500 });
    await ctx.addInitScript((t) => localStorage.setItem("fc-sermon-theme", t), tema === "claro" ? "light" : "dark");
    await ctx.route(/frankfurter/, (r) => r.fulfill({ contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify({ date: "2026-12-29", rates: { BRL: 6.0564, GBP: 0.83415, USD: 1.0662 } }) }));
    const page = await ctx.newPage();
    const erros = []; page.on("pageerror", (e) => erros.push(String(e)));
    let n = 0;
    const foto = async (nome, inteira = true) => {
      await page.waitForTimeout(350);
      for (const p of await conferir(page)) problemas.push(`${tam}-${tema} ${nome}: ${p}`);
      const f = path.join(PRINTS, `${tam}-${tema}-${++n}-${nome}`);
      await page.screenshot({ path: `${f}.png` });
      if (inteira) {
        const st = await page.addStyleTag({ content: ".adm-bnav{display:none!important}.adm-top{position:absolute!important;left:0;right:0}@media(max-width:1023px){.adm-shell{padding-top:64px!important}}.adm-side{position:absolute!important}[data-sonner-toaster]{display:none!important}.adm-main{padding-bottom:24px!important}" });
        await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: `${f}-inteira.png`, fullPage: true }); await st.evaluate((e) => e.remove());
      }
    };
    const menu = (r) => (w < 500 ? page.locator(".adm-fin-nav") : page.locator(".adm-side")).getByRole("button", { name: r, exact: true }).click();
    await page.goto(BASE); await page.addStyleTag({ content: "[data-sonner-toaster]{display:none!important}" }); await page.getByText("Quem precisa de atenção").waitFor();
    await foto("financeiro");
    // Tocar no valor mostra quem compõe a previsão.
    await page.getByText("Renova sozinho", { exact: true }).click(); await page.getByRole("button", { name: "Abrir a ficha de Cliente Exemplo 2", exact: true }).first().waitFor();
    await page.getByRole("heading", { name: /Mês que vem/ }).scrollIntoViewIfNeeded(); await foto("quem-compoe", false);
    await page.getByText("Renova sozinho", { exact: true }).click();
    const jan = page.locator(".adm-fin-col").nth(7); await jan.scrollIntoViewIfNeeded(); await jan.click(); assert.match(await page.locator(".adm-fin-graf figcaption").innerText(), /Previsto: ≈\sR\$/);
    await foto("grafico-mes-tocado", false);
    await page.getByText("Mais números").click(); await page.getByText("Receita mensal recorrente").waitFor(); await foto("mais-numeros");
    await menu("Gastos"); await page.getByText("Gastou no mês").waitFor(); await foto("gastos");
    await page.getByRole("button", { name: "Lançar gasto" }).click();
    await page.getByLabel("Valor").fill("350,00"); await page.getByLabel("Observação (opcional)").fill("Teste de anúncio"); await foto("lancar-gasto");
    await page.getByRole("button", { name: "Salvar" }).click(); await page.getByText("Teste de anúncio").waitFor();
    await page.getByRole("button", { name: /Editar Ferramenta de R\$ 59,90/ }).click(); await page.getByText("Parar ou apagar").click(); await foto("editar-todo-mes");
    await page.getByRole("button", { name: /^Parar a partir/ }).click(); await page.getByText(/todo mês até/).waitFor();
    await menu("Clientes"); await page.getByText("Ana Exemplo").waitFor(); await foto("clientes", false);
    await page.getByRole("button", { name: "Inadimplentes", exact: true }).click(); await page.getByText("Elisa Amostra").waitFor(); await foto("inadimplentes", false);
    await menu("Faturas"); await page.getByText("Exportar CSV").waitFor(); await foto("faturas", false);
    await menu("Uso"); await page.getByText("Oficina de Sermões").waitFor(); await foto("uso", false);
    if (w < 500) { await page.getByRole("button", { name: "Mais", exact: true }).click(); await page.locator(".adm-sheet").getByText("Atualizar agora").waitFor(); await foto("mais-versao", false); }
    // Endereço antigo continua abrindo.
    await page.goto(`${BASE}?x=1#receita-inadimplentes`); await page.getByText("Com pagamento atrasado").waitFor();
    await page.goto(`${BASE}?x=2#receita-cliente`); await page.getByText("Escolha uma pessoa").waitFor();
    assert.deepEqual(erros, []);
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }
if (problemas.length) { console.log([...new Set(problemas)].join("\n")); process.exitCode = 1; } else console.log("ok  tudo cabe na tela, letra ≥ 15 px (14 no eixo), toque ≥ 48 px, sem erro de página");
