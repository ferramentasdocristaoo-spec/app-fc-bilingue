// Teste no Chrome dos idiomas avulsos (24/12/2026, Jafé): plano brasileiro com Inglês comprado; bandeiras com
// cadeado abrem "Liberar este idioma" com o checkout certo; legibilidade (texto ≥ 17 px, toque ≥ 48 px).
// Supabase simulado (page.route): nada vai para a produção. Nenhum checkout é aberto (só confere os links).
// Uso:
//   VITE_SUPABASE_URL=https://rwyyggtsjbwnwzsnlkgy.supabase.co VITE_SUPABASE_PUBLISHABLE_KEY=teste npx vite build --outDir /tmp/fc-idiomas-dist
//   npx vite preview --outDir /tmp/fc-idiomas-dist --port 3193 &
//   node scripts/teste-idiomas.mjs [http://localhost:3193] [pasta-dos-prints]
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium, devices } from "playwright";

const BASE = process.argv[2] || "http://localhost:3193";
const PRINTS = process.argv[3] || path.resolve("prints/idiomas");
fs.mkdirSync(PRINTS, { recursive: true });
const EMAIL = "ana@teste.fc";
const ok = (m) => console.log(`ok  ${m}`);

let extras = ["en"];
const simular = (page) => page.route(/\.supabase\.co\//, async (route) => {
  const req = route.request();
  const url = new URL(req.url());
  const json = (b) => route.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(b) });
  if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } });
  if (url.pathname.endsWith("/rpc/app_access_info")) return json({ status: "ok", plan: "br_mensal", expires_at: "2027-12-01T00:00:00Z", idiomas_liberados: false, idiomas_extras: extras });
  if (url.pathname.endsWith("/rpc/app_access_status")) return json("ok");
  if (url.pathname.endsWith("/rpc/session_admin_email") || url.pathname.endsWith("/rpc/is_session_admin")) return json(null);
  return json(url.pathname.includes("/functions/v1/") ? {} : []);
});

/** Menor letra, menor alvo de toque e menor contraste dentro da janela. */
const medir = (page) => page.evaluate(() => {
  const lum = (rgb) => {
    const [r, g, b] = rgb.match(/[\d.]+/g).slice(0, 3).map(Number).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const contraste = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };
  const janela = document.querySelector('[data-testid="liberar-idioma"]');
  const fundoDe = (el) => { for (let e = el; e; e = e.parentElement) { const c = getComputedStyle(e).backgroundColor; if (!/rgba\(0, 0, 0, 0\)|transparent/.test(c)) return c; } return "rgb(255,255,255)"; };
  let menorLetra = 99, menorToque = 999, menorContraste = 99;
  janela.querySelectorAll("*").forEach((el) => {
    const cs = getComputedStyle(el);
    const r = el.getBoundingClientRect();
    if (r.width < 2 || el.classList.contains("sr-only")) return;
    const temTexto = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
    if (temTexto) {
      menorLetra = Math.min(menorLetra, parseFloat(cs.fontSize));
      menorContraste = Math.min(menorContraste, contraste(cs.color, fundoDe(el)));
    }
    if (el.tagName === "A" || el.tagName === "BUTTON") menorToque = Math.min(menorToque, r.height, r.width);
  });
  const j = janela.getBoundingClientRect();
  return {
    menorLetra, menorToque: Math.round(menorToque), menorContraste: Math.round(menorContraste * 10) / 10,
    dentro: j.top >= 0 && j.left >= 0 && j.bottom <= innerHeight + 1 && j.right <= innerWidth + 1,
    links: [...janela.querySelectorAll("a")].map((a) => a.getAttribute("href")),
    titulo: janela.querySelector("h2")?.textContent,
  };
});

const browser = await chromium.launch({ channel: "chrome", headless: true });
try {
  for (const [nome, opcoes] of [["celular", { ...devices["iPhone 13"] }], ["computador", { viewport: { width: 1440, height: 900 } }]]) {
    for (const tema of ["light", "dark"]) {
      extras = ["en"];
      const ctx = await browser.newContext(opcoes);
      await ctx.addInitScript(([email, t]) => {
        localStorage.setItem("fc-sermon-auth-email", email);
        localStorage.setItem("fc-idioma-manual", "pt-BR");
        localStorage.setItem("i18nextLng", "pt-BR");
        localStorage.setItem("fc-sermon-theme", t);
        localStorage.setItem("fc-push-convite", JSON.stringify({ adiado: 99, vezes: 99 }));
        localStorage.setItem(`fc-tour-v1:${email}`, JSON.stringify({ como: "teste", em: new Date().toISOString() }));
      }, [EMAIL, tema]);
      const page = await ctx.newPage();
      await simular(page);
      await page.goto(BASE + "/");
      await page.waitForFunction(() => JSON.parse(localStorage.getItem("fc-sermon-plano") || "{}").plan === "br_mensal");

      // Celular: só a bandeira atual no topo; tocar abre a folha com as 7.
      if (nome === "celular") await page.locator(".lang-current-btn").first().click();
      const travadas = await page.locator(".lang-flag-btn.is-locked:visible").count();
      assert.equal(travadas, 5, `${nome}/${tema}: 5 com cadeado (pt-BR e Inglês liberados)`);
      ok(`${nome}/${tema}: pt-BR + Inglês liberados, 5 com cadeado`);
      if (tema === "light") await page.screenshot({ path: path.join(PRINTS, `${nome}-bandeiras.png`) });

      await page.locator('.lang-flag-btn.is-locked[lang="fr"]:visible').click();
      await page.getByTestId("liberar-idioma").waitFor();
      await page.waitForTimeout(250); // animação de entrada
      const m = await medir(page);
      assert.equal(m.titulo, "Liberar Francês");
      assert.deepEqual(m.links, [
        `https://app.kawaipay.com/checkout/10893?email=${encodeURIComponent(EMAIL)}`,
        `https://app.kawaipay.com/checkout/10890?email=${encodeURIComponent(EMAIL)}`,
      ]);
      assert.ok(m.menorLetra >= 17, `${nome}/${tema}: menor letra ${m.menorLetra}px`);
      assert.ok(m.menorToque >= 48, `${nome}/${tema}: menor toque ${m.menorToque}px`);
      assert.ok(m.menorContraste >= 4.5, `${nome}/${tema}: contraste ${m.menorContraste}`);
      assert.ok(m.dentro, `${nome}/${tema}: janela dentro da tela`);
      ok(`${nome}/${tema}: janela "Liberar Francês" com checkout 10893 e 10890; letra ≥ ${m.menorLetra}px, toque ≥ ${m.menorToque}px, contraste ≥ ${m.menorContraste}`);
      await page.screenshot({ path: path.join(PRINTS, `${nome}-${tema}-liberar.png`) });

      // Comprou e voltou: o app confere de novo ao ganhar foco e o Francês aparece sem sair e entrar.
      await page.evaluate(() => localStorage.setItem("fc-checkout-idioma-aberto", String(Date.now())));
      extras = ["en", "fr"];
      await page.getByRole("button", { name: "Agora não" }).click();
      await page.evaluate(() => window.dispatchEvent(new Event("focus")));
      await page.waitForFunction(() => (JSON.parse(localStorage.getItem("fc-sermon-plano") || "{}").idiomasExtras || []).includes("fr"));
      if (nome === "celular" && !(await page.locator(".lang-flag-btn:visible").count())) await page.locator(".lang-current-btn").first().click();
      assert.equal(await page.locator('.lang-flag-btn.is-locked[lang="fr"]:visible').count(), 0);
      ok(`${nome}/${tema}: depois de pagar, o Francês aparece ao voltar para o app`);
      await ctx.close();
    }
  }
  // Teste de aperto: tela em alemão (comprado) e letra maior, no celular.
  extras = ["de"];
  const ctx = await browser.newContext({ ...devices["iPhone 13"] });
  await ctx.addInitScript((email) => {
    localStorage.setItem("fc-sermon-auth-email", email);
    localStorage.setItem("fc-idioma-manual", "de");
    localStorage.setItem("i18nextLng", "de");
    localStorage.setItem("fc-sermon-theme", "dark");
    localStorage.setItem("fc-push-convite", JSON.stringify({ adiado: 99, vezes: 99 }));
    localStorage.setItem(`fc-tour-v1:${email}`, JSON.stringify({ como: "teste", em: new Date().toISOString() }));
  }, EMAIL);
  const page = await ctx.newPage();
  await simular(page);
  await page.goto(BASE + "/");
  await page.waitForFunction(() => (JSON.parse(localStorage.getItem("fc-sermon-plano") || "{}").idiomasExtras || []).includes("de"));
  await page.locator(".lang-current-btn").first().click();
  await page.locator('.lang-flag-btn.is-locked[lang="it"]:visible').click();
  await page.getByTestId("liberar-idioma").waitFor();
  await page.waitForTimeout(250);
  const m = await medir(page);
  assert.equal(m.titulo, "Italienisch freischalten");
  assert.ok(m.menorLetra >= 17 && m.menorToque >= 48 && m.dentro, JSON.stringify(m));
  ok(`alemão: janela "${m.titulo}" cabe na tela (letra ≥ ${m.menorLetra}px, toque ≥ ${m.menorToque}px)`);
  await page.screenshot({ path: path.join(PRINTS, "celular-alemao-liberar.png") });
  await ctx.close();
} finally {
  await browser.close();
}
console.log(`prints em ${PRINTS}`);
