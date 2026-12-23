// Teste no Chrome do passo a passo de primeiro acesso (23/12/2026, Aoliabe).
// Supabase simulado (page.route): nada vai para a produção.
// Uso:
//   VITE_SUPABASE_URL=https://rwyyggtsjbwnwzsnlkgy.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=teste npx vite build --outDir /tmp/fc-tour-dist
//   npx vite preview --outDir /tmp/fc-tour-dist --port 3192 &
//   node scripts/teste-tour.mjs [http://localhost:3192] [pasta-dos-prints]
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, devices } from "playwright";

const BASE = process.argv[2] || "http://localhost:3192";
const PRINTS = process.argv[3] || path.resolve("prints/tour");
fs.mkdirSync(PRINTS, { recursive: true });
const resultados = [];
const ok = (m) => { resultados.push(m); console.log(`ok  ${m}`); };

const simular = (page) => page.route(/\.supabase\.co\//, async (route) => {
  const req = route.request();
  const url = new URL(req.url());
  const json = (b) => route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(b) });
  if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } });
  if (url.pathname.endsWith("/rpc/app_access_info")) return json({ status: "ok", plan: null, idiomas_liberados: false });
  if (url.pathname.endsWith("/rpc/app_access_status")) return json("ok");
  if (url.pathname.endsWith("/rpc/session_admin_email") || url.pathname.endsWith("/rpc/is_session_admin")) return json(null);
  return json(url.pathname.includes("/functions/v1/") ? {} : []);
});

/** Medidas do cartão: menor letra, menor toque, contraste do texto, cartão dentro da tela e fora do recorte. */
const medir = (page) => page.evaluate(() => {
  const lum = (rgb) => {
    const [r, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map(Number).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contraste = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const cartao = document.querySelector(".tour-cartao");
  const fundo = getComputedStyle(cartao).backgroundColor;
  let menorLetra = 99, menorToque = 999, menorContraste = 99;
  cartao.querySelectorAll("*").forEach((el) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (r.width < 2 || el.classList.contains("sr-only")) return; // texto só para leitor de tela não conta
    const temTexto = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (temTexto) {
      menorLetra = Math.min(menorLetra, parseFloat(cs.fontSize));
      const bg = cs.backgroundColor.includes("rgba(0, 0, 0, 0)") || cs.backgroundColor === "transparent" ? fundo : cs.backgroundColor;
      menorContraste = Math.min(menorContraste, contraste(cs.color, bg));
    }
    if (el.tagName === "BUTTON") menorToque = Math.min(menorToque, r.height, r.width);
  });
  const c = cartao.getBoundingClientRect();
  const rec = document.querySelector(".tour-recorte")?.getBoundingClientRect();
  const sobrepoe = rec ? !(c.bottom <= rec.top || c.top >= rec.bottom || c.right <= rec.left || c.left >= rec.right) : false;
  const botoes = [...cartao.querySelectorAll(".tour-botoes button")].every((b) => { const r = b.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.bottom <= c.bottom + 1; });
  return {
    botoes,
    menorLetra, menorToque: Math.round(menorToque), menorContraste: Math.round(menorContraste * 10) / 10,
    dentro: c.top >= 0 && c.left >= 0 && c.bottom <= innerHeight && c.right <= innerWidth,
    temRecorte: !!rec, sobrepoe,
    titulo: cartao.querySelector(".tour-titulo").textContent,
    contagem: cartao.querySelector(".tour-contagem").textContent,
  };
});

/** Espera a rolagem suave e o recorte (transição de 0,25 s) pararem antes de medir. */
async function esperarParar(page) {
  let antes = "";
  for (let k = 0; k < 30; k++) {
    await page.waitForTimeout(150);
    const agora = await page.evaluate(() => {
      const r = document.querySelector(".tour-recorte")?.getBoundingClientRect();
      const c = document.querySelector(".tour-cartao")?.getBoundingClientRect();
      return JSON.stringify([r && [r.top, r.left, r.width, r.height].map(Math.round), c && [c.top, c.left, c.height].map(Math.round)]);
    });
    if (agora === antes) return;
    antes = agora;
  }
}

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (const tela of [
    { nome: "390", ctx: { ...devices["iPhone 12"], viewport: { width: 390, height: 844 } } },
    { nome: "1280", ctx: { viewport: { width: 1280, height: 800 } } },
  ]) {
    for (const tema of ["dark", "light"]) {
      const ctx = await browser.newContext({ ...tela.ctx, locale: "pt-BR" });
      await ctx.addInitScript((tema) => {
        if (sessionStorage.getItem("preparado")) return;
        sessionStorage.setItem("preparado", "1");
        localStorage.setItem("fc-sermon-auth-email", "cliente@teste.fc");
        localStorage.setItem("fc-idioma-manual", "pt-BR");
        localStorage.setItem("i18nextLng", "pt-BR");
        localStorage.setItem("fc-sermon-theme", tema);
        localStorage.setItem("fc-push-convite", JSON.stringify({ adiado: 99, vezes: 99 }));
      }, tema);
      const page = await ctx.newPage();
      const erros = [];
      page.on("pageerror", (e) => erros.push(String(e)));
      await simular(page);
      await page.goto(BASE + "/");
      const dialog = page.getByRole("dialog");
      await dialog.waitFor({ timeout: 10000 });
      const total = Number((await page.locator(".tour-contagem").textContent()).match(/de (\d+)/)[1]);
      for (let n = 1; n <= total; n++) {
        await esperarParar(page); // rolagem suave + recorte acompanhando
        const m = await medir(page);
        assert.equal(m.contagem, `Passo ${n} de ${total}`);
        assert.ok(m.menorLetra >= 17, `${tela.nome}/${tema} passo ${n}: letra ${m.menorLetra}px`);
        assert.ok(m.menorToque >= 48, `${tela.nome}/${tema} passo ${n}: toque ${m.menorToque}px`);
        assert.ok(m.menorContraste >= 7, `${tela.nome}/${tema} passo ${n}: contraste ${m.menorContraste}`);
        assert.ok(m.dentro, `${tela.nome}/${tema} passo ${n}: cartão fora da tela`);
        assert.ok(!m.sobrepoe, `${tela.nome}/${tema} passo ${n}: cartão cobre o destaque`);
        assert.ok(m.botoes, `${tela.nome}/${tema} passo ${n}: botões fora de vista`);
        ok(`${tela.nome} ${tema} · passo ${n}/${total} "${m.titulo}" · recorte ${m.temRecorte ? "sim" : "centro"} · letra ≥ ${m.menorLetra}px · toque ≥ ${m.menorToque}px · contraste ≥ ${m.menorContraste}:1`);
        if (tema === "dark") await page.screenshot({ path: path.join(PRINTS, `${tela.nome}-passo-${n}.png`) });
        else if (n === 1) await page.screenshot({ path: path.join(PRINTS, `${tela.nome}-claro-passo-1.png`) });
        await page.getByRole("button", { name: n === total ? "Começar" : "Próximo" }).click();
      }
      await dialog.waitFor({ state: "detached" });
      await page.reload();
      await page.waitForTimeout(1500);
      assert.equal(await page.getByRole("dialog").count(), 0, "abriu de novo depois de visto");
      ok(`${tela.nome} ${tema} · não abre de novo depois de visto`);

      if (tema === "dark") {
        // Reabrir pelo Menu (celular) ou pelos Ajustes do Dock (computador), saindo de outra página.
        await page.goto(BASE + "/biblia");
        await page.waitForTimeout(800);
        if (tela.nome === "390") {
          await page.locator('.bnav [data-tour="menu"]').click();
          const botao = page.getByRole("button", { name: "Como usar o app" });
          await botao.scrollIntoViewIfNeeded();
          await page.waitForTimeout(500);
          await page.screenshot({ path: path.join(PRINTS, `${tela.nome}-menu-como-usar.png`) });
          await botao.click();
        } else {
          await page.locator('.dock [data-tour="settings"] button').click();
          await page.waitForTimeout(400);
          await page.screenshot({ path: path.join(PRINTS, `${tela.nome}-menu-como-usar.png`) });
          await page.getByRole("button", { name: "Como usar o app" }).click();
        }
        await page.getByRole("dialog", { name: "Sua semana em 3 etapas" }).waitFor({ timeout: 5000 });
        assert.equal(new URL(page.url()).pathname, "/");
        ok(`${tela.nome} · "Como usar o app" reabre o passo a passo na Início`);
        await page.keyboard.press("Escape");
        await page.getByRole("dialog").waitFor({ state: "detached" });
        ok(`${tela.nome} · Escape fecha`);
      }
      assert.deepEqual(erros, [], "erros na página");
      await ctx.close();
    }
  }
  // Estresse: alemão + letra extra grande no iPhone em pé e deitado (texto mais longo e menos altura).
  for (const extra of [
    { nome: "390-de-xlarge", ctx: { ...devices["iPhone 12"], viewport: { width: 390, height: 844 } } },
    { nome: "844x390-de-xlarge", ctx: { ...devices["iPhone 12 landscape"], viewport: { width: 844, height: 390 } } },
  ]) {
    const ctx = await browser.newContext({ ...extra.ctx, locale: "de-DE" });
    await ctx.addInitScript(() => {
      if (sessionStorage.getItem("preparado")) return;
      sessionStorage.setItem("preparado", "1");
      localStorage.setItem("fc-sermon-auth-email", "cliente@teste.fc");
      localStorage.setItem("fc-idioma-manual", "de");
      localStorage.setItem("i18nextLng", "de");
      localStorage.setItem("fc-font-size", "xlarge");
      localStorage.setItem("fc-push-convite", JSON.stringify({ adiado: 99, vezes: 99 }));
    });
    const page = await ctx.newPage();
    await simular(page);
    await page.goto(BASE + "/");
    await page.getByRole("dialog").waitFor({ timeout: 10000 });
    const total = Number((await page.locator(".tour-contagem").textContent()).match(/von (\d+)/)[1]);
    for (let n = 1; n <= total; n++) {
      await esperarParar(page);
      const m = await medir(page);
      assert.ok(m.dentro && m.botoes && !m.sobrepoe && m.menorLetra >= 17 && m.menorToque >= 48, `${extra.nome} passo ${n}: ${JSON.stringify(m)}`);
      ok(`${extra.nome} · passo ${n}/${total} "${m.titulo}" · cartão na tela, botões à vista, letra ≥ ${m.menorLetra}px`);
      await page.screenshot({ path: path.join(PRINTS, `extra-${extra.nome}-passo-${n}.png`) });
      await page.getByRole("button", { name: n === total ? "Los geht's" : "Weiter" }).click();
    }
    await ctx.close();
  }
} finally {
  await browser.close();
}
fs.writeFileSync(path.join(PRINTS, "resultado.txt"), resultados.join("\n") + "\n");
console.log(`\n${resultados.length} conferências ok`);
