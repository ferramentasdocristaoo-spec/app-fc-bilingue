// Receita, etapa 2 (28/12/2026, Jafé): FICHA COMPLETA DO CLIENTE em 390×844 e 1440×900, claro e escuro.
// Abre a ficha pelo nome em cada lista (Mensalidades, Faturas, Inadimplentes, Uso e Assinantes), confere o
// "Voltar para a lista" na mesma posição e filtro, as 4 abas, a legibilidade (nada < 14 px, toque ≥ 44 px) e tira os prints.
// DADOS DE EXEMPLO (fictícios). Supabase simulado (page.route): nada vai para a produção, nada é enviado.
// Uso: npx vite build --outDir /tmp/fc-receita-dist && npx vite preview --outDir /tmp/fc-receita-dist --port 3189 &
//      node scripts/teste-receita-ficha.mjs [http://localhost:3189] [pasta-dos-prints]
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import * as EX from "./receita-exemplo.mjs";

const BASE = process.argv[2] || "http://localhost:3189";
const PRINTS = process.argv[3] || path.resolve("../direcoes-identidade/prints/receita-ficha");
fs.mkdirSync(PRINTS, { recursive: true });
const ADMIN = "dono@teste.fc";
const REF = "rwyyggtsjbwnwzsnlkgy";
let ANTES = false;
let SEM_SQL2 = false;
const reenvios = [];

const b64u = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const jwt = `${b64u({ alg: "HS256", typ: "JWT" })}.${b64u({ sub: "11111111-1111-1111-1111-111111111111", email: ADMIN, role: "authenticated", exp: 4102444800 })}.x`;
const sessao = JSON.stringify({
  access_token: jwt, refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: 4102444800,
  user: { id: "11111111-1111-1111-1111-111111111111", aud: "authenticated", role: "authenticated", email: ADMIN, email_confirmed_at: "2026-11-01T00:00:00Z", app_metadata: {}, user_metadata: {} },
});
const lista = EX.assinantes();
const usuarios = lista.map((a, i) => ({ id: `u${i}`, email: a.email, bloqueado: false, plan: a.plano, sku: a.sku, expires_at: a.expires_at, created_at: a.desde, total_count: lista.length }));

function rpc(nome, corpo) {
  switch (nome) {
    case "app_access_info": return [200, { status: "ok", plan: "br_mensal", idiomas_liberados: false }];
    case "app_access_status": return [200, "ok"];
    case "session_admin_email": return [200, ADMIN];
    case "is_session_admin": return [200, true];
    case "admin_receita_resumo": return [200, EX.resumo()];
    case "admin_receita_assinantes": return [200, EX.assinantes()];
    case "admin_receita_faturas": return [200, EX.faturas(corpo ?? {})];
    case "admin_receita_uso": return [200, EX.uso()];
    case "admin_receita_cliente": return [200, EX.ficha(corpo?._email)];
    case "admin_receita_consumo": return SEM_SQL2 ? [404, { code: "PGRST202", message: "Could not find the function" }] : [200, EX.consumo(corpo?._email, ANTES)];
    case "admin_list_emails_paginated": return [200, usuarios];
    default: return [200, []];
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
    if (m) { const [st, b] = rpc(m[1], corpo); return json(b, st); }
    if (url.pathname.endsWith("/functions/v1/email-send")) {
      if (corpo?.acao === "historico") return json({ ok: true, envios: [{ id: 77, criado_em: new Date(Date.now() - 110 * 864e5).toISOString(), tipo: "boas_vindas", para: corpo.busca, status: "entregue" }] });
      if (corpo?.acao === "reenviar") { reenvios.push(corpo.id); return json({ ok: true, id: 78, status: "na_fila" }); } // simulado: nada sai
      return json({ ok: false }, 400);
    }
    if (url.pathname.includes("/rest/v1/")) return json([]);
    return json({});
  });
}

async function conferir(page) {
  return page.evaluate(() => {
    const vis = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && !el.closest("[hidden]"); };
    const pequenos = [];
    for (const el of document.querySelectorAll(".adm-root *")) {
      if (!vis(el)) continue;
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) continue;
      const px = parseFloat(getComputedStyle(el).fontSize);
      if (px < 13.9) pequenos.push(`${px}px "${el.textContent.trim().slice(0, 30)}"`);
    }
    const toques = [];
    for (const el of document.querySelectorAll(".adm-main :is(button, a[href], select, input:not([type=checkbox]):not([type=radio]))")) {
      if (!vis(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.height < 43.5) toques.push(`${Math.round(r.height)}px "${(el.textContent || el.getAttribute("aria-label") || el.tagName).trim().slice(0, 30)}"`);
    }
    const fora = [...document.querySelectorAll(".adm-main *")].filter((el) => !el.closest(".adm-wm, .overflow-x-auto, .overflow-auto, .adm-rc-abas, thead") && vis(el) && el.getBoundingClientRect().right > window.innerWidth + 1);
    const corpo = parseFloat(getComputedStyle(document.querySelector(".adm-rc-saude") ?? document.body).fontSize);
    return { pequenos: [...new Set(pequenos)].slice(0, 8), toques: [...new Set(toques)].slice(0, 8), lateral: fora.slice(0, 3).map((el) => `${el.tagName}.${String(el.className).slice(0, 40)}`), corpo };
  });
}
const SELO = `.selo-exemplo{position:fixed;z-index:9999;top:8px;left:50%;transform:translateX(-50%);padding:6px 14px;border-radius:999px;background:#b45309;color:#fff;font:700 15px/1.2 system-ui;letter-spacing:.04em;pointer-events:none;box-shadow:0 4px 14px rgba(0,0,0,.25)}`;
const selar = (page) => page.evaluate((css) => {
  if (document.querySelector(".selo-exemplo")) return;
  const st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
  const d = document.createElement("div"); d.className = "selo-exemplo"; d.textContent = "DADOS DE EXEMPLO (fictícios)"; document.body.appendChild(d);
}, SELO);

const browser = await chromium.launch({ channel: "chrome", headless: true });
const achados = [];
let n = 0;
let nav = 0; // força navegação nova a cada goto
const ok = (t) => console.log(`ok  ${t}`);
try {
  for (const [w, h, tam] of [[390, 844, "celular"], [1440, 900, "computador"]]) {
    for (const tema of ["claro", "escuro"]) {
      const ctx = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 2, locale: "pt-BR", timezoneId: "America/Sao_Paulo", isMobile: w < 500, hasTouch: w < 500 });
      await ctx.addInitScript(({ s, REF, tema }) => {
        localStorage.setItem(`sb-${REF}-auth-token`, s);
        localStorage.setItem("fc-sermon-auth-email", "dono@teste.fc");
        localStorage.setItem("i18nextLng", "pt-BR");
        localStorage.setItem("fc-sermon-theme", tema === "claro" ? "light" : "dark");
      }, { s: sessao, REF, tema });
      const page = await ctx.newPage();
      const erros = [];
      page.on("pageerror", (e) => erros.push(String(e)));
      simular(page);
      const print = async (nome, inteira = tam === "celular") => {
        const c = await conferir(page);
        if (c.pequenos.length || c.toques.length || c.lateral.length) achados.push({ tela: `${tam}-${tema}-${nome}`, ...c });
        await selar(page);
        await page.screenshot({ path: path.join(PRINTS, `${tam}-${tema}-${nome}.png`) });
        if (inteira) {
          const est = await page.addStyleTag({ content: ".adm-bnav{display:none!important}" });
          await page.screenshot({ path: path.join(PRINTS, `${tam}-${tema}-${nome}-inteira.png`), fullPage: true });
          await est.evaluate((el) => el.remove());
        }
        n++;
      };

      // 1) Mensalidades → filtro + rolagem → nome → ficha (Consumo abre primeiro) → abas → voltar na mesma posição e filtro.
      await page.goto(`${BASE}/fc-control-panel?v=${++nav}#receita-mensalidades`);
      await page.getByText("Ana Exemplo").first().waitFor({ timeout: 15000 });
      const pessoa = page.getByRole("button", { name: /Abrir a ficha de Isabela Prova/ }).first();
      await pessoa.scrollIntoViewIfNeeded();
      const rolagemAntes = await page.evaluate(() => window.scrollY);
      await pessoa.click();
      await page.getByRole("heading", { name: "Isabela Prova" }).waitFor();
      await page.getByText("O que mais usa").waitFor();
      assert.equal(await page.getByRole("tab", { name: "Consumo" }).getAttribute("aria-selected"), "true");
      await page.waitForTimeout(400);
      await print("1-ficha-consumo");
      for (const [aba, espera, nome] of [["Faturas", "#rc-painel-faturas", "2-ficha-faturas"], ["Linha do tempo", "#rc-painel-tempo", "3-ficha-linha-do-tempo"], ["Dados", "#rc-painel-dados", "4-ficha-dados"]]) {
        await page.getByRole("tab", { name: aba }).click();
        await page.locator(espera).waitFor();
        await page.evaluate(() => window.scrollTo(0, 0));
        await print(nome, tam === "celular");
      }
      await page.getByRole("button", { name: "Voltar para a lista" }).click();
      await page.getByText("Ana Exemplo").first().waitFor();
      await page.waitForTimeout(200);
      const rolagemDepois = await page.evaluate(() => window.scrollY);
      assert.ok(Math.abs(rolagemDepois - rolagemAntes) < 30, `voltar na mesma posição (${rolagemAntes} → ${rolagemDepois})`);
      ok(`${tam} ${tema}: Mensalidades → ficha → 4 abas → voltar na mesma posição`);

      if (tema === "claro") {
        // 2) Perfis: em dia mas parou, nunca entrou, atrasado (Inadimplentes), e Faturas/Uso/Assinantes também abrem.
        const ex = EX.assinantes();
        const parou = ex.find((a) => a.situacao === "em_dia" && a.ultimo_uso && (Date.now() - Date.parse(a.ultimo_uso)) / 864e5 >= 7);
        const nunca = ex.find((a) => !a.ultimo_uso || !a.usou_depois_da_compra);
        for (const [a, nome] of [[parou, "5-perfil-parou"], [nunca, "6-perfil-nunca-entrou"]]) {
          if (!a) continue;
          await page.goto(`${BASE}/fc-control-panel?v=${++nav}#receita-mensalidades`);
          await page.getByRole("button", { name: new RegExp(`Abrir a ficha de ${a.nome}`) }).first().click();
          await page.getByRole("heading", { name: a.nome }).waitFor();
          await page.getByText("O que mais usa").waitFor();
          await print(nome, false);
        }
        await page.goto(`${BASE}/fc-control-panel?v=${++nav}#receita-inadimplentes`);
        await page.getByRole("button", { name: /Abrir a ficha de Elisa Amostra/ }).first().click();
        await page.getByRole("heading", { name: "Elisa Amostra" }).waitFor();
        assert.match(await page.locator(".adm-rc-saude b").textContent(), /^Atrasado/);
        assert.ok(await page.getByRole("button", { name: "Copiar link de pagamento" }).isVisible(), "atrasado tem link de pagamento");
        const wa = await page.getByRole("link", { name: "Mensagem pronta no WhatsApp" }).getAttribute("href");
        assert.match(wa, /^https:\/\/wa\.me\/\d+\?text=/);
        await print("7-perfil-atrasado", false);
        // Reenviar o acesso: pede confirmação; só depois chama (simulado, nada sai).
        reenvios.length = 0;
        await page.getByRole("button", { name: "Reenviar o acesso" }).click();
        await page.getByText("Reenviar o e-mail de acesso?").waitFor();
        assert.equal(reenvios.length, 0, "nada é reenviado sem confirmar");
        await print("8-reenviar-confirmacao", false);
        await page.getByRole("dialog").getByRole("button", { name: "Reenviar" }).click();
        await page.waitForTimeout(400);
        assert.equal(reenvios.length, 1, "reenvio só depois do confirmar");
        ok("atrasado: WhatsApp com texto (wa.me), link de pagamento, reenviar acesso só com confirmação");

        await page.goto(`${BASE}/fc-control-panel?v=${++nav}#receita-uso`);
        await page.getByRole("button", { name: /Abrir a ficha de/ }).first().click();
        await page.getByText("O que mais usa").waitFor();
        await page.goto(`${BASE}/fc-control-panel?v=${++nav}#receita-faturas`);
        await page.getByRole("button", { name: /Abrir a ficha de/ }).first().click();
        await page.getByText("O que mais usa").waitFor();
        await page.goto(`${BASE}/fc-control-panel?v=${++nav}#users`);
        await page.getByRole("button", { name: /Abrir a ficha de ana\.exemplo@exemplo\.com/ }).first().click();
        await page.getByText("O que mais usa").waitFor();
        await page.getByRole("button", { name: "Voltar para a lista" }).click();
        await page.getByRole("button", { name: /Abrir a ficha de ana\.exemplo/ }).first().waitFor();
        ok("Uso, Faturas e Assinantes também abrem a ficha (e voltam)");

        // 3) Antes da publicação: "contando desde" vazio, sem zero enganoso. Sem o SQL 2: o resto funciona.
        ANTES = true;
        await page.goto(`${BASE}/fc-control-panel?v=${++nav}#receita-mensalidades`);
        await page.getByRole("button", { name: /Abrir a ficha de Ana Exemplo/ }).first().click();
        await page.getByText(/começa quando o app novo for publicado/).waitFor();
        await print("9-antes-da-publicacao", false);
        ANTES = false; SEM_SQL2 = true;
        await page.getByRole("button", { name: "Voltar para a lista" }).click();
        await page.getByRole("button", { name: /Abrir a ficha de Ana Exemplo/ }).first().click();
        await page.getByText("Consumo ainda não publicado").waitFor();
        SEM_SQL2 = false;
        ok("antes da publicação: sem zero enganoso; sem o SQL da etapa 2 a ficha abre sem o consumo");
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
