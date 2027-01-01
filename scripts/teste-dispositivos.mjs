// Login com código, dispositivos, Planos e vencimento no Chrome: 360, 390 e 1440 px, claro e escuro, 7 idiomas. DADOS DE EXEMPLO.
// Uso: npx vite build --config scripts/previa-dispositivos/vite.config.ts --outDir /tmp/fc-disp/previa
//      node scripts/teste-dispositivos.mjs /tmp/fc-disp/previa <pasta-dos-prints>
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { chromium } from "playwright";

const DIST = path.resolve(process.argv[2]), PRINTS = path.resolve(process.argv[3]);
fs.mkdirSync(PRINTS, { recursive: true });
const TIPOS = { ".js": "application/javascript", ".css": "text/css", ".html": "text/html", ".woff2": "font/woff2", ".png": "image/png", ".webp": "image/webp" };
const srv = http.createServer((q, r) => { let f = path.join(DIST, new URL(q.url, "http://x").pathname); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, "index.html"); r.writeHead(200, { "content-type": TIPOS[path.extname(f)] ?? "application/octet-stream" }); fs.createReadStream(f).pipe(r); }).listen(0);
await new Promise((ok) => srv.once("listening", ok));
/** Letra mínima 15 (corpo 17), toque 48, nada cortado, contraste 7:1 com a cor de fundo de verdade. */
const conferir = (page, raiz, letra) => page.evaluate(([sel, minimo]) => {
  const achados = new Set();
  const cv = document.createElement("canvas").getContext("2d", { willReadFrequently: true }); cv.canvas.width = cv.canvas.height = 1;
  const rgba = (c) => { cv.clearRect(0, 0, 1, 1); cv.fillStyle = c; cv.fillRect(0, 0, 1, 1); const d = cv.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3] / 255]; };
  const fundo = (el) => { const camadas = []; for (let e = el; e; e = e.parentElement) { const c = rgba(getComputedStyle(e).backgroundColor); if (c[3] > 0) camadas.push(c); if (c[3] === 1) break; } let b = [255, 255, 255]; for (const c of camadas.reverse()) b = b.map((x, i) => x * (1 - c[3]) + c[i] * c[3]); return b; };
  const lum = (c) => { const [r, g, b] = c.map((x) => { x /= 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  for (const el of document.querySelectorAll(`${sel} *`)) {
    const r = el.getBoundingClientRect(), s = getComputedStyle(el); if (r.width < 1 || el.closest("svg, .sr-only, [aria-hidden=true].ed-orn, .fperfil, .flag, [class*=flag]")) continue;
    const nome = `"${(el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 34)}"`;
    if (r.right > innerWidth + 1 || r.left < -1) achados.add(`fora da tela ${nome}`);
    if (el.scrollWidth > el.clientWidth + 2 && s.overflowX !== "visible" && !el.matches("input")) achados.add(`texto cortado ${nome}`);
    if ([...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) {
      if (parseFloat(s.fontSize) < minimo) achados.add(`letra ${s.fontSize} ${nome}`);
      if (!el.closest(":disabled")) { const b = fundo(el), t = rgba(s.color), c = t.slice(0, 3).map((x, i) => x * t[3] + b[i] * (1 - t[3])); const [x, y] = [lum(c), lum(b)].sort((p, q) => q - p); const k = (x + .05) / (y + .05); if (k < 6.95) achados.add(`contraste ${k.toFixed(1)} ${nome}`); }
    }
    if (el.matches("a, button, label.entrada-alheio, input:not([type=file], [type=checkbox])") && r.height < 47.5) achados.add(`toque ${r.height} ${nome}`);
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) achados.add("rolagem lateral");
  return [...achados];
}, [raiz, letra]);

const browser = await chromium.launch({ channel: "chrome", headless: true });
const problemas = [], externos = new Set(); let prints = 0;
try {
  for (const [w, h, tam] of [[360, 740, "estreito"], [390, 844, "celular"], [1440, 900, "computador"]]) for (const tema of ["claro", "escuro"]) {
    if (tam === "estreito" && tema === "escuro") continue;
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, locale: "pt-BR", isMobile: w < 500, hasTouch: w < 500 });
    await ctx.addInitScript((t) => { localStorage.setItem("fc-sermon-theme", t); }, tema === "claro" ? "light" : "dark");
    await ctx.route((u) => u.hostname !== "localhost", (r) => { externos.add(new URL(r.request().url()).hostname); return r.abort(); });
    const page = await ctx.newPage(); page.on("pageerror", (e) => problemas.push(`${tam} erro: ${e}`));
    const foto = async (nome, raiz = ".massin", letra = 15.9) => {
      await page.waitForTimeout(300);
      for (const p of await conferir(page, raiz, letra)) problemas.push(`${tam}-${tema} ${nome}: ${p}`);
      // O <main> é quem rola: estica a janela para o print mostrar a tela inteira.
      const alto = await page.evaluate(() => Math.max(document.documentElement.scrollHeight, (document.querySelector(".h-dvh main")?.scrollHeight ?? 0) + 220));
      await page.setViewportSize({ width: w, height: Math.max(h, alto) }); await page.waitForTimeout(120);
      await page.screenshot({ path: path.join(PRINTS, `${tam}-${tema}-${nome}.png`) }); prints++; await page.setViewportSize({ width: w, height: h });
    };
    const cena = async (v) => { await page.getByLabel("Situação").selectOption(v); await page.waitForTimeout(700); };
    const pedir = async () => { await page.getByLabel("E-mail").fill("ana.exemplo@exemplo.com"); await page.getByRole("button", { name: "Entrar", exact: true }).click(); await page.getByLabel("Código de 6 números").waitFor(); };
    const digitar = async (c) => { await page.getByLabel("Código de 6 números").fill(c); await page.getByRole("button", { name: "Entrar", exact: true }).click(); };
    const espera = (t) => page.getByText(t).first().waitFor();
    await page.goto(`http://localhost:${srv.address().port}/?barra=1`);

    await pedir(); await foto("01-codigo"); await digitar("000000"); await espera(/Código errado/); await foto("02-codigo-errado");
    await digitar("123456"); await espera(/Você está dentro do app/);
    await cena("quarto"); await pedir(); await digitar("123456"); await espera("Você já está em 2 celulares ou tablets"); await foto("03-quarto");
    await page.getByRole("button", { name: /Desconectar e entrar aqui: Android/ }).click(); await page.getByRole("button", { name: /Toque de novo para confirmar/ }).click(); await espera(/Você está dentro do app/);
    await cena("computador"); await pedir(); await page.getByLabel(/Este computador não é meu/).check(); await foto("04-computador"); await digitar("123456"); await espera(/Você está dentro do app/);
    await cena("sem-email"); await pedir(); await espera(/Hoje não dá mais/); await foto("05-sem-email"); await digitar("123456"); await espera(/Você está dentro do app/);
    await cena("desconectado"); await espera(/foi desconectado da sua conta/); await foto("06-desconectado", ".pv-corpo", 13.9);
    await cena("bloqueado"); await espera(/foi bloqueado pelo dono/); await foto("07-bloqueado", ".pv-corpo", 13.9);
    await cena("ja-conectado"); await page.getByRole("link", { name: "Perfil", exact: true }).click(); await page.getByLabel("Seu nome").waitFor(); await page.getByRole("link", { name: "Meus dispositivos" }).click(); await page.getByRole("button", { name: "Receber o código" }).waitFor(); await foto("08-ja-conectado");
    await cena("aviso-app"); await page.locator(".faixa-aviso").waitFor(); await foto("09-faixa-foi-voce", ".faixa-aviso"); await page.locator(".faixa-aviso").click(); await espera("Entrou em"); await foto("10-dispositivos");
    await page.getByRole("button", { name: "Não fui eu" }).click(); await espera(/perdeu o acesso/); await foto("11-bloqueou"); await page.getByRole("button", { name: /^Desbloquear/ }).click(); await espera(/vai pedir o código/);
    await page.getByRole("button", { name: /^Desconectar: Windows/ }).click(); await page.getByRole("button", { name: /Toque de novo para desconectar: Windows/ }).click(); await espera("Pronto. Dispositivo desconectado.");
    await cena("aviso-link"); await page.getByRole("heading", { level: 1, name: "Foi você que entrou?" }).waitFor(); await foto("12-link"); await page.getByRole("button", { name: "Sim, fui eu" }).click(); await espera(/continua conectado/); await foto("13-link-sim");
    await cena("perfil"); await page.getByLabel("Seu nome").waitFor(); await foto("14-perfil");
    // Abas: endereço próprio e o voltar funcionando.
    await page.getByRole("link", { name: "Planos" }).click(); await espera("Próxima cobrança"); await page.getByRole("link", { name: "Meus dispositivos" }).click(); await espera("Celulares e tablets");
    await cena("plano-bonus"); await espera("12 meses + 27 dias de bônus"); await foto("15-plano-bonus"); await cena("plano-mensal"); await espera("Mudar para 12 meses"); await foto("16-plano-mensal"); await cena("plano-cancelado"); await page.getByRole("link", { name: "Renovar agora" }).waitFor(); await foto("17-plano-cancelado");
    for (const [v, t] of [["faixa-renova", /renova sozinho em/], ["faixa-termina", /termina em 3 dias/], ["faixa-neutra", /vence em/]]) { await cena(v); await espera(t); await foto(`18-${v}`, ".faixa-aviso"); }
    await cena("admin"); await page.getByRole("tab", { name: "Dispositivos" }).click(); await espera("Liberar uma entrada"); await foto("19-admin", ".adm-rc-disp", 14.9);
    await page.getByLabel("Motivo (fica registrado)").fill("O código não chegou"); await page.getByRole("button", { name: "Gerar código" }).click(); await espera("123456"); await foto("20-admin-codigo", ".adm-rc-disp", 14.9);
    if (w < 500 && tema === "claro") for (const l of ["en", "es", "fr", "de", "it", "pt-PT"]) {
      const idioma = async () => { await page.evaluate((x) => window.idiomaPrevia(x), l); await page.waitForTimeout(150); };
      for (const v of ["dispositivos", "plano-bonus", "plano-cancelado", "aviso-link", "faixa-termina"]) { await cena(v); await idioma(); if (tam === "estreito" && v !== "dispositivos" && l !== "de") { for (const p of await conferir(page, ".massin, .mperfil-abas, .faixa-aviso", 15.9)) problemas.push(`${tam} ${l} ${v}: ${p}`); } else await foto(`idioma-${l}-${v}`, v.startsWith("faixa") ? ".faixa-aviso" : ".massin, .mperfil-abas"); }
      const linhas = await page.evaluate(() => [...document.querySelectorAll(".mperfil-abas a")].map((a) => a.getBoundingClientRect().height)); if (linhas.some((x) => x > 56)) problemas.push(`${tam} ${l}: aba quebrou linha (${linhas})`);
      await cena("quarto"); await idioma(); await page.locator("#login-email").fill("ana.exemplo@exemplo.com"); await page.locator('button[type="submit"]').click(); await page.locator("#login-codigo").waitFor(); await foto(`idioma-${l}-codigo`); await page.locator("#login-codigo").fill("123456"); await page.locator('button[type="submit"]').click(); await page.locator("#login-cheio").waitFor(); await foto(`idioma-${l}-cheio`);
      await page.evaluate(() => window.idiomaPrevia("pt-BR"));
    }
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }
console.log(problemas.length ? [...new Set(problemas)].join("\n") : "sem problemas");
console.log(`${prints} prints; pedidos externos barrados:`, [...externos].join(", ") || "nenhum");
process.exit(problemas.length ? 1 : 0);
