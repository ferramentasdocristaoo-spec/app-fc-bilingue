// @vitest-environment node
/**
 * Migração 20261227010000 (setor Receita) rodada num Postgres de verdade em memória (PGlite), por cima da
 * 20261121010000 (admin pela sessão). Nomes e e-mails fictícios.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { lancamentoDoAviso } from "../../supabase/functions/purchase-webhook/receita";
import { lancamentosDoArquivo } from "../../scripts/receita-importar";

const raiz = path.resolve(__dirname, "../..");
const ler = (f: string) => readFileSync(path.join(raiz, "supabase/migrations", f), "utf8");
const sessaoAdmin = ler("20261121010000_admin_sessao_e_push.sql");
const receita = ler("20261227010000_receita.sql");

const BASE = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;
CREATE SCHEMA IF NOT EXISTS extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
CREATE SCHEMA IF NOT EXISTS auth;
CREATE TABLE auth.users (id uuid PRIMARY KEY, email text, email_confirmed_at timestamptz);
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS
  $f$ SELECT coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $f$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS
  $f$ SELECT nullif(auth.jwt() ->> 'sub', '')::uuid $f$;
GRANT USAGE ON SCHEMA auth, extensions, public TO anon, authenticated, service_role;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA auth TO anon, authenticated, service_role;
-- O Supabase dá privilégios padrão em tabela nova para anon/authenticated: imita isso.
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;

CREATE TABLE public.approved_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE NOT NULL, bloqueado boolean NOT NULL DEFAULT false,
  expires_at timestamptz, plan text, sku text, idiomas_liberados boolean NOT NULL DEFAULT false,
  assinatura_status text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz);
CREATE TABLE public.admin_users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL UNIQUE, password_hash text NOT NULL);
CREATE TABLE public.sku_plans (sku text, plan_name text NOT NULL, months integer NOT NULL DEFAULT 1, unlocks_languages boolean);
CREATE TABLE public.usage_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, tool text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.email_envios (id bigserial PRIMARY KEY, criado_em timestamptz DEFAULT now(), tipo text, assunto text, status text, origem text, para text);
INSERT INTO public.sku_plans VALUES ('KS10594', 'br_mensal', 1, false), ('2c52d1a5-e569-438c-b358-bc7289f0fba2', 'br_mensal', 1, false),
  ('KS10834', 'intl_mensal', 1, false), ('KS10876', 'idioma_en', 0, false);
INSERT INTO public.admin_users (email, password_hash) VALUES ('dono@fc.test', extensions.crypt('senha-certa', extensions.gen_salt('bf')));
INSERT INTO auth.users VALUES
  ('11111111-1111-1111-1111-111111111111', 'dono@fc.test', now()),
  ('22222222-2222-2222-2222-222222222222', 'cliente@fc.test', now());
`;

let db: PGlite;
const DONO = { sub: "11111111-1111-1111-1111-111111111111", email: "dono@fc.test", role: "authenticated" };
const CLIENTE = { sub: "22222222-2222-2222-2222-222222222222", email: "cliente@fc.test", role: "authenticated" };

async function como<T = Record<string, unknown>>(papel: "anon" | "authenticated" | "service_role", claims: Record<string, unknown> | null, sql: string, params: unknown[] = []) {
  return db.transaction(async (tx) => {
    await tx.query(`SELECT set_config('request.jwt.claims', $1, true)`, [claims ? JSON.stringify(claims) : ""]);
    await tx.exec(`SET LOCAL ROLE ${papel}`);
    return (await tx.query<T>(sql, params)).rows;
  });
}
const registrar = async (l: Record<string, unknown>, simular = false) =>
  (await como<{ r: { resultado: string; cobranca_id?: number } }>("service_role", null, "SELECT public.receita_registrar($1::jsonb, $2) AS r", [JSON.stringify(l), simular]))[0].r;
const cobranca = async (where: string, params: unknown[] = []) =>
  (await db.query<Record<string, unknown>>(`SELECT * FROM public.receita_cobrancas WHERE ${where}`, params)).rows;
const adminRpc = async <T = unknown>(sql: string, params: unknown[] = []) => (await como<{ v: T }>("authenticated", DONO, sql, params))[0].v;

const agora = Date.now();
const iso = (diasAtras: number) => new Date(agora - diasAtras * 86_400_000).toISOString();
// Dia de Brasília (UTC−3), como o painel conta.
const dia = (diasAFrente: number) => new Date(agora + diasAFrente * 86_400_000 - 3 * 3_600_000).toISOString().slice(0, 10);

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(BASE);
  await db.exec(sessaoAdmin);
  await db.exec("UPDATE public.admin_users SET user_id = '11111111-1111-1111-1111-111111111111' WHERE email = 'dono@fc.test'");
  await db.exec(receita);
  await db.exec(receita); // idempotente
}, 60_000);

describe("receita_registrar: uma linha por cobrança, nunca soma duas vezes", () => {
  it("compra aprovada vira cobrança paga, com plano e moeda pelo SKU", async () => {
    await db.exec(`INSERT INTO public.approved_emails (email, plan, sku, expires_at, assinatura_status) VALUES ('ana@fc.test', 'br_mensal', 'KS10594', now() + interval '20 days', 'ativa')`);
    const r = await registrar({
      classe: "pago", evento: "compra_aprovada", email: "Ana@FC.test", pedido: "KP0001", pedido_uuid: "u-1", assinatura: "sub-ana",
      candidatos: ["KS10594", "2c52d1a5-e569-438c-b358-bc7289f0fba2"], valor: 19.9, forma: "card", periodo_meses: 1,
      valido_ate: dia(20), ocorreu_em: iso(10), nome: "Ana Exemplo", telefone: "5511900000001", utm: { source: "fb" },
    });
    expect(r.resultado).toBe("novo");
    const [c] = await cobranca("pedido = 'KP0001'");
    expect(c).toMatchObject({ email: "ana@fc.test", status: "paga", tipo: "primeira", plano: "br_mensal", moeda: "BRL", valor: "19.90", periodo_meses: 1 });
  });

  it("aviso repetido (mesmo pedido e evento) não grava de novo; a importação do mesmo pedido também não", async () => {
    const l = { classe: "pago", evento: "compra_aprovada", email: "ana@fc.test", pedido: "KP0001", candidatos: ["KS10594"], valor: 19.9, ocorreu_em: iso(10) };
    expect((await registrar(l)).resultado).toBe("repetido");
    expect((await registrar({ ...l, evento: "importacao", origem: "importacao" })).resultado).toBe("repetido");
    expect(await cobranca("lower(email) = 'ana@fc.test'")).toHaveLength(1);
  });

  it("renovação com pedido novo vira outra cobrança; reenvio com renovacao_numero recalculado NÃO soma de novo", async () => {
    const renov = { classe: "pago", evento: "assinatura_renovada", email: "ana@fc.test", pedido: "KP0002", assinatura: "sub-ana", renovacao_numero: 1, candidatos: ["KS10594"], valor: 19.9, ocorreu_em: iso(1) };
    expect((await registrar(renov)).resultado).toBe("novo");
    // A KawaiPay recalcula renovacao_numero a cada envio: o mesmo pedido reenviado com 2 é o mesmo dinheiro.
    expect((await registrar({ ...renov, renovacao_numero: 2 })).resultado).toBe("repetido");
    // Renovação avisada com o número do pedido da 1ª compra: outra cobrança.
    expect((await registrar({ ...renov, pedido: "KP0001", renovacao_numero: 2, ocorreu_em: iso(0), valido_ate: dia(30) })).resultado).toBe("novo");
    const r = await cobranca("lower(email) = 'ana@fc.test' ORDER BY criada_em");
    expect(r.map((x) => [x.chave, x.tipo])).toEqual([["KP0001", "primeira"], ["KP0002", "renovacao"], [`KP0001:renovacao:${dia(30)}`, "renovacao"]]);
  });

  it("aviso igual em paralelo grava uma vez só", async () => {
    const l = { classe: "pago", email: "par@fc.test", pedido: "KP-PAR", candidatos: ["KS10594"], valor: 19.9, ocorreu_em: iso(2) };
    const rs = await Promise.allSettled([registrar(l), registrar(l)]);
    expect(rs.filter((x) => x.status === "fulfilled").length).toBeGreaterThan(0);
    expect(await cobranca("pedido = 'KP-PAR'")).toHaveLength(1);
  });

  it("importação parecida (mesmo e-mail, valor e minuto, outro número) não duplica", async () => {
    const r = await registrar({ classe: "pago", email: "ana@fc.test", pedido: "OUTRO-NUM", candidatos: ["KS10594"], valor: 19.9, moeda: "BRL", ocorreu_em: iso(10), origem: "importacao" });
    expect(r.resultado).toBe("parecido");
  });

  it("simular não grava nada", async () => {
    const antes = (await db.query<{ n: number }>("SELECT count(*)::int n FROM public.receita_cobrancas")).rows[0].n;
    expect((await registrar({ classe: "pago", email: "novo@fc.test", pedido: "KP9999", candidatos: ["KS10594"], valor: 19.9 }, true)).resultado).toBe("novo");
    expect((await db.query<{ n: number }>("SELECT count(*)::int n FROM public.receita_cobrancas")).rows[0].n).toBe(antes);
  });

  it("Pix gerado → em aberto; pago depois → paga; Pix expirado atrasado não rebaixa", async () => {
    await registrar({ classe: "aberto", evento: "pix_gerado", email: "bia@fc.test", pedido: "KP0100", candidatos: ["KS10594"], valor: 49.9, forma: "pix", ocorreu_em: iso(3) });
    expect((await cobranca("pedido = 'KP0100'"))[0].status).toBe("em_aberto");
    await registrar({ classe: "pago", evento: "compra_aprovada", email: "bia@fc.test", pedido: "KP0100", candidatos: ["KS10594"], valor: 49.9, periodo_meses: 3, ocorreu_em: iso(3) });
    await registrar({ classe: "expirado", evento: "pix_expirado", email: "bia@fc.test", pedido: "KP0100", candidatos: ["KS10594"], ocorreu_em: iso(2) });
    const [c] = await cobranca("pedido = 'KP0100'");
    expect(c).toMatchObject({ status: "paga", plano: "br_3m" });
    expect(c.paga_em).not.toBeNull();
  });

  it("recusa (sem pagamento) fica recusada; reembolso e chargeback marcam a devolução", async () => {
    await registrar({ classe: "recusa", evento: "compra_recusada", email: "caio@fc.test", pedido: "KP0200", candidatos: ["KS10594"], valor: 19.9, forma: "card" });
    expect((await cobranca("pedido = 'KP0200'"))[0].status).toBe("recusada");
    await registrar({ classe: "pago", email: "dan@fc.test", pedido: "KP0300", candidatos: ["KS10594"], valor: 19.9, ocorreu_em: iso(5) });
    await registrar({ classe: "reembolso", evento: "reembolso", email: "dan@fc.test", pedido: "KP0300", candidatos: ["KS10594"] });
    const [c] = await cobranca("pedido = 'KP0300'");
    expect(c.status).toBe("reembolsada");
    expect(c.devolvida_em).not.toBeNull();
    await registrar({ classe: "chargeback", email: "dan@fc.test", pedido: "KP0300", candidatos: ["KS10594"] });
    expect((await cobranca("pedido = 'KP0300'"))[0].status).toBe("contestada");
  });

  it("bump: vira cobrança própria; o aviso do pedido do bump não duplica e o reembolso dele acha a linha", async () => {
    await registrar({
      classe: "pago", email: "eva@fc.test", pedido: "KP0400", candidatos: ["KS10594"], valor: 19.9, ocorreu_em: iso(1),
      itens: [{ produto_id: "2eea6e7e", sku: "KS10876", nome: "Inglês", valor: 29.9, status: "paid" }],
    });
    const [item] = await cobranca("chave = 'KP0400:item:2eea6e7e'");
    expect(item).toMatchObject({ tipo: "pacote", status: "paga", valor: "29.90", moeda: "BRL", plano: "idioma_en" });
    expect((await registrar({ classe: "pago", email: "eva@fc.test", pedido: "KP0401", candidatos: ["KS10876", "2eea6e7e"], valor: 29.9, ocorreu_em: iso(1) })).resultado).toBe("repetido");
    await registrar({ classe: "reembolso", email: "eva@fc.test", pedido: "KP0401", candidatos: ["KS10876"] });
    expect((await cobranca("chave = 'KP0400:item:2eea6e7e'"))[0].status).toBe("reembolsada");
    expect((await cobranca("chave = 'KP0400'"))[0].status).toBe("paga"); // a assinatura continua paga
  });

  it("intl: moeda vem do lançamento (USD) e nunca é somada ao real", async () => {
    await registrar({ classe: "pago", email: "fred@fc.test", pedido: "KP0500", candidatos: ["KS10834"], valor: 9.9, moeda: "USD", periodo_meses: 12, ocorreu_em: iso(0) });
    expect((await cobranca("pedido = 'KP0500'"))[0]).toMatchObject({ moeda: "USD", plano: "intl_12m" });
  });

  it("produto que não é do FC (ex.: e-book da Livraria na mesma loja) fica fora da receita", async () => {
    expect(await registrar({ classe: "pago", email: "gil@fc.test", pedido: "KP0600", candidatos: ["X-EBOOK"], valor: 10, ocorreu_em: iso(0) })).toMatchObject({ resultado: "ignorado", motivo: "produto_fora_do_fc" });
    expect(await cobranca("pedido = 'KP0600'")).toHaveLength(0);
    // Produto do FC ainda fora do sku_plans (ex.: idiomas antes do SQL de 24/12): entra pelo produto_fc.
    expect((await registrar({ classe: "pago", email: "gil@fc.test", pedido: "KP0601", candidatos: ["KS10877"], produto_fc: true, moeda: "BRL", valor: 29.9, ocorreu_em: iso(0) })).resultado).toBe("novo");
  });

  it("cartão recusado e depois Pix gerado no mesmo pedido: fica em aberto (vale o último)", async () => {
    await registrar({ classe: "recusa", email: "rec@fc.test", pedido: "KP-REC", candidatos: ["KS10594"], valor: 19.9 });
    await registrar({ classe: "aberto", email: "rec@fc.test", pedido: "KP-REC", candidatos: ["KS10594"], valor: 19.9 });
    expect((await cobranca("pedido = 'KP-REC'"))[0].status).toBe("em_aberto");
  });

  it("pendência fecha com qualquer pagamento de assinatura do e-mail (mesmo por outro checkout)", async () => {
    await registrar({ classe: "atraso", email: "nova@fc.test", assinatura: "sub-velha", candidatos: ["KS10594"], valor: 19.9, valido_ate: dia(-3), ocorreu_em: iso(2) });
    await registrar({ classe: "pago", email: "nova@fc.test", pedido: "KP-NOVA", assinatura: "sub-nova", candidatos: ["KS10594"], valor: 19.9, ocorreu_em: iso(0) });
    expect((await cobranca("lower(email) = 'nova@fc.test' AND tipo = 'pendencia'"))[0].status).toBe("regularizada");
  });

  it("atrasada abre pendência com link; repetida não duplica; renovação paga regulariza", async () => {
    await db.exec(`INSERT INTO public.approved_emails (email, plan, sku, expires_at, assinatura_status) VALUES ('hugo@fc.test', 'br_mensal', 'KS10594', now() - interval '2 days', 'atrasada')`);
    await registrar({ classe: "pago", email: "hugo@fc.test", pedido: "KP0700", assinatura: "sub-hugo", candidatos: ["KS10594"], valor: 19.9, ocorreu_em: iso(32) });
    const atraso = { classe: "atraso", evento: "assinatura_atrasada", email: "hugo@fc.test", pedido: "KP0700", assinatura: "sub-hugo", candidatos: ["KS10594"], valido_ate: dia(-2), vence_em: dia(-2), link_pagamento: "https://www.asaas.com/i/exemplo", ocorreu_em: iso(1) };
    expect((await registrar(atraso)).resultado).toBe("novo");
    expect((await registrar(atraso)).resultado).toBe("repetido");
    const [p] = await cobranca("tipo = 'pendencia' AND lower(email) = 'hugo@fc.test'");
    expect(p).toMatchObject({ status: "vencida", valor: "19.90", moeda: "BRL", link_pagamento: "https://www.asaas.com/i/exemplo", situacao_assinatura: "atrasada" });
    // Suspensão do mesmo período: mesma pendência, marcada como suspensa.
    expect((await registrar({ ...atraso, classe: "suspensao", evento: "assinatura_suspensa" })).resultado).toBe("atualizado");
    expect((await cobranca("tipo = 'pendencia' AND lower(email) = 'hugo@fc.test'"))[0].situacao_assinatura).toBe("suspensa");
    // Assinantes: aparece como atrasado, com dias e valor.
    const lista = await adminRpc<Array<Record<string, unknown>>>("SELECT public.admin_receita_assinantes('', '') AS v");
    const hugo = lista.find((x) => x.email === "hugo@fc.test")!;
    expect(hugo).toMatchObject({ situacao: "atrasado", pend_valor: 19.9, pend_link: "https://www.asaas.com/i/exemplo" });
    expect(hugo.dias_atraso).toBe(2);
    await registrar({ classe: "pago", evento: "assinatura_renovada", email: "hugo@fc.test", pedido: "KP0701", assinatura: "sub-hugo", renovacao_numero: 1, candidatos: ["KS10594"], valor: 19.9, ocorreu_em: iso(0) });
    expect((await cobranca("tipo = 'pendencia' AND lower(email) = 'hugo@fc.test'"))[0].status).toBe("regularizada");
  });

  it("cancelamento fecha a pendência e conta como cancelada no mês", async () => {
    await registrar({ classe: "atraso", email: "ivo@fc.test", assinatura: "sub-ivo", candidatos: ["KS10594"], valor: 19.9, valido_ate: dia(-1), ocorreu_em: iso(0) });
    await registrar({ classe: "cancelamento", evento: "assinatura_cancelada", email: "ivo@fc.test", assinatura: "sub-ivo", candidatos: ["KS10594"], ocorreu_em: iso(0) });
    expect((await cobranca("lower(email) = 'ivo@fc.test'"))[0].status).toBe("cancelada");
    const resumo = await adminRpc<{ mes: { canceladas: number }; moedas: Array<{ moeda: string; serie: Array<{ dia: string }> }> }>("SELECT public.admin_receita_resumo('', '') AS v");
    expect(resumo.mes.canceladas).toBeGreaterThanOrEqual(1);
    // O dia do gráfico sai como data pura (AAAA-MM-DD), sem hora (senão o navegador mostra o dia anterior).
    expect(resumo.moedas[0].serie.at(-1)!.dia).toBe(dia(0));
  });

  it("dados inválidos são ignorados sem erro", async () => {
    expect((await registrar({ classe: "pago", email: "sem-arroba" })).resultado).toBe("ignorado");
    expect((await registrar({ classe: "carrinho", email: "x@fc.test" })).resultado).toBe("ignorado");
  });
});

describe("leitura do Admin", () => {
  it("resumo separa as moedas, conta só pagas e deixa contas de teste de fora", async () => {
    await registrar({ classe: "pago", email: "dono@fc.test", pedido: "KP-TESTE", candidatos: ["KS10594"], valor: 19.9, ocorreu_em: iso(0) });
    const r = await adminRpc<{ tem_dados: boolean; moedas: Array<{ moeda: string; mes: number; hoje: number; serie: unknown[] }>; teste_cobrancas: number }>("SELECT public.admin_receita_resumo('', '') AS v");
    expect(r.tem_dados).toBe(true);
    const brl = r.moedas.find((m) => m.moeda === "BRL")!;
    const usd = r.moedas.find((m) => m.moeda === "USD")!;
    expect(usd.hoje).toBe(9.9);
    expect(brl.serie).toHaveLength(30);
    // R$ de hoje: renovações da Ana e do Hugo (19,90 cada) + idioma do Gil (29,90) + 1ª compra da Nova (19,90);
    // a conta do dono (19,90) não entra.
    expect(brl.hoje).toBeCloseTo(89.6, 2);
    expect(r.teste_cobrancas).toBe(1);
    expect(r.moedas[0].moeda).toBe("BRL");
  });

  it("faturas filtram por status, moeda e busca", async () => {
    const v = await adminRpc<{ total: number; linhas: Array<{ pedido: string; status: string }> }>(
      "SELECT public.admin_receita_faturas('', '', 'reembolsada', NULL, NULL, NULL, '', 50, 0) AS v");
    expect(v.linhas.every((l) => l.status === "reembolsada")).toBe(true);
    const usd = await adminRpc<{ total: number }>("SELECT public.admin_receita_faturas('', '', 'todas', NULL, NULL, 'usd', '', 50, 0) AS v");
    expect(usd.total).toBe(1);
    const busca = await adminRpc<{ linhas: Array<{ email: string }> }>("SELECT public.admin_receita_faturas('', '', 'todas', NULL, NULL, NULL, 'Ana Ex', 50, 0) AS v");
    expect(busca.linhas.length).toBeGreaterThan(0);
    expect(busca.linhas.every((l) => l.email === "ana@fc.test")).toBe(true);
  });

  it("ficha do cliente junta cobranças, eventos, uso e e-mails", async () => {
    await db.exec(`INSERT INTO public.usage_logs (email, tool, created_at) VALUES ('ana@fc.test', 'Bíblia', now() - interval '1 day'), ('ana@fc.test', 'Oficina', now())`);
    await db.exec(`INSERT INTO public.email_envios (tipo, assunto, status, origem, para) VALUES ('boas_vindas', 'Seu acesso', 'entregue', 'venda', 'ana@fc.test')`);
    const f = await adminRpc<{ cobrancas: unknown[]; eventos: unknown[]; ferramentas: unknown[]; emails: unknown[]; assinante: { usos_30d: number; situacao: string } }>(
      "SELECT public.admin_receita_cliente('', '', 'ANA@fc.test') AS v");
    expect(f.cobrancas.length).toBe(3);
    expect(f.eventos.length).toBeGreaterThanOrEqual(3);
    expect(f.ferramentas.length).toBe(2);
    expect(f.emails.length).toBe(1);
    expect(f.assinante).toMatchObject({ usos_30d: 2, situacao: "em_dia" });
  });

  it("uso: ferramentas de quem paga", async () => {
    const u = await adminRpc<{ ferramentas: Array<{ ferramenta: string }> }>("SELECT public.admin_receita_uso('', '', 30) AS v");
    expect(u.ferramentas.map((x) => x.ferramenta).sort()).toEqual(["Bíblia", "Oficina"]);
  });

  it("login antigo (e-mail + senha certa) NÃO abre a Receita: só a sessão de admin", async () => {
    await expect(como("anon", null, "SELECT public.admin_receita_resumo('dono@fc.test', 'senha-certa') AS v")).rejects.toThrow(/permission denied/);
    await expect(como("authenticated", CLIENTE, "SELECT public.admin_receita_resumo('dono@fc.test', 'senha-certa') AS v")).rejects.toThrow(/unauthorized/);
  });

  it("link de fatura de domínio estranho não é gravado", async () => {
    await registrar({ classe: "atraso", email: "zeca@fc.test", assinatura: "sub-zeca", candidatos: ["KS10594"], valor: 19.9, valido_ate: dia(-1), link_pagamento: "https://asaas.com.golpe.net/i/1" });
    expect((await cobranca("lower(email) = 'zeca@fc.test'"))[0].link_pagamento).toBeNull();
  });
});

describe("permissões: ninguém além do admin lê nada", () => {
  const RPCS = [
    "SELECT public.admin_receita_resumo('', '')",
    "SELECT public.admin_receita_faturas('', '', 'todas', NULL, NULL, NULL, '', 50, 0)",
    "SELECT public.admin_receita_assinantes('', '')",
    "SELECT public.admin_receita_uso('', '', 30)",
    "SELECT public.admin_receita_cliente('', '', 'ana@fc.test')",
  ];
  it("anônimo e cliente logado recebem 'unauthorized' nas RPCs (senha errada também)", async () => {
    for (const sql of RPCS) {
      await expect(como("anon", null, sql), sql).rejects.toThrow(/permission denied/);
      await expect(como("authenticated", CLIENTE, sql), sql).rejects.toThrow(/unauthorized/);
    }
    await expect(como("anon", null, "SELECT public.admin_receita_resumo('dono@fc.test', 'errada')")).rejects.toThrow(/permission denied/);
  });

  it("tabelas fechadas para anon e authenticated (nem o admin lê direto: só pelas RPCs)", async () => {
    for (const t of ["receita_cobrancas", "receita_eventos", "receita_contas_teste"]) {
      for (const [papel, claims] of [["anon", null], ["authenticated", CLIENTE], ["authenticated", DONO]] as const) {
        await expect(como(papel, claims, `SELECT * FROM public.${t}`), `${papel} ${t}`).rejects.toThrow(/permission denied/);
      }
      await expect(como("anon", null, `INSERT INTO public.${t} DEFAULT VALUES`)).rejects.toThrow(/permission denied/);
    }
  });

  it("só o service_role grava (receita_registrar) e as funções internas não são chamáveis de fora", async () => {
    for (const papel of ["anon", "authenticated"] as const) {
      await expect(como(papel, papel === "authenticated" ? DONO : null, "SELECT public.receita_registrar('{}'::jsonb, false)")).rejects.toThrow(/permission denied/);
      await expect(como(papel, null, "SELECT * FROM public.receita_assinantes_base()")).rejects.toThrow(/permission denied/);
      await expect(como(papel, null, "SELECT public.receita_num('1')")).rejects.toThrow(/permission denied/);
      await expect(como(papel, null, "SELECT nextval('public.receita_cobrancas_id_seq')")).rejects.toThrow(/permission denied/);
      await expect(como(papel, null, "SELECT public.receita_eh_teste('x@fc.test')")).rejects.toThrow(/permission denied/);
    }
  });
});

describe("importação ponta a ponta (webhook + arquivo exportado)", () => {
  const venda = (n: string, o: Record<string, unknown> = {}) => ({
    order_number: n, created_at: "2026-11-10T12:00:00Z", paid_at: "2026-11-10T12:01:00Z", status: "paid", method: "pix", gateway: "asaas",
    currency: "BRL", amount: 89.9, product: { id: 10609, name: "FC" }, items: [], customer: { name: "Rute Exemplo", email: "rute@fc.test" }, ...o,
  });

  it("o que o webhook já gravou não entra de novo; rodar a importação duas vezes também não soma", async () => {
    // O webhook gravou o KP-I1 (aviso real).
    const aviso = { events: [{ event_key: "compra_aprovada", data: { order_id: "KP-I1", customer_email: "rute@fc.test", product_sku: "KS10594",
      amount: 89.9, payment_method: "pix", event_time: "2026-11-10T12:01:00Z", billing_interval: "semiannual" } }] };
    expect((await registrar(lancamentoDoAviso(aviso) as unknown as Record<string, unknown>)).resultado).toBe("novo");
    const arquivo = [{ data: [venda("KP-I1"), venda("KP-I2", { paid_at: "2026-12-01T10:00:00Z", status: "refunded", refunded_at: "2026-12-02T10:00:00Z" })] }, { data: [venda("KP-I2", { paid_at: "2026-12-01T10:00:00Z", status: "refunded", refunded_at: "2026-12-02T10:00:00Z" })] }];
    const { lancamentos, repetidasNoArquivo } = lancamentosDoArquivo(arquivo);
    expect(repetidasNoArquivo).toBe(2);
    const sim = [];
    for (const l of lancamentos) sim.push((await registrar(l as unknown as Record<string, unknown>, true)).resultado);
    expect(sim).toEqual(["repetido", "novo", "novo"]);
    expect(await cobranca("lower(email) = 'rute@fc.test'")).toHaveLength(1); // simulação não gravou
    for (const l of lancamentos) await registrar(l as unknown as Record<string, unknown>);
    for (const l of lancamentos) expect((await registrar(l as unknown as Record<string, unknown>)).resultado).toBe("repetido");
    const linhas = await cobranca("lower(email) = 'rute@fc.test' ORDER BY pedido");
    expect(linhas.map((x) => [x.pedido, x.status, x.plano, x.adquirente])).toEqual([["KP-I1", "paga", "br_6m", null], ["KP-I2", "reembolsada", "br_6m", "asaas"]]);
  });
});
