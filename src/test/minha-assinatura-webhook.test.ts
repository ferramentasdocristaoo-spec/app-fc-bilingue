// @vitest-environment node
/**
 * Ponta a ponta com dados fictícios: o purchase-webhook de verdade (index.ts), a função minha-assinatura e a migração
 * 20261231010000 num Postgres em memória. Cobre a troca de plano, duas assinaturas vivas e quem pode ler o quê.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { atender, emailDoCodigo, novoCodigo, TEXTO_CODIGO } from "../../supabase/functions/minha-assinatura/codigo";
import { mandarVencimentos, textoDoVencimento, type AvisoVencimento } from "../../supabase/functions/push-send/vencimento";
import { mesesDoPlano } from "../../supabase/functions/_shared/email/renovar";
import { IDIOMAS_EMAIL } from "../../supabase/functions/_shared/email/modelos";

const ler = (n: string) => readFileSync(resolve(process.cwd(), "supabase/migrations", n), "utf8");
const BASE = /const BASE = `([\s\S]*?)`;/.exec(readFileSync(resolve(process.cwd(), "src/test/receita-consumo-sql.test.ts"), "utf8"))![1].replace(/\\\$/g, "$");
const NOVA = ler("20261231010000_minha_assinatura.sql");
let db: PGlite;

/** Cliente do Supabase de mentira, com SQL de verdade: só o que o webhook usa. */
function consulta(tabela: string) {
  const cond: string[] = [], vals: unknown[] = [];
  let verbo = "select", campos = "*", dados: Record<string, unknown> = {}, conflito = "", ignorar = false, um = false, contar = false;
  const p = (v: unknown) => { vals.push(v); return `$${vals.length}`; };
  const q = {
    select(c = "*", o?: { count?: string }) { campos = c; contar = !!o?.count; return q; },
    update(d: Record<string, unknown>) { verbo = "update"; dados = d; return q; },
    insert(d: Record<string, unknown>) { verbo = "insert"; dados = d; return q; },
    upsert(d: Record<string, unknown>, o: { onConflict: string; ignoreDuplicates?: boolean }) { verbo = "insert"; dados = d; conflito = o.onConflict; ignorar = !!o.ignoreDuplicates; return q; },
    delete() { verbo = "delete"; return q; },
    eq(c: string, v: unknown) { cond.push(`${c} = ${p(v)}`); return q; },
    gte(c: string, v: unknown) { cond.push(`${c} >= ${p(v)}`); return q; },
    in(c: string, v: unknown[]) { cond.push(`${c} = ANY(${p(v)})`); return q; },
    order() { return q; }, limit() { return q; },
    single() { um = true; return q; }, maybeSingle() { um = true; return q; },
    async then(ok: (r: unknown) => void) {
      try {
        const onde = cond.length ? ` WHERE ${cond.join(" AND ")}` : "";
        const ks = Object.keys(dados);
        const val = (k: string) => { const v = dados[k]; return p(v && typeof v === "object" && !Array.isArray(v) ? JSON.stringify(v) : v); };
        const sql = verbo === "select" ? `SELECT ${campos} FROM public.${tabela}${onde}`
          : verbo === "delete" ? `DELETE FROM public.${tabela}${onde}`
            : verbo === "update" ? `UPDATE public.${tabela} SET ${ks.map((k) => `${k} = ${val(k)}`).join(", ")}${onde} RETURNING *`
              : `INSERT INTO public.${tabela} (${ks.join(", ")}) VALUES (${ks.map(val).join(", ")})${conflito ? ` ON CONFLICT (${conflito}) DO ${ignorar ? "NOTHING" : `UPDATE SET ${ks.map((k) => `${k} = excluded.${k}`).join(", ")}`}` : ""} RETURNING *`;
        const linhas = (await db.query<Record<string, unknown>>(sql, vals)).rows.map((l) => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : v])));
        ok({ data: um ? linhas[0] ?? null : linhas, error: null, count: contar ? linhas.length : null });
      } catch (e) { ok({ data: null, error: e }); }
    },
  };
  return q;
}
const sb = {
  from: consulta,
  async rpc(nome: string, a: Record<string, unknown>) {
    const ks = Object.keys(a);
    try {
      const r = await db.query<{ v: unknown }>(`SELECT public.${nome}(${ks.map((k, i) => `${k} => $${i + 1}`).join(", ")}) AS v`, ks.map((k) => (a[k] && typeof a[k] === "object" ? JSON.stringify(a[k]) : a[k])));
      return { data: r.rows[0]?.v ?? null, error: null };
    } catch (e) { return { data: null, error: e }; }
  },
};
vi.mock("https://esm.sh/@supabase/supabase-js@2", () => ({ createClient: () => sb }));

let webhook: (r: Request) => Promise<Response>;
const MENSAL = "aaaaaaaa-0000-4000-8000-000000000001", ANUAL = "bbbbbbbb-0000-4000-8000-000000000002";
const DIA = 86_400_000;
const dia = (n: number) => new Date(Date.now() + n * DIA - 3 * 3_600_000).toISOString().slice(0, 10);
let pedido = 0;
async function aviso(evento: string, data: Record<string, unknown>) {
  const n = ++pedido;
  const r = await webhook(new Request("http://x/", { method: "POST", body: JSON.stringify({ events: [{ event_key: evento, data: { order_id: `KP${n}`, order_uuid: `u-${n}`, product_sku: "KS10594", customer_email: "ana@fc.test", status: "paid", payment_method: "card", ...data } }], order_bumps: [], upsells: [] }) }));
  await new Promise((ok) => setTimeout(ok, 60)); // Receita e e-mail são gravados em segundo plano
  return r.json() as Promise<Record<string, unknown>>;
}
const pagaMensal = () => aviso("compra_aprovada", { subscription_id: MENSAL, billing_interval: "monthly", amount: 19.9, acesso_valido_ate: dia(20), event_time: new Date(Date.now() - 10 * DIA).toISOString() });
const pagaAnual = () => aviso("compra_aprovada", { subscription_id: ANUAL, billing_interval: "yearly", amount: 159.9, acesso_valido_ate: dia(365) });
const cancela = (extra: Record<string, unknown> = {}) => aviso("assinatura_cancelada", { subscription_id: MENSAL, billing_interval: "monthly", status: "canceled", ...extra });
const TROCA = { cancel_reason: "troca_de_plano", new_subscription_id: ANUAL };
const ana = async () => (await db.query<{ plan: string; expires_at: Date; bloqueado: boolean; assinatura_status: string }>("SELECT * FROM public.approved_emails WHERE email = 'ana@fc.test'")).rows[0];
const emails = async () => (await db.query<{ tipo: string }>("SELECT tipo FROM public.email_envios ORDER BY id")).rows.map((x) => x.tipo);
const ligarBrasil = () => db.exec("INSERT INTO public.assinatura_troca (moeda, desde) VALUES ('BRL', '2026-12-01') ON CONFLICT (moeda) DO UPDATE SET desde = excluded.desde, ativa = true");
const classes = async () => (await db.query<{ classe: string }>("SELECT classe FROM public.receita_eventos WHERE chave LIKE 'cancelamento:%'")).rows.map((x) => x.classe);
const vivas = async () => (await db.query<{ assinatura: string }>("SELECT assinatura FROM public.fc_assinaturas_vivas('ana@fc.test') ORDER BY desde")).rows.map((x) => x.assinatura);
async function como<T>(papel: string, sql: string, params: unknown[] = []) {
  return db.transaction(async (tx) => { await tx.exec(`SET LOCAL ROLE ${papel}`); return (await tx.query<{ v: T }>(sql, params)).rows[0]?.v; });
}

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(BASE);
  for (const m of ["20261121010000_admin_sessao_e_push.sql", "20261227010000_receita.sql", "20261228010000_receita_consumo.sql", "20261229010000_receita_senha_dono.sql", "20261230010000_financeiro.sql"]) await db.exec(ler(m));
  await db.exec(NOVA);
  await db.exec(NOVA); // idempotente
  await db.exec("CREATE SCHEMA IF NOT EXISTS storage; CREATE TABLE IF NOT EXISTS storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[])");
  for (const m of ["20270101010000_perfil.sql", "20270102010000_aparelhos.sql", "20270103010000_vencimento.sql", "20270103010000_vencimento.sql"]) await db.exec(ler(m));
  await ligarBrasil();
  await db.exec(`
    ALTER TABLE public.sku_plans ADD COLUMN IF NOT EXISTS idiomas text[];
    DELETE FROM public.sku_plans; INSERT INTO public.sku_plans (sku, plan_name, months, unlocks_languages) VALUES ('KS10594', 'br_mensal', 1, false), ('KS10834', 'intl_mensal', 1, false), ('KS10595', 'br_3m', 3, false);
    DROP TABLE IF EXISTS public.purchase_webhook_eventos, public.email_envios, public.email_automaticos, public.email_modelos, public.email_eventos, public.library_sku_products CASCADE;
    CREATE TABLE public.purchase_webhook_eventos (chave text PRIMARY KEY, email text, evento text, created_at timestamptz DEFAULT now());
    CREATE TABLE public.email_envios (id bigserial PRIMARY KEY, criado_em timestamptz DEFAULT now(), tipo text, origem text, idioma text, para text, nome text, conteudo jsonb, assunto text,
      status text, chave text UNIQUE, criado_por text, reenvio_de bigint, motivo text, referencia text, confirmou_spam boolean);
    CREATE TABLE public.email_eventos (id bigserial PRIMARY KEY, envio_id bigint, tipo text, detalhe jsonb, origem text, ocorreu_em timestamptz, aviso_id text);
    CREATE TABLE public.email_automaticos (modelo text PRIMARY KEY, ativo boolean);
    CREATE TABLE public.email_modelos (modelo text, idioma text, assunto text, titulo text, texto text, botao text);
    CREATE TABLE public.library_sku_products (sku text, product_slug text);
    INSERT INTO public.email_automaticos VALUES ('cancelamento', true), ('suspensa', true), ('atrasada', true);`);
  vi.stubGlobal("Deno", { serve: (h: typeof webhook) => { webhook = h; }, env: { get: () => undefined } });
  vi.spyOn(console, "log").mockImplementation(() => {}); vi.spyOn(console, "warn").mockImplementation(() => {});
  // Caminho em variável: o tsc do app não precisa conhecer o Deno.
  const funcao: string = "../../supabase/functions/purchase-webhook/index.ts";
  await import(/* @vite-ignore */ funcao);
}, 60_000);
beforeEach(async () => { await db.exec("TRUNCATE public.receita_cobrancas, public.receita_eventos, public.purchase_webhook_eventos, public.email_envios, public.assinatura_codigos, public.assinatura_chaves CASCADE; DELETE FROM public.approved_emails"); });

describe("troca de plano no webhook", () => {
  it("os dias que faltam somam: mensal com 20 dias + anual = 12 meses a partir do fim do mensal", async () => {
    await pagaMensal();
    const antes = (await ana()).expires_at;
    await pagaAnual();
    const d = await ana();
    const esperado = new Date(antes); esperado.setUTCFullYear(esperado.getUTCFullYear() + 1);
    expect(Math.abs(+d.expires_at - +esperado)).toBeLessThan(2 * DIA);
    expect(d).toMatchObject({ plan: "br_12m", assinatura_status: "ativa" });
    // Cancelamento silencioso (KawaiPay, cartão e Pix): nenhum aviso chega, e só a nova conta como viva.
    expect(await vivas()).toEqual([ANUAL]);
  });
  it("troca no Pix: o antigo sai das vivas quando o novo é pago; com o Brasil desligado, os dois contam", async () => {
    await pagaMensal();
    await aviso("compra_aprovada", { subscription_id: ANUAL, billing_interval: "yearly", payment_method: "pix", amount: 159.9, acesso_valido_ate: dia(365) });
    expect(await vivas()).toEqual([ANUAL]);
    await db.exec("UPDATE public.assinatura_troca SET ativa = false WHERE moeda = 'BRL'");
    expect(await vivas()).toEqual([MENSAL, ANUAL]);
    await ligarBrasil();
  });
  it("produto antigo do Brasil + plano novo: a KawaiPay não encerra o antigo, então os dois seguem contando", async () => {
    await aviso("compra_aprovada", { product_sku: "KS10595", subscription_id: MENSAL, billing_interval: "quarterly", amount: 49.9, acesso_valido_ate: dia(20), event_time: new Date(Date.now() - 10 * DIA).toISOString() });
    await pagaAnual();
    expect(await vivas()).toEqual([MENSAL, ANUAL]);
  });
  it("com o motivo, depois do pagamento da nova: nada muda, sem e-mail, não conta como cancelada", async () => {
    await pagaMensal(); await pagaAnual();
    const antes = await ana();
    expect(await cancela(TROCA)).toMatchObject({ action: "old_subscription" });
    expect(await ana()).toEqual(antes);
    expect(await emails()).not.toContain("cancelamento");
    expect(await classes()).toEqual(["troca"]);
    expect(await vivas()).toEqual([ANUAL]);
  });
  it("com o motivo, ANTES do pagamento da nova: continua ativa e na previsão", async () => {
    await pagaMensal();
    await cancela(TROCA);
    expect((await ana()).assinatura_status).toBe("ativa");
    expect(await emails()).not.toContain("cancelamento");
    expect((await db.query("SELECT 1 FROM public.receita_assinantes_base('ana@fc.test') WHERE situacao IN ('em_dia', 'vence_logo')")).rows).toHaveLength(1);
    await pagaAnual();
    expect(await ana()).toMatchObject({ plan: "br_12m", assinatura_status: "ativa" });
    expect(await classes()).toEqual(["troca"]);
  });
  it("sem o motivo, depois do pagamento: compara o id e reconhece a antiga", async () => {
    await pagaMensal(); await pagaAnual();
    expect(await cancela()).toMatchObject({ action: "old_subscription" });
    expect((await ana()).assinatura_status).toBe("ativa");
    expect(await emails()).not.toContain("cancelamento");
    expect(await classes()).toEqual(["troca"]);
  });
  it("sem o motivo e ANTES do pagamento (sem como saber): o pagamento da nova desfaz a marca", async () => {
    await pagaMensal(); await cancela();
    expect((await ana()).assinatura_status).toBe("cancelada");
    await pagaAnual();
    expect((await ana()).assinatura_status).toBe("ativa");
    expect(await classes()).toEqual(["troca"]);
  });
  it("reembolso: o da antiga não trava quem paga a nova; o da nova trava mesmo com a antiga viva; chargeback trava sempre", async () => {
    await pagaMensal(); await pagaAnual();
    expect(await aviso("reembolso", { order_id: "KPx", subscription_id: MENSAL, status: "refunded" })).toMatchObject({ action: "old_subscription" });
    expect(await ana()).toMatchObject({ bloqueado: false, assinatura_status: "ativa" });
    expect(await aviso("reembolso", { order_id: "KPy", subscription_id: ANUAL, status: "refunded" })).toMatchObject({ action: "blocked" });
    expect(await ana()).toMatchObject({ bloqueado: true, assinatura_status: "reembolsada" });
    await db.exec("UPDATE public.approved_emails SET bloqueado = false, assinatura_status = 'ativa'"); await pagaAnual();
    expect(await aviso("chargeback", { subscription_id: MENSAL })).toMatchObject({ action: "blocked" });
  });
  it("reembolso da antiga que nunca foi registrada na Receita não trava quem paga a nova", async () => {
    await pagaMensal(); await pagaAnual();
    await db.query("DELETE FROM public.receita_cobrancas WHERE assinatura = $1", [MENSAL]);
    expect(await aviso("reembolso", { order_id: "KPz", subscription_id: MENSAL, status: "refunded" })).toMatchObject({ action: "old_subscription" });
    expect((await ana()).bloqueado).toBe(false);
  });
  it("reembolso da antiga tira os dias devolvidos: anual devolvido, fica só o mensal pago", async () => {
    await aviso("compra_aprovada", { subscription_id: ANUAL, billing_interval: "yearly", amount: 159.9, acesso_valido_ate: dia(360), event_time: new Date(Date.now() - 5 * DIA).toISOString() });
    await aviso("compra_aprovada", { subscription_id: MENSAL, billing_interval: "monthly", amount: 19.9, acesso_valido_ate: dia(30) });
    expect(+(await ana()).expires_at - Date.now()).toBeGreaterThan(380 * DIA);
    expect(await aviso("reembolso", { order_id: "KPw", subscription_id: ANUAL, status: "refunded" })).toMatchObject({ action: "old_subscription" });
    const d = await ana();
    expect(d.bloqueado).toBe(false); expect(+d.expires_at - Date.now()).toBeLessThan(31.5 * DIA); expect(+d.expires_at - Date.now()).toBeGreaterThan(29 * DIA);
  });
  it("Brasil desligado continua desligado se o SQL rodar de novo", async () => {
    await db.exec("UPDATE public.assinatura_troca SET ativa = false WHERE moeda = 'BRL'"); await db.exec(NOVA);
    expect(await como("anon", "SELECT public.fc_troca_moedas() AS v")).toEqual(["EUR", "GBP", "USD"]);
    await ligarBrasil();
    expect(await como("anon", "SELECT public.fc_troca_moedas() AS v")).toContain("BRL");
  });
  it("cancelamento de verdade continua valendo: da única, da nova depois da troca e das duas", async () => {
    await pagaMensal(); await cancela();
    expect(await emails()).toContain("cancelamento");
    expect(await classes()).toEqual(["cancelamento"]);
    await pagaAnual();
    await aviso("assinatura_cancelada", { subscription_id: ANUAL });
    expect((await ana()).assinatura_status).toBe("cancelada");
  });
  it("suspensa ou atrasada da antiga não trava nem marca quem já pagou a nova; a da única trava", async () => {
    await pagaMensal();
    await pagaAnual();
    for (const ev of ["assinatura_atrasada", "assinatura_suspensa"]) expect(await aviso(ev, { subscription_id: MENSAL, acesso_valido_ate: dia(-3) })).toMatchObject({ action: "old_subscription" });
    expect(await ana()).toMatchObject({ bloqueado: false, assinatura_status: "ativa" });
    await cancela(TROCA);
    await aviso("assinatura_suspensa", { subscription_id: ANUAL, acesso_valido_ate: dia(-3) });
    expect(await ana()).toMatchObject({ bloqueado: true, assinatura_status: "suspensa" });
  });
});

describe("Financeiro: duas assinaturas", () => {
  it("lista a pessoa com a antiga primeiro; some quando a antiga é cancelada; cliente não lê", async () => {
    const chave = (await como<{ chave: string }>("anon", "SELECT public.admin_receita_entrar('dono@fc.test', 'senha-certa') AS v"))!.chave;
    const lista = () => como<{ email: string; assinaturas: { meses: number; valor: number }[] }[]>("anon", "SELECT public.admin_assinaturas_duplicadas('dono@fc.test', $1) AS v", [chave]);
    await pagaMensal(); await pagaAnual();
    expect(await lista()).toEqual([]); // troca silenciosa não é duplicada
    await db.exec("UPDATE public.assinatura_troca SET ativa = false WHERE moeda = 'BRL'");
    const [x] = (await lista())!;
    expect(x.email).toBe("ana@fc.test");
    expect(x.assinaturas.map((a) => [a.meses, a.valor])).toEqual([[1, 19.9], [12, 159.9]]);
    await cancela(TROCA);
    expect(await lista()).toEqual([]);
    await ligarBrasil();
    await expect(como("anon", "SELECT public.admin_assinaturas_duplicadas('', '') AS v")).rejects.toThrow(/unauthorized/);
  });
});

describe("só a própria pessoa lê", () => {
  const cfg = { apiKey: "teste", de: "FC <a@b.c>", responderPara: "r@b.c", appUrl: "https://app.exemplo", whatsapp: "https://wa.me/1" };
  let ultimo = "", destino = "";
  const f = (async (_u: string, o: RequestInit) => { const b = JSON.parse(String(o.body)); ultimo = /\d{6}/.exec(b.subject)![0]; destino = b.to[0]; return new Response(JSON.stringify({ id: "1" }), { status: 200 }); }) as unknown as typeof fetch;
  const ped = (o: object, origem = "9.9.9.9") => atender(o, { sb, cfg, origem, f });
  const pedir = (email = "ana@fc.test", origem?: string) => ped({ acao: "pedir", email, idioma: "pt-BR" }, origem);
  const confirmar = (codigo: string, email = "ana@fc.test") => ped({ acao: "confirmar", email, codigo });
  const lerMinha = (chave: string | null) => como<Record<string, unknown> | null>("anon", "SELECT public.minha_assinatura($1) AS v", [chave]);

  it("código certo vira chave e a chave só abre a assinatura do dono dela", async () => {
    await pagaMensal(); await aviso("compra_aprovada", { customer_email: "beto@fc.test", subscription_id: "cccccccc-0000-4000-8000-000000000003", product_sku: "KS10834", billing_interval: "monthly", amount: 12, acesso_valido_ate: dia(9) });
    expect((await pedir()).corpo).toEqual({ ok: true });
    expect(destino).toBe("ana@fc.test");
    expect((await confirmar(ultimo, "beto@fc.test")).corpo.ok).toBe(false); // código da Ana não serve para o Beto
    const r = await confirmar(ultimo);
    expect(r.corpo.chave).toMatch(/^[0-9a-f]{64}$/);
    expect(await lerMinha(r.corpo.chave!)).toMatchObject({ email: "ana@fc.test", plano: "br_mensal", sku: "KS10594", moeda: "BRL", valor: 19.9, meses: 1, renova: "sim" });
    expect((await confirmar(ultimo)).corpo.erro).toBe("vencido"); // uma vez só
    for (const c of [null, "", "ana@fc.test", "0".repeat(64)]) expect(await lerMinha(c)).toBeNull();
    // O banco não guarda o código nem a chave.
    const tudo = JSON.stringify([(await db.query("SELECT * FROM public.assinatura_codigos")).rows, (await db.query("SELECT * FROM public.assinatura_chaves")).rows]);
    expect(tudo).not.toContain(r.corpo.chave); expect(tudo).not.toContain(`"${ultimo}"`);
    await db.exec("DELETE FROM public.approved_emails WHERE email = 'ana@fc.test'");
    expect((await db.query("SELECT 1 FROM public.assinatura_chaves")).rows).toHaveLength(0);
  });
  it("renova: Pix, cancelada e sem número da assinatura", async () => {
    await aviso("compra_aprovada", { subscription_id: ANUAL, billing_interval: "yearly", payment_method: "pix", amount: 159.9, acesso_valido_ate: dia(365) });
    await pedir(); const { chave } = (await confirmar(ultimo)).corpo;
    expect((await lerMinha(chave!))!.renova).toBe("pix");
    await aviso("assinatura_cancelada", { subscription_id: ANUAL });
    expect((await lerMinha(chave!))!.renova).toBe("nao");
    await db.exec("UPDATE public.approved_emails SET assinatura_status = NULL; UPDATE public.receita_cobrancas SET assinatura = NULL");
    expect((await lerMinha(chave!))!.renova).toBe("nao_sei");
  });
  it("5 erros matam o código; 3 pedidos por hora; e-mail sem cadastro não recebe nada", async () => {
    await pagaMensal(); await pedir();
    const errado = ultimo === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect((await confirmar(errado)).corpo.erro).toBe("errado");
    expect((await confirmar(ultimo)).corpo.erro).toBe("vencido");
    await pedir(); await pedir();
    expect((await pedir()).corpo).toEqual({ ok: false, erro: "limite", detalhe: "espera" });
    destino = "";
    expect((await pedir("ninguem@fc.test")).corpo).toEqual({ ok: true });
    expect(destino).toBe("");
  });
  it("códigos não comem a cota dos e-mails da venda (85 por dia somados)", async () => {
    await pagaMensal(); await db.exec("INSERT INTO public.email_envios (tipo) SELECT 'boas_vindas' FROM generate_series(1, 85)");
    expect((await pedir()).corpo).toEqual({ ok: false, erro: "limite", detalhe: "limite" });
  });
  it("código de mais de 15 minutos não vale", async () => {
    await pagaMensal(); await pedir();
    await db.exec("UPDATE public.assinatura_codigos SET criado_em = now() - interval '16 minutes'");
    expect((await confirmar(ultimo)).corpo.erro).toBe("vencido");
  });
  it("tabelas e funções internas fechadas para o app", async () => {
    for (const papel of ["anon", "authenticated"]) for (const q of ["SELECT hash FROM public.assinatura_chaves", "SELECT hash FROM public.assinatura_codigos", "SELECT public.fc_assinaturas_vivas()", "SELECT public.fc_tem_outra_assinatura('a', 'b')", "SELECT public.fc_assinatura_trocada('a', 'b')", "SELECT public.fc_codigo_criar('a', 'b', 'c')", "SELECT public.fc_codigo_confirmar('a', 'b', 'c')"]) {
      await expect(como(papel, q), `${papel} ${q}`).rejects.toThrow(/permission denied/);
    }
  });
  it("e-mail do código nos 7 idiomas, com o código no assunto e sem marcador sobrando", () => {
    for (const l of IDIOMAS_EMAIL) {
      const m = emailDoCodigo("123456", l, "ana@fc.test", cfg);
      expect(m.assunto, l).toContain("123456"); expect(m.html, l).toContain("123456"); expect(m.html + m.texto, l).not.toMatch(/\{\w+\}/);
    }
    expect(new Set(Object.values(TEXTO_CODIGO).map((t) => t.texto)).size).toBe(7);
    expect(novoCodigo()).toMatch(/^\d{6}$/);
  });
});

describe("Meu plano: datas e bônus com os avisos de verdade", () => {
  const chaveDaAna = async () => { await db.query("INSERT INTO public.assinatura_chaves (hash, email, expira_em) VALUES (encode(extensions.digest($1, 'sha256'), 'hex'), 'ana@fc.test', now() + interval '1 day') ON CONFLICT DO NOTHING", ["a".repeat(64)]); };
  /** O webhook conta o mês a partir de agora: volta a validade para como ela estaria se a compra fosse de n dias atrás. */
  const haDias = (n: number) => db.query("UPDATE public.approved_emails SET expires_at = ((now() - make_interval(days => $1)) + interval '1 month')", [n]);
  const plano = async (c = "a".repeat(64)) => como<{ inicio: string; fim: string; cobranca: string | null; bonus: number | null } | null>("anon", "SELECT public.meu_plano($1) AS v", [c]);
  it("Brasil, mensal 3 dias depois foi para o anual: 1 ano + os dias que sobraram; a cobrança vem na data normal", async () => {
    await aviso("compra_aprovada", { subscription_id: MENSAL, billing_interval: "monthly", amount: 19.9, acesso_valido_ate: dia(27), event_time: new Date(Date.now() - 3 * DIA).toISOString() });
    await haDias(3); await chaveDaAna();
    expect(await plano()).toMatchObject({ bonus: null, cobranca: dia(27) });
    await pagaAnual();
    const p = (await plano())!;
    expect(p.inicio).toBe(dia(0)); expect(p.cobranca).toBe(dia(365));
    expect(p.bonus).toBeGreaterThanOrEqual(26); expect(p.bonus).toBeLessThanOrEqual(28);
    expect(Math.round((Date.parse(p.fim) - Date.parse(p.inicio)) / DIA)).toBeGreaterThanOrEqual(391);
    // Validade mexida à mão pelo suporte: a conta não fecha, então não fala em bônus.
    await db.exec("UPDATE public.approved_emails SET expires_at = expires_at + interval '40 days'");
    expect((await plano())!.bonus).toBeNull();
  });
  it("fora do Brasil: o bônus é o da conversão por valor que o KawaiPay mandou, não os dias do calendário", async () => {
    const fora = { product_sku: "KS10834", payment_method: "card" };
    await aviso("compra_aprovada", { ...fora, subscription_id: MENSAL, billing_interval: "monthly", amount: 12, acesso_valido_ate: dia(20), event_time: new Date(Date.now() - 10 * DIA).toISOString() });
    await haDias(10);
    await aviso("compra_aprovada", { ...fora, subscription_id: ANUAL, billing_interval: "yearly", amount: 108, acesso_valido_ate: dia(365 + 27) });
    await chaveDaAna();
    const p = (await plano())!;
    expect(p.fim).toBe(dia(392)); expect([26, 27]).toContain(p.bonus); // 27 dias pelo valor (20 no calendário)
  });
  it("só pela chave; primeira compra e renovação não têm bônus", async () => {
    await pagaMensal(); await chaveDaAna();
    await aviso("assinatura_renovada", { subscription_id: MENSAL, billing_interval: "monthly", amount: 19.9, acesso_valido_ate: dia(50), renewal_number: 2 });
    expect((await plano())!.bonus).toBeNull();
    for (const c of ["ana@fc.test", "", "0".repeat(64)]) expect(await plano(c)).toBeNull();
  });
  it("meses do plano: SQL e app leem igual", async () => {
    for (const p of ["br_mensal", "br_3m", "br_6m", "br_12m", "intl_mensal", "intl_3m", "intl_12m", "3 Meses", "6 Meses", "Anual", "Semestral", "adicional_idiomas", "bianual?", "x_1m", "", null])
      expect(await como("postgres", "SELECT public.fc_meses_do_plano($1) AS v", [p]), String(p)).toBe(mesesDoPlano(p));
  });
});

describe("aviso de vencimento", () => {
  const T = (x: string) => `${x}${"t".repeat(120)}`;
  const mandados: { token: string; titulo: string; texto: string; link: string }[] = [];
  const rodar = () => mandarVencimentos(sb, async (token, c) => { mandados.push({ token, ...c }); return { status: 200, tipo: "ok" }; });
  const ligar = () => db.exec("UPDATE public.vencimento_config SET ligado = true; UPDATE public.vencimento_horas SET de = 0, ate = 24");
  const inscrever = (token: string, lang = "pt-BR", email = "ana@fc.test") => db.query("INSERT INTO public.push_inscricoes (email, token, lang) VALUES ($1, $2, $3)", [email, token, lang]);
  /** Plano de 3 meses no cartão que vence (ou cobra) daqui a n dias. */
  const trimestral = (n: number, extra: Record<string, unknown> = {}) => aviso("compra_aprovada", { subscription_id: MENSAL, billing_interval: "quarterly", periodo_plano_meses: 3, amount: 49.9, acesso_valido_ate: dia(n), event_time: new Date(Date.now() - (91 - n) * DIA).toISOString(), ...extra });
  const venceEm = (n: number) => db.query("UPDATE public.approved_emails SET plan = 'br_3m', expires_at = ($1 || 'T23:59:59-03:00')::timestamptz", [dia(n)]);
  const faixa = (c: string | null = "a".repeat(64)) => como<{ ligado: boolean; aviso?: AvisoVencimento | null; confirmado?: boolean }>("anon", "SELECT public.aviso_vencimento($1) AS v", [c]);
  beforeEach(async () => { mandados.length = 0; await db.exec("DELETE FROM public.push_inscricoes; UPDATE public.vencimento_config SET ligado = false, etapas = '{7,3,1}'"); });

  it("nasce desligado: nada sai e a faixa não aparece", async () => {
    expect((await db.query<{ column_default: string }>("SELECT column_default FROM information_schema.columns WHERE table_name = 'vencimento_config' AND column_name = 'ligado'")).rows[0].column_default).toBe("false");
    await trimestral(7); await venceEm(7); await inscrever(T("a"));
    expect(await rodar()).toEqual({ pessoas: 0, entregues: 0 }); expect(await faixa()).toEqual({ ligado: false });
  });
  it("cartão: avisa que renova, na data da cobrança, sem pedir pagamento; 7, 3 e 1 dia, uma vez cada", async () => {
    await ligar(); await trimestral(7); await venceEm(7); await inscrever(T("a")); await inscrever(T("b"), "es");
    await rodar(); await rodar();
    expect(mandados).toHaveLength(2);
    expect(mandados.find((m) => m.token === T("a"))).toMatchObject({ titulo: expect.stringMatching(/^Seu plano renova em \d+ de/), link: "/meu-perfil/planos" });
    expect(mandados.find((m) => m.token === T("b"))!.titulo).toMatch(/^Tu plan se renueva el/);
    expect(mandados.map((m) => m.texto).join()).not.toMatch(/[Rr]enove|[Rr]enueva para/);
    for (const [n, total] of [[5, 2], [3, 4], [2, 4], [1, 6], [0, 6]]) {
      // O tempo passa: a mesma cobrança chega mais perto (o ciclo é a data, então ela também anda no registro).
      const anda = (await db.query<{ d: string }>("SELECT proxima_cobranca::text AS d FROM public.receita_cobrancas")).rows[0].d;
      await db.query("UPDATE public.receita_cobrancas SET proxima_cobranca = $1", [dia(n)]); await venceEm(n);
      await db.query("UPDATE public.vencimento_avisos SET ciclo = $1 WHERE ciclo = $2", [dia(n), anda]);
      await rodar(); expect(mandados, `faltam ${n}`).toHaveLength(total);
    }
  });
  it("cancelada: pede para renovar; amanhã tem texto próprio. Pix e atraso: texto neutro", async () => {
    await ligar(); await inscrever(T("a")); await trimestral(1); await venceEm(1);
    await db.exec("UPDATE public.approved_emails SET assinatura_status = 'cancelada'"); await rodar();
    expect(mandados.pop()).toMatchObject({ titulo: "Seu plano termina amanhã", texto: expect.stringContaining("Renove") });
    await db.exec("TRUNCATE public.vencimento_avisos; UPDATE public.approved_emails SET assinatura_status = 'atrasada'"); await rodar();
    expect(mandados.pop()).toMatchObject({ titulo: expect.stringMatching(/^Seu plano vence em/), texto: "Confira no Meu perfil." });
    await db.exec("TRUNCATE public.vencimento_avisos; UPDATE public.approved_emails SET assinatura_status = 'ativa'; UPDATE public.receita_cobrancas SET forma = 'pix'"); await rodar();
    expect(mandados.pop()!.titulo).toMatch(/^Seu plano vence em/);
  });
  it("mensal nunca recebe; vencido, bloqueado e longe do fim também não", async () => {
    await ligar(); await inscrever(T("a")); await trimestral(3); await venceEm(3);
    for (const q of ["plan = 'br_mensal'", "plan = 'intl_mensal'", "plan = 'br_3m', bloqueado = true", "bloqueado = false, expires_at = now() - interval '1 day'", "expires_at = NULL"]) {
      await db.exec(`UPDATE public.approved_emails SET ${q}`); await rodar(); expect(mandados, q).toHaveLength(0);
    }
    await venceEm(8); await db.query("UPDATE public.receita_cobrancas SET proxima_cobranca = $1", [dia(8)]); await rodar(); expect(mandados).toHaveLength(0);
  });
  it("renovou ou trocou entre a lista e o envio: sai da fila na hora", async () => {
    await ligar(); await inscrever(T("a")); await trimestral(3); await venceEm(3);
    const lista = (await sb.rpc("fc_vencimentos_agora", {})).data as { conta: string; aviso: AvisoVencimento }[]; expect(lista).toHaveLength(1);
    await aviso("assinatura_renovada", { subscription_id: MENSAL, billing_interval: "quarterly", periodo_plano_meses: 3, amount: 49.9, acesso_valido_ate: dia(94), renewal_number: 2 });
    expect((await sb.rpc("fc_vencimento_reservar", { _conta: lista[0].conta, _aviso: lista[0].aviso })).data).toBe(false);
    await rodar(); expect(mandados).toHaveLength(0);
  });
  it("fora da hora decente do idioma não manda", async () => {
    await ligar(); await inscrever(T("a")); await trimestral(3); await venceEm(3);
    await db.exec("UPDATE public.vencimento_horas SET de = (extract(hour FROM now() AT TIME ZONE fuso)::int + 2) % 23, ate = (extract(hour FROM now() AT TIME ZONE fuso)::int + 2) % 23 + 1"); await rodar(); expect(mandados).toHaveLength(0);
  });
  it("faixa: sem a chave, o servidor não diz se renova; e o aviso de uma conta não sai para outra", async () => {
    await ligar(); await trimestral(3); await venceEm(3);
    expect(await faixa(null)).toEqual({ ligado: true, etapas: [7, 3, 1], confirmado: false, aviso: null });
    for (const q of ["SELECT public.fc_vencimentos_agora()", "SELECT public.fc_vencimento(gen_random_uuid())", "SELECT * FROM public.fc_situacao_plano(gen_random_uuid())", "SELECT public.fc_vencimento_reservar(gen_random_uuid(), '{}')", "SELECT 1 FROM public.vencimento_avisos", "UPDATE public.vencimento_config SET ligado = true"])
      for (const papel of ["anon", "authenticated"]) await expect(como(papel, q), q).rejects.toThrow(/permission denied/);
  });
  it("7 idiomas, sem marcador sobrando", () => {
    for (const l of IDIOMAS_EMAIL) for (const tipo of ["termina", "renova", "neutro"] as const) for (const dias of [1, 3]) {
      const t = textoDoVencimento({ tipo, data: "2027-03-08", dias, etapa: 3 }, l); expect(t.titulo + t.texto, l).not.toMatch(/[{}]/);
      if (tipo !== "termina") expect(t.titulo, l).toMatch(/8/);
    }
  });
  it("o bloco VOLTAR ATRÁS desfaz e a migração entra de novo, desligada", async () => {
    const sql = ler("20270103010000_vencimento.sql"), volta = sql.slice(sql.indexOf("-- VOLTAR ATRÁS")).split("\n").slice(1).map((l) => l.replace(/^--\s?/, "")).filter((l) => !l.includes("cron.")).join("\n");
    await db.exec(volta); expect((await db.query("SELECT 1 FROM pg_class WHERE relname LIKE 'vencimento%'")).rows).toHaveLength(0);
    await db.exec(sql); expect(await faixa()).toEqual({ ligado: false });
  });
});
