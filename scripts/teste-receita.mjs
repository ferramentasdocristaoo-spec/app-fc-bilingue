// Setor Receita do Admin (27/12/2026, Jafé): prints das 6 sub-opções em 390×844 e 1440×900, claro e escuro,
// e conferências de legibilidade (nada < 14 px, toques ≥ 48 px, sem rolagem lateral). DADOS DE EXEMPLO (fictícios).
// TODO o Supabase é simulado (page.route): nada vai para a produção, nenhuma senha é usada, nada é enviado.
// Uso:
//   npx vite build --outDir /tmp/fc-receita-dist
//   npx vite preview --outDir /tmp/fc-receita-dist --port 3189 &
//   node scripts/teste-receita.mjs [http://localhost:3189] [pasta-dos-prints]
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import * as EX from "./receita-exemplo.mjs";

const BASE = process.argv[2] || "http://localhost:3189";
const PRINTS = process.argv[3] || path.resolve("../direcoes-identidade/prints/receita");
fs.mkdirSync(PRINTS, { recursive: true });
const ADMIN = "dono@teste.fc";
const REF = "rwyyggtsjbwnwzsnlkgy";
const VAZIO = process.env.VAZIO === "1"; // banco vazio: confere os estados vazios

const b64u = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = `${b64u({ alg: "HS256", typ: "JWT" })}.${b64u({ sub: "11111111-1111-1111-1111-111111111111", email: ADMIN, role: "authenticated", exp: 4102444800 })}.x`;
const sessao = JSON.stringify({
  access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800,
  user: { id: "11111111-1111-1111-1111-111111111111", aud: "authenticated", role: "authenticated", email: ADMIN, email_confirmed_at: "2026-11-01T00:00:00Z", app_metadata: {}, user_metadata: {} },
});


function rpc(nome, corpo) {
  switch (nome) {
    case "app_access_info": return { status: "ok", plan: "br_mensal", idiomas_liberados: false };
    case "app_access_status": return "ok";
    case "session_admin_email": return ADMIN;
    case "is_session_admin": return true;
    case "admin_receita_resumo": return EX.resumo(VAZIO);
    case "admin_receita_assinantes": return EX.assinantes(VAZIO);
    case "admin_receita_faturas": return EX.faturas(corpo ?? {}, VAZIO);
    case "admin_receita_uso": return EX.uso(VAZIO);
    case "admin_receita_cliente": return EX.ficha(corpo?._email);
    case "admin_receita_consumo": return EX.consumo(corpo?._email, process.env.ANTES === "1");
    default: return [];
  }
}

function simular(page) {
  page.route(/\.supabase\.co\//, async (route) => {
    const req = route.request();
    const url = new URL(req.url());
    const corpo = req.postDataJSON?.() ?? null;
    const json = (b, status = 200) => route.fulfill({ status, contentType: "application/json", headers: { "access-control-allow-origin": "*" }, body: JSON.stringify(b) });
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" } });
    const m = url.pathname.match(/\/rpc\/([a-z_]+)/);
    if (m) return json(rpc(m[1], corpo));
    if (url.pathname.includes("/functions/v1/")) return json({ ok: false }, 400); // nada é enviado
    if (url.pathname.includes("/rest/v1/")) return json([]);
    return json({});
  });
}

/** Legibilidade: textos visíveis < 14 px e alvos de toque visíveis < 44 px de altura (48 é o alvo; 44 é o piso). */
async function conferir(page) {
  return page.evaluate(() => {
    const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && r.bottom > 0; };
    const pequenos = [];
    for (const el of document.querySelectorAll(".adm-root *")) {
      if (!vis(el)) continue;
      const temTexto = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      if (!temTexto) continue;
      const px = parseFloat(getComputedStyle(el).fontSize) * (parseFloat(getComputedStyle(document.documentElement).zoom) || 1);
      if (px < 13.9) pequenos.push(`${px}px "${el.textContent.trim().slice(0, 30)}"`);
    }
    const toques = [];
    for (const el of document.querySelectorAll(".adm-root :is(button, a[href], select, input:not([type=checkbox]):not([type=radio]))")) {
      if (!vis(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.height < 43.5) toques.push(`${Math.round(r.height)}px "${(el.textContent || el.getAttribute("aria-label") || el.tagName).trim().slice(0, 30)}"`);
    }
    // Algo passando da borda direita (nem sempre gera rolagem: o body pode cortar).
    const vazando = [...document.querySelectorAll(".adm-main button")].filter((b) => vis(b) && b.scrollWidth > b.clientWidth + 2).map((b) => `BUTTON "${b.textContent.trim().slice(0, 30)}"`);
    const fora = [...document.querySelectorAll(".adm-main *")].filter((el) => !el.closest(".adm-wm, .overflow-x-auto, .overflow-auto, thead") && vis(el) && el.getBoundingClientRect().right > window.innerWidth + 1);
    const lateral = document.documentElement.scrollWidth > window.innerWidth + 1 || fora.length || vazando.length ? [...vazando, ...fora.slice(0, 3).map((el) => `${el.tagName}.${String(el.className).slice(0, 40)}`)] : false;
    return { pequenos: [...new Set(pequenos)].slice(0, 8), toques: [...new Set(toques)].slice(0, 8), lateral };
  });
}

const ABAS = [
  { id: "receita", nome: "1-resumo", espera: VAZIO ? "Ainda não há dados de pagamento" : "Está tudo em dia?" },
  { id: "receita-faturas", nome: "2-faturas", espera: VAZIO ? "Ainda não há faturas" : "Exportar CSV" },
  { id: "receita-mensalidades", nome: "3-mensalidades", espera: VAZIO ? "Ninguém nesta situação" : "Ana Exemplo" },
  { id: "receita-inadimplentes", nome: "4-inadimplentes", espera: VAZIO ? "Ninguém em atraso" : "Elisa Amostra" },
  { id: "receita-uso", nome: "5-uso", espera: VAZIO ? "Ainda não há assinantes pagando registrados" : "Oficina de Sermões" },
  { id: "receita-cliente", nome: "6-ficha", espera: VAZIO ? "Escolha uma pessoa" : "O que mais usa", cliente: !VAZIO },
];

// Selo "DADOS DE EXEMPLO" em todo print.
const SELO = `.selo-exemplo{position:fixed;z-index:9999;top:8px;left:50%;transform:translateX(-50%);padding:6px 14px;border-radius:999px;background:#b45309;color:#fff;font:700 15px/1.2 system-ui;letter-spacing:.04em;pointer-events:none;box-shadow:0 4px 14px rgba(0,0,0,.25)}`;
const selar = (page) => page.evaluate((css) => {
  if (document.querySelector(".selo-exemplo")) return;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  const d = document.createElement("div"); d.className = "selo-exemplo"; d.textContent = "DADOS DE EXEMPLO (fictícios)"; document.body.appendChild(d);
}, SELO);

const browser = await chromium.launch({ channel: "chrome", headless: true });
const achados = [];
let n = 0;
try {
  for (const [w, h, tam] of [[390, 844, "celular"], [1440, 900, "computador"]]) {
    for (const tema of ["claro", "escuro"]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, locale: "pt-BR", timezoneId: "America/Sao_Paulo", isMobile: w < 500, hasTouch: w < 500 });
      await ctx.addInitScript(({ s, REF, tema, VAZIO }) => {
        localStorage.setItem(`sb-${REF}-auth-token`, s);
        localStorage.setItem("fc-sermon-auth-email", "dono@teste.fc");
        localStorage.setItem("i18nextLng", "pt-BR");
        localStorage.setItem("fc-sermon-theme", tema === "claro" ? "light" : "dark");
        if (!VAZIO) sessionStorage.setItem("fc-admin-receita-cliente", "daniel.teste@exemplo.com");
      }, { s: sessao, REF, tema, VAZIO });
      const page = await ctx.newPage();
      const erros = [];
      page.on("pageerror", (e) => erros.push(String(e)));
      simular(page);
      for (const aba of ABAS) {
        await page.goto(`${BASE}/fc-control-panel#${aba.id}`);
        await page.getByText(aba.espera).first().waitFor({ timeout: 15000 });
        await page.waitForTimeout(700);
        const c = await conferir(page);
        if (c.pequenos.length || c.toques.length || c.lateral) achados.push({ tela: `${tam}-${tema}-${aba.nome}`, ...c });
        if (!VAZIO) await selar(page);
        const nome = `${VAZIO ? "vazio-" : ""}${tam}-${tema}-${aba.nome}`;
        await page.screenshot({ path: path.join(PRINTS, `${nome}.png`) });
        if (tam === "celular") {
          const estilo = await page.addStyleTag({ content: ".adm-bnav{display:none!important}" });
          await page.screenshot({ path: path.join(PRINTS, `${nome}-inteira.png`), fullPage: true });
          await estilo.evaluate((el) => el.remove());
        }
        n++;
      }
      if (tam === "celular" && tema === "claro" && !VAZIO) {
        // Receita em destaque na barra; sub-opções dentro; tocar numa pessoa abre a ficha.
        await page.goto(`${BASE}/fc-control-panel#dashboard`);
        await page.locator(".adm-bnav").getByRole("button", { name: "Receita" }).click();
        await page.getByText("Está tudo em dia?").waitFor();
        await page.locator(".adm-rc-sub").getByRole("button", { name: "Inadimplentes" }).click();
        await page.getByText("Elisa Amostra").first().click();
        await page.getByRole("heading", { name: "Elisa Amostra" }).waitFor();
        await page.getByText("O que mais usa").waitFor();
        await page.getByRole("button", { name: "Voltar para a lista" }).click();
        await page.getByText("Elisa Amostra").first().waitFor();
        assert.ok(page.url().endsWith("#receita-inadimplentes"), "voltar cai na mesma lista");
        console.log("ok  barra → Receita → Inadimplentes → toque no nome → ficha → voltar para a lista");
      }
      if (tam === "computador" && tema === "claro" && !VAZIO) {
        await page.goto(`${BASE}/fc-control-panel#dashboard`);
        const lateral = page.locator(".adm-side");
        for (const r of ["Resumo", "Faturas", "Mensalidades", "Inadimplentes", "Uso do app", "Ficha do cliente"]) assert.ok(await lateral.getByRole("button", { name: r }).isVisible(), `lateral: ${r}`);
        const grupos = await lateral.locator(".adm-side-group").allTextContents();
        assert.deepEqual(grupos.slice(0, 2), ["Painel", "Receita"], "Receita logo abaixo de Painel");
        console.log("ok  lateral: grupo Receita logo abaixo de Painel com as 6 sub-opções");
      }
      assert.deepEqual(erros, [], `erros de página: ${erros.join(" | ")}`);
      await ctx.close();
    }
  }
} finally {
  await browser.close();
}
console.log(`${n} prints em ${PRINTS}`);
if (achados.length) { console.log("ACHADOS:"); console.log(JSON.stringify(achados, null, 1)); process.exitCode = 1; } else console.log("ok  nenhum texto < 14 px, nenhum toque < 44 px, sem rolagem lateral");
