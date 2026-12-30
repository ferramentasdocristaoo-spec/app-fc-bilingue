// "Minha assinatura" no Chrome (30/12/2026): 390×844 e 1440×900, claro e escuro, 7 idiomas no celular. DADOS DE EXEMPLO.
// Uso: npx vite build --config scripts/previa-assinatura/vite.config.ts --outDir /tmp/fc-massin/previa
//      node scripts/teste-minha-assinatura.mjs /tmp/fc-massin/previa <pasta-dos-prints>
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";

const DIST = path.resolve(process.argv[2]), PRINTS = path.resolve(process.argv[3]);
fs.mkdirSync(PRINTS, { recursive: true });
const TIPOS = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html", ".woff2": "font/woff2", ".png": "image/png", ".webp": "image/webp" };
const srv = http.createServer((q, r) => { let f = path.join(DIST, new URL(q.url, "http://x").pathname); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, "index.html"); r.writeHead(200, { "content-type": TIPOS[path.extname(f)] ?? "application/octet-stream" }); fs.createReadStream(f).pipe(r); }).listen(0);
await new Promise((ok) => srv.once("listening", ok));
const conferir = (page, raiz) => page.evaluate((sel) => {
  const achados = new Set();
  for (const el of document.querySelectorAll(`${sel} *`)) {
    const r = el.getBoundingClientRect(); if (r.width < 1 || el.closest("svg, .sr-only")) continue;
    const nome = `"${(el.textContent || "").trim().slice(0, 30)}"`;
    if (r.right > innerWidth + 1 || r.left < -1) achados.add(`fora da tela ${nome}`);
    if ([...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(el).fontSize) < 16.9) achados.add(`letra ${getComputedStyle(el).fontSize} ${nome}`);
    if (el.matches("a, button, input") && r.height < 47.5) achados.add(`toque ${r.height} ${nome}`);
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) achados.add("rolagem lateral");
  return [...achados];
}, raiz);
const browser = await chromium.launch({ channel: "chrome", headless: true });
const problemas = [], externos = new Set();
try {
  for (const [w, h, tam] of [[390, 844, "celular"], [1440, 900, "computador"]]) for (const tema of ["claro", "escuro"]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, locale: "pt-BR", isMobile: w < 500, hasTouch: w < 500 });
    await ctx.addInitScript((t) => { localStorage.setItem("fc-sermon-theme", t); }, tema === "claro" ? "light" : "dark");
    await ctx.route((u) => u.hostname !== "localhost", (r) => { externos.add(new URL(r.request().url()).hostname); return r.abort(); });
    const page = await ctx.newPage(); page.on("pageerror", (e) => problemas.push(`${tam} erro: ${e}`));
    const foto = async (nome) => {
      await page.waitForTimeout(350);
      for (const p of await conferir(page, ".massin")) problemas.push(`${tam}-${tema} ${nome}: ${p}`);
      // O <main> é quem rola: estica a janela para o print mostrar a tela inteira.
      const alto = await page.evaluate(() => { const m = document.querySelector("main"); return m ? m.scrollHeight + 220 : 0; });
      await page.screenshot({ path: path.join(PRINTS, `${tam}-${tema}-${nome}.png`) });
      await page.setViewportSize({ width: w, height: Math.max(h, alto) }); await page.waitForTimeout(150);
      await page.screenshot({ path: path.join(PRINTS, `${tam}-${tema}-${nome}-inteira.png`) }); await page.setViewportSize({ width: w, height: h });
    };
    const caso = (v) => page.getByLabel("Situação").selectOption(v);
    await page.goto(`http://localhost:${srv.address().port}/`);
    await page.getByText("Mudar para 12 meses").waitFor(); await foto("1-mensal");
    if (w < 500) { await page.locator(".menu-toggle").click(); await page.locator(".msheet-admin").waitFor(); await page.waitForTimeout(600); await page.screenshot({ path: path.join(PRINTS, `${tam}-${tema}-0-menu.png`) }); await page.locator(".msheet-admin").click(); await page.waitForTimeout(500); }
    await page.getByRole("button", { name: "Receber o código" }).click(); await page.getByLabel("Código de 6 números").fill("000000"); await page.getByRole("button", { name: "Confirmar" }).click();
    await page.getByText(/Código errado/).waitFor(); await foto("2-codigo");
    await page.getByLabel("Código de 6 números").fill("123456"); await page.getByRole("button", { name: "Confirmar" }).click();
    await page.getByText("Renova sozinho no cartão.").waitFor(); await foto("3-confirmado");
    await page.getByText("Mudar para 12 meses").click(); await page.getByText(/Conferindo o pagamento/).waitFor(); await foto("4-conferindo");
    await page.getByText("Pagamento confirmado. Seu plano já mudou.").waitFor({ timeout: 15000 }); await foto("5-mudou");
    await caso("fora"); await page.getByText(/moneda en la que ya pagas/).waitFor(); await foto("6-fora");
    await page.getByRole("button", { name: "Recibir el código" }).click(); await page.getByLabel(/Código de 6/).fill("123456"); await page.getByRole("button", { name: "Confirmar", exact: true }).click();
    await page.getByText(/108/).first().waitFor(); await foto("7-fora-precos");
    if (w < 500 && tema === "claro") for (const l of ["en", "fr", "de", "it", "pt-PT"]) { await caso("brasil"); await page.waitForTimeout(150); await page.evaluate((x) => window.idiomaPrevia(x), l); await foto(`idioma-${l}`); }
    await caso("financeiro"); await page.getByText("cancele a antiga no KawaiPay", { exact: true }).scrollIntoViewIfNeeded(); await page.waitForTimeout(300); await page.screenshot({ path: path.join(PRINTS, `${tam}-${tema}-8-financeiro.png`) });
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }
console.log(problemas.length ? problemas.join("\n") : "sem problemas"); console.log("pedidos externos barrados:", [...externos].join(", ") || "nenhum");
process.exit(problemas.length ? 1 : 0);
