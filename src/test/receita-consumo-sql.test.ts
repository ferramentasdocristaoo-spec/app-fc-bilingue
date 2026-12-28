// @vitest-environment node
/**
 * Migração 20261228010000 (Receita etapa 2: consumo) num Postgres de verdade em memória (PGlite), por cima da
 * 20261121010000 (admin pela sessão) e da 20261227010000 (Receita). Nomes e e-mails fictícios.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";

const raiz = path.resolve(__dirname, "../..");
const ler = (f: string) => readFileSync(path.join(raiz, "supabase/migrations", f), "utf8");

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
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO anon, authenticated, service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO anon, authenticated, service_role;

CREATE TABLE public.approved_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE NOT NULL, bloqueado boolean NOT NULL DEFAULT false,
  expires_at timestamptz, plan text, sku text, idiomas_liberados boolean NOT NULL DEFAULT false,
  assinatura_status text, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz);
CREATE TABLE public.admin_users (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL UNIQUE, password_hash text NOT NULL);
CREATE TABLE public.sku_plans (sku text, plan_name text NOT NULL, months integer NOT NULL DEFAULT 1, unlocks_languages boolean);
CREATE TABLE public.usage_logs (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text NOT NULL, tool text NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.email_envios (id bigserial PRIMARY KEY, criado_em timestamptz DEFAULT now(), tipo text, assunto text, status text, origem text, para text);
INSERT INTO public.admin_users (email, password_hash) VALUES ('dono@fc.test', extensions.crypt('senha-certa', extensions.gen_salt('bf')));
INSERT INTO auth.users VALUES
  ('11111111-1111-1111-1111-111111111111', 'dono@fc.test', now()),
  ('22222222-2222-2222-2222-222222222222', 'ana@fc.test', now());
INSERT INTO public.approved_emails (email, expires_at, plan) VALUES
  ('ana@fc.test', now() + interval '20 days', 'br_mensal'), ('beto@fc.test', now() + interval '20 days', 'br_mensal');
INSERT INTO public.approved_emails (email, bloqueado) VALUES ('bloqueado@fc.test', true);
`;

let db: PGlite;
const DONO = { sub: "11111111-1111-1111-1111-111111111111", email: "dono@fc.test", role: "authenticated" };
const ANA = { sub: "22222222-2222-2222-2222-222222222222", email: "ana@fc.test", role: "authenticated" };

async function como<T = Record<string, unknown>>(papel: "anon" | "authenticated" | "service_role", claims: Record<string, unknown> | null, sql: string, params: unknown[] = []) {
  return db.transaction(async (tx) => {
    await tx.query(`SELECT set_config('request.jwt.claims', $1, true)`, [claims ? JSON.stringify(claims) : ""]);
    await tx.exec(`SET LOCAL ROLE ${papel}`);
    return (await tx.query<T>(sql, params)).rows;
  });
}
const registrar = async (email: string | null, eventos: unknown, claims: Record<string, unknown> | null = null, papel: "anon" | "authenticated" = "anon") =>
  (await como<{ n: number }>(papel, claims, "SELECT public.registrar_uso($1, $2::jsonb) AS n", [email, JSON.stringify(eventos)]))[0].n;
const linhas = async (where = "true", params: unknown[] = []) =>
  (await db.query<Record<string, unknown>>(`SELECT * FROM public.uso_eventos WHERE ${where} ORDER BY id`, params)).rows;
const consumo = async (email: string) =>
  (await como<{ v: Record<string, unknown> }>("authenticated", DONO, "SELECT public.admin_receita_consumo('', '', $1) AS v", [email]))[0].v;

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(BASE);
  await db.exec(ler("20261121010000_admin_sessao_e_push.sql"));
  await db.exec("UPDATE public.admin_users SET user_id = '11111111-1111-1111-1111-111111111111' WHERE email = 'dono@fc.test'");
  await db.exec(ler("20261227010000_receita.sql"));
  await db.exec(ler("20261228010000_receita_consumo.sql"));
  await db.exec(ler("20261228010000_receita_consumo.sql")); // idempotente
});
beforeEach(async () => { await db.exec("DELETE FROM public.uso_eventos; DELETE FROM public.usage_logs;"); });

describe("registrar_uso (o app grava)", () => {
  it("grava ação com e-mail liberado; nunca guarda conteúdo (detalhe só no capítulo, no formato livro:capítulo)", async () => {
    const n = await registrar("Ana@FC.test ", [
      { acao: "esboco_montado", ia_gerada: true, detalhe: "Tema: a graça de Deus" },
      { acao: "capitulo_concluido", detalhe: "genesis:5" },
      { acao: "capitulo_concluido", detalhe: "texto livre qualquer" },
      { acao: "mural_pedido", detalhe: "pedido de oração" },
      { acao: "acao_inventada" },
      "lixo",
    ]);
    expect(n).toBe(4);
    const r = await linhas();
    expect(r.map((x) => [x.email, x.acao, x.detalhe])).toEqual([
      ["ana@fc.test", "esboco_montado", null], ["ana@fc.test", "capitulo_concluido", "genesis:5"],
      ["ana@fc.test", "capitulo_concluido", null], ["ana@fc.test", "mural_pedido", null],
    ]);
    expect(r[0].ia_gerada).toBe(true);
    expect(r[3].ia_gerada).toBeNull();
    expect(r[0].via).toBe("app");
  });

  it("com sessão, o e-mail vem da sessão (o informado pelo navegador é ignorado)", async () => {
    await registrar("beto@fc.test", [{ acao: "pdf_gerado" }], ANA, "authenticated");
    const r = await linhas();
    expect(r.map((x) => [x.email, x.via])).toEqual([["ana@fc.test", "sessao"]]);
  });

  it("e-mail sem acesso, bloqueado ou inválido: não grava nada e não dá erro", async () => {
    expect(await registrar("estranho@fc.test", [{ acao: "pdf_gerado" }])).toBe(0);
    expect(await registrar("bloqueado@fc.test", [{ acao: "pdf_gerado" }])).toBe(0);
    expect(await registrar("sem-arroba", [{ acao: "pdf_gerado" }])).toBe(0);
    expect(await registrar(null, [{ acao: "pdf_gerado" }])).toBe(0);
    expect(await registrar("ana@fc.test", { acao: "pdf_gerado" })).toBe(0);
    expect(await linhas()).toHaveLength(0);
  });

  it("limite de volume: 20 por chamada e 120 em 10 minutos", async () => {
    const muitos = Array.from({ length: 30 }, () => ({ acao: "mural_orou" }));
    expect(await registrar("ana@fc.test", muitos)).toBe(20);
    for (let i = 0; i < 6; i++) await registrar("ana@fc.test", muitos);
    expect((await linhas()).length).toBe(120);
    expect(await registrar("ana@fc.test", muitos)).toBe(0);
    // Outra pessoa não é afetada.
    expect(await registrar("beto@fc.test", [{ acao: "mural_orou" }])).toBe(1);
  });

  it("sessão: uma linha por sessão; a duração só cresce (e tem teto)", async () => {
    const s = { acao: "sessao", sessao: "abcDEF123456", aparelho: "celular", sistema: "android", instalado: true };
    await registrar("ana@fc.test", [{ ...s, duracao_seg: 0 }]);
    await registrar("ana@fc.test", [{ ...s, duracao_seg: 600 }]);
    await registrar("ana@fc.test", [{ ...s, duracao_seg: 300 }]);
    await registrar("ana@fc.test", [{ ...s, sessao: "outraSessao99", aparelho: "geladeira", sistema: "x", duracao_seg: 999999 }]);
    await registrar("ana@fc.test", [{ acao: "sessao", sessao: "curta" }]);
    const r = await linhas("acao = 'sessao'");
    expect(r.map((x) => [x.sessao, x.duracao_seg, x.aparelho, x.sistema])).toEqual([
      ["abcDEF123456", 600, "celular", "android"], ["outraSessao99", 14400, null, null],
    ]);
  });

  it("permissão: anon e authenticated não leem nem escrevem a tabela direto", async () => {
    await registrar("ana@fc.test", [{ acao: "pdf_gerado" }]);
    for (const [papel, claims] of [["anon", null], ["authenticated", ANA], ["authenticated", DONO]] as const) {
      await expect(como(papel, claims, "SELECT * FROM public.uso_eventos")).rejects.toThrow(/permission denied/);
      await expect(como(papel, claims, "INSERT INTO public.uso_eventos (email, acao) VALUES ('ana@fc.test', 'pdf_gerado')")).rejects.toThrow(/permission denied/);
      await expect(como(papel, claims, "DELETE FROM public.uso_eventos")).rejects.toThrow(/permission denied/);
    }
  });
});

describe("apagar e trocar e-mail", () => {
  it("apagar o cadastro (limpeza de 30 dias ou exclusão) apaga o uso junto; trocar o e-mail leva junto", async () => {
    await db.exec("INSERT INTO public.approved_emails (email) VALUES ('carla@fc.test'), ('davi@fc.test')");
    await registrar("carla@fc.test", [{ acao: "pdf_gerado" }, { acao: "sessao", sessao: "sessaoCarla1" }]);
    await registrar("davi@fc.test", [{ acao: "esboco_salvo" }]);
    await registrar("ana@fc.test", [{ acao: "esboco_salvo" }]);
    await db.exec("DELETE FROM public.approved_emails WHERE email = 'carla@fc.test'");
    expect(await linhas("email = 'carla@fc.test'")).toHaveLength(0);
    await db.exec("UPDATE public.approved_emails SET email = 'davi.novo@fc.test' WHERE email = 'davi@fc.test'");
    expect((await linhas("email = 'davi.novo@fc.test'")).length).toBe(1);
    expect(await linhas("email = 'ana@fc.test'")).toHaveLength(1);
    await db.exec("DELETE FROM public.approved_emails WHERE email = 'davi.novo@fc.test'");
  });
});

describe("admin_receita_consumo (ficha)", () => {
  it("só admin pela sessão; anon, cliente e senha antiga recebem 'unauthorized'", async () => {
    await expect(como("anon", null, "SELECT public.admin_receita_consumo('dono@fc.test', 'senha-certa', 'ana@fc.test')")).rejects.toThrow(/permission denied|unauthorized/);
    await expect(como("authenticated", ANA, "SELECT public.admin_receita_consumo('', '', 'ana@fc.test')")).rejects.toThrow(/unauthorized/);
  });

  it("sem registro novo: contando_desde vazio (a tela não mostra zero enganoso)", async () => {
    const c = await consumo("ana@fc.test");
    expect(c.contando_desde).toBeNull();
    expect(c.feitos).toEqual([]);
    expect((c.dias as unknown[]).length).toBe(30);
  });

  it("junta aberturas (usage_logs) e ações; períodos 30/90/tudo; último capítulo; aparelho e tempo", async () => {
    await db.exec(`INSERT INTO public.usage_logs (email, tool, created_at) VALUES
      ('ana@fc.test', 'Oficina de Sermões', now() - interval '1 day'), ('ana@fc.test', 'Oficina de Sermões', now() - interval '2 days'),
      ('ana@fc.test', 'Raio-X de Versículo', now() - interval '60 days'), ('ana@fc.test', 'Bíblia', now() - interval '200 days'),
      ('beto@fc.test', 'Bíblia', now())`);
    await registrar("ana@fc.test", [
      { acao: "esboco_montado", ia_gerada: true }, { acao: "esboco_montado", ia_gerada: false }, { acao: "capitulo_concluido", detalhe: "genesis:4" },
      { acao: "capitulo_concluido", detalhe: "genesis:5" }, { acao: "sessao", sessao: "sessaoAna0001", aparelho: "celular", sistema: "iphone", instalado: true, duracao_seg: 900 },
    ]);
    const c = await consumo("ANA@fc.test") as Record<string, any>;
    expect(c.contando_desde).not.toBeNull();
    expect(c.ferramentas["30"]).toEqual([{ ferramenta: "Oficina de Sermões", usos: 2 }]);
    expect(c.ferramentas["90"].map((x: any) => x.ferramenta)).toEqual(["Oficina de Sermões", "Raio-X de Versículo"]);
    expect(c.ferramentas.tudo).toHaveLength(3);
    const esb = c.feitos.find((f: any) => f.acao === "esboco_montado");
    expect([esb.total, esb.d30, esb.ia_geradas, esb.ia_geradas_30]).toEqual([2, 2, 1, 1]);
    expect(c.ultimo_capitulo.capitulo).toMatch(/^genesis:[45]$/);
    expect(c.sessoes).toEqual({ d30: 1, seg_30: 900, total: 1 });
    expect(c.aparelhos[0]).toMatchObject({ aparelho: "celular", sistema: "iphone", instalado: true, sessoes: 1 });
    expect(c.dias_ativos.length).toBeGreaterThanOrEqual(2);
    expect(c.horas.reduce((a: number, x: any) => a + x.n, 0)).toBeGreaterThan(0);
    expect(c.primeiro_acesso).not.toBeNull();
  });
});

describe("revisão de segurança (28/12)", () => {
  it("acesso vencido não grava; uso com mais de 13 meses some no próximo registro", async () => {
    await db.exec("INSERT INTO public.approved_emails (email, expires_at) VALUES ('vencida@fc.test', now() - interval '1 day')");
    expect(await registrar("vencida@fc.test", [{ acao: "pdf_gerado" }])).toBe(0);
    await db.exec("INSERT INTO public.uso_eventos (email, acao, ocorreu_em) VALUES ('ana@fc.test', 'pdf_gerado', now() - interval '14 months')");
    await registrar("ana@fc.test", [{ acao: "pdf_gerado" }]);
    expect((await linhas("email = 'ana@fc.test'")).length).toBe(1);
    await db.exec("DELETE FROM public.approved_emails WHERE email = 'vencida@fc.test'");
  });
});
