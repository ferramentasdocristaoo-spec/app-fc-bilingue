// "Meu perfil" no Chrome (01/01/2027): 360, 390 e 1440 px, claro e escuro, 7 idiomas no celular. DADOS DE EXEMPLO.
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
    const r = el.getBoundingClientRect(); if (r.width < 1 || el.closest("svg, .sr-only, .fotoed-area, .fperfil")) continue;
    const nome = `"${(el.textContent || "").trim().slice(0, 30)}"`;
    if (r.right > innerWidth + 1 || r.left < -1) achados.add(`fora da tela ${nome}`);
    if ([...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(el).fontSize) < 16.9) achados.add(`letra ${getComputedStyle(el).fontSize} ${nome}`);
    if (el.matches("a, button, input:not([type=file]), label.ed-btn") && r.height < 47.5) achados.add(`toque ${r.height} ${nome}`);
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) achados.add("rolagem lateral");
  return [...achados];
}, raiz);
const browser = await chromium.launch({ channel: "chrome", headless: true });
const problemas = [], pesos = [], externos = new Set();
try {
  for (const [w, h, tam] of [[360, 740, "estreito"], [390, 844, "celular"], [1440, 900, "computador"]]) for (const tema of ["claro", "escuro"]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, locale: "pt-BR", isMobile: w < 500, hasTouch: w < 500 });
    await ctx.addInitScript((t) => { localStorage.setItem("fc-sermon-theme", t); }, tema === "claro" ? "light" : "dark");
    await ctx.route((u) => u.hostname !== "localhost", (r) => { externos.add(new URL(r.request().url()).hostname); return r.abort(); });
    const page = await ctx.newPage(); page.on("pageerror", (e) => problemas.push(`${tam} erro: ${e}`));
    const salvarTela = (nome) => page.screenshot({ path: path.join(PRINTS, `${tam}-${tema}-${nome}.png`) });
    const anotar = async (raiz, nome) => { for (const p of await conferir(page, raiz)) problemas.push(`${tam}-${tema} ${nome}: ${p}`); };
    const foto = async (nome) => {
      await page.waitForTimeout(350); await anotar(".massin", nome); await salvarTela(nome);
      // O <main> é quem rola: estica a janela para o print mostrar a tela inteira.
      const alto = await page.evaluate(() => { const m = document.querySelector("main"); return m ? m.scrollHeight + 220 : 0; });
      await page.setViewportSize({ width: w, height: Math.max(h, alto) }); await page.waitForTimeout(150);
      await salvarTela(`${nome}-inteira`); await page.setViewportSize({ width: w, height: h });
    };
    const caso = async (v) => { await page.getByLabel("Situação").selectOption(v); await page.waitForTimeout(900); };
    const topo = async (nome) => {
      const r = await page.evaluate(() => { const c = document.querySelector("header"), f = c?.querySelector(".topo-perfil"); return { rola: c.scrollWidth - c.clientWidth, direita: f ? f.getBoundingClientRect().right : 9999 }; });
      if (r.rola > 1 || r.direita > w + 1) problemas.push(`${tam} topo ${nome}: ${JSON.stringify(r)}`);
    };
    await page.goto(`http://localhost:${srv.address().port}/`);
    await page.getByLabel("Seu nome").waitFor(); await page.waitForTimeout(700); await topo("com foto"); await foto("1-com-foto");
    if (tam === "estreito") { await ctx.close(); continue; }
    if (w < 500) { await page.locator(".menu-toggle").click(); await page.locator(".msheet-admin").waitFor(); await page.waitForTimeout(600); await salvarTela("0-menu"); await page.locator(".msheet-admin").click(); await page.waitForTimeout(500); }
    await caso("sem-foto"); await page.getByText(/nome da sua compra/).waitFor(); await foto("2-sem-foto");
    await caso("trocando-foto"); await page.getByRole("dialog").waitFor(); await page.waitForTimeout(400); await salvarTela("3a-recorte");
    await page.getByLabel("Aproximar").fill("1.8");
    const area = await page.locator(".fotoed-area").boundingBox();
    await page.mouse.move(area.x + 150, area.y + 150); await page.mouse.down(); await page.mouse.move(area.x + 150, area.y + 190, { steps: 4 }); await page.mouse.up();
    await salvarTela("3b-recorte-perto"); await anotar(".fotoed", "recorte");
    await page.getByRole("button", { name: "Usar esta foto" }).click(); await page.getByText("Foto salva.").waitFor(); await foto("3c-foto-nova");
    const enviada = await page.evaluate(() => { const b = atob(window.fotoEnviada); return { kb: Math.round(b.length / 1024), exif: b.includes("Exif"), jpeg: b.charCodeAt(0) === 255 && b.charCodeAt(1) === 216, topo: !!document.querySelector(".topo-perfil img") }; });
    if (enviada.kb > 200 || enviada.exif || !enviada.jpeg || !enviada.topo) problemas.push(`foto enviada: ${JSON.stringify(enviada)}`);
    pesos.push(enviada.kb);
    await caso("mudando-nome"); await page.getByRole("button", { name: "Salvar nome" }).click(); await page.getByText("Nome salvo.").waitFor(); await foto("4-nome");
    await caso("sem-codigo"); await page.getByRole("button", { name: "Receber o código" }).click(); await page.getByLabel("Código de 6 números").fill("000000"); await page.getByRole("button", { name: "Confirmar" }).click();
    await page.getByText(/Código errado/).waitFor(); await foto("5-codigo");
    await caso("brasil"); await page.getByText("Mudar para 12 meses").waitFor(); await foto("6-brasil");
    await page.getByText("Mudar para 12 meses").click(); await page.getByText(/Conferindo o pagamento/).waitFor(); await foto("7-conferindo");
    await page.getByText("Pagamento confirmado. Seu plano já mudou.").waitFor({ timeout: 15000 }); await foto("8-mudou");
    for (const [v, texto] of [["brasil-antigo", /Quem troca o seu plano é a nossa equipe/], ["cancelado", /Não renova sozinho/], ["fora-mensal", /108/], ["fora-anual", /plan más largo/]]) { await caso(v); await page.getByText(texto).first().waitFor(); await foto(`9-${v}`); }
    if (w < 500 && tema === "claro") for (const l of ["en", "fr", "de", "it", "pt-PT"]) { await caso("com-foto"); await page.evaluate((x) => window.idiomaPrevia(x), l); await page.waitForTimeout(200); await topo(l); await foto(`idioma-${l}`); await caso("sem-foto"); }
    await caso("admin"); await page.getByRole("button", { name: "Remover foto" }).click(); await page.waitForTimeout(300); await salvarTela("10-admin"); await anotar(".adm-rc-perfil", "admin");
    await page.getByRole("button", { name: "Sim, remover" }).click(); await page.getByText("Foto removida.").waitFor();
    await ctx.close();
  }
} finally { await browser.close(); srv.close(); }
console.log(problemas.length ? problemas.join("\n") : "sem problemas");
console.log("fotos enviadas (KB):", pesos.join(", "));
console.log("pedidos externos barrados:", [...externos].join(", ") || "nenhum");
process.exit(problemas.length ? 1 : 0);
