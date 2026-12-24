// @vitest-environment node
/**
 * Migração 20261224020000 (idiomas avulsos, order bump de pagamento único) rodada num Postgres de verdade em
 * memória (PGlite), por cima da 20261114010000 (sku_plans/idiomas_liberados/app_access_info).
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const raiz = path.resolve(__dirname, "../..");
const ler = (f: string) => readFileSync(path.join(raiz, "supabase/migrations", f), "utf8");
const planos1411 = ler("20261114010000_sku_plans_e_idiomas.sql");
const idiomas = ler("20261224020000_idiomas_extras.sql");
const produtos = readFileSync(path.join(raiz, "supabase/sql/2026-12-24-idiomas-produtos.sql"), "utf8");

// Produção: approved_emails e sku_plans foram criadas fora das migrations (sku_plans sem chave única garantida).
const BASE = `
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN BYPASSRLS; END IF;
END $$;
GRANT USAGE ON SCHEMA public TO anon, authenticated, service_role;
CREATE TABLE public.approved_emails (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), email text UNIQUE NOT NULL, bloqueado boolean NOT NULL DEFAULT false,
  expires_at timestamptz, plan text, sku text);
CREATE TABLE public.sku_plans (sku text, plan_name text NOT NULL, months integer NOT NULL DEFAULT 1);
INSERT INTO public.sku_plans (sku, plan_name, months) VALUES ('KS10594', 'br_mensal', 1), ('KS10876', 'antigo', 1);
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
INSERT INTO public.approved_emails (email, plan, expires_at) VALUES
  ('maria@fc.test', 'br_mensal', now() + interval '20 days'),
  ('joao@fc.test', 'br_12m', now() - interval '3 days');
`;

let db: PGlite;
const umValor = async <T>(sql: string, params: unknown[] = []) => (await db.query<{ v: T }>(sql, params)).rows[0]?.v;
const extras = (email: string) => umValor<string[]>("SELECT idiomas_extras AS v FROM public.approved_emails WHERE email = $1", [email]);
const adicionar = (email: string, produto: string, lista: string[], pedido: string | null = null) =>
  umValor<string[] | null>("SELECT public.fc_idiomas_adicionar($1, $2, $3, $4) AS v", [email, produto, lista, pedido]);
const remover = (email: string, produto: string, lista: string[]) =>
  umValor<string[] | null>("SELECT public.fc_idiomas_remover($1, $2, $3) AS v", [email, produto, lista]);

beforeAll(async () => {
  db = new PGlite();
  await db.exec(BASE);
  await db.exec(planos1411);
  await db.exec(idiomas);
  await db.exec(idiomas); // idempotente: rodar de novo não pode falhar
  // A migração sozinha não cadastra os produtos (o webhook antigo liberaria os 7 com months = 0).
  expect(await umValor<number>("SELECT count(*)::int AS v FROM public.sku_plans WHERE idiomas IS NOT NULL")).toBe(0);
  await db.exec(produtos);
  await db.exec(produtos);
}, 60_000);

describe("SQL idiomas avulsos", () => {
  it("cadastra os 7 produtos (SKU e uuid), sem validade, e corrige linha antiga com o mesmo SKU", async () => {
    const r = await db.query<{ sku: string; plan_name: string; months: number; idiomas: string[] }>(
      "SELECT sku, plan_name, months, idiomas FROM public.sku_plans WHERE idiomas IS NOT NULL ORDER BY sku");
    expect(r.rows).toHaveLength(14);
    expect(r.rows.every((x) => x.months === 0)).toBe(true);
    expect(r.rows.find((x) => x.sku === "KS10876")).toMatchObject({ plan_name: "idioma_en", idiomas: ["en"] });
    expect(r.rows.find((x) => x.sku === "ca456fb8-bd0a-4f7a-ad40-3dc921f33d5d")?.idiomas).toEqual(["en", "es", "fr", "de", "it", "pt-PT"]);
    expect(await umValor<number>("SELECT count(*)::int AS v FROM public.sku_plans WHERE sku = 'KS10876'")).toBe(1);
    // A assinatura não é tocada.
    expect(await umValor<number>("SELECT months AS v FROM public.sku_plans WHERE sku = 'KS10594'")).toBe(1);
  });

  it("cadastro existente começa sem idiomas extras", async () => {
    expect(await extras("maria@fc.test")).toEqual([]);
  });

  it("compra soma idiomas sem repetir e ignora código desconhecido", async () => {
    expect(await adicionar("Maria@FC.test ", "idioma_en", ["en", "xx"], "pedido-1")).toEqual(["en"]);
    expect(await adicionar("maria@fc.test", "idioma_en", ["en"], "pedido-1")).toEqual(["en"]); // aviso repetido
    expect(await adicionar("maria@fc.test", "idioma_es", ["es"])).toEqual(["en", "es"]);
    expect(await adicionar("maria@fc.test", "nada", ["pt-BR", "ja"])).toBeNull();
  });

  it("reembolso tira só os idiomas daquele produto", async () => {
    expect(await remover("maria@fc.test", "idioma_es", ["es"])).toEqual(["en"]);
  });

  it("reembolso de 'Todos os 6' mantém o idioma que outra compra ainda paga cobre", async () => {
    await adicionar("maria@fc.test", "idiomas_todos", ["en", "es", "fr", "de", "it", "pt-PT"]);
    expect(await extras("maria@fc.test")).toEqual(["de", "en", "es", "fr", "it", "pt-PT"]);
    expect(await remover("maria@fc.test", "idiomas_todos", ["en", "es", "fr", "de", "it", "pt-PT"])).toEqual(["en"]);
  });

  it("vale com a assinatura vencida (pagamento único não depende da validade)", async () => {
    expect(await adicionar("joao@fc.test", "idioma_fr", ["fr"])).toEqual(["fr"]);
    const info = await umValor<{ status: string; idiomas_extras: string[] }>("SELECT public.app_access_info('joao@fc.test') AS v");
    expect(info).toMatchObject({ status: "expired", idiomas_extras: ["fr"] });
  });

  it("app_access_info devolve idiomas_extras (vazio para quem não comprou, nada para quem não existe)", async () => {
    const maria = await umValor<Record<string, unknown>>("SELECT public.app_access_info('maria@fc.test') AS v");
    expect(maria).toMatchObject({ status: "ok", plan: "br_mensal", idiomas_liberados: false, idiomas_extras: ["en"] });
    const ninguem = await umValor<Record<string, unknown>>("SELECT public.app_access_info('ninguem@fc.test') AS v");
    expect(ninguem).toMatchObject({ status: "not_approved", idiomas_extras: [] });
  });

  it("conta apagada (limpeza) leva junto as compras de idioma; voltando, começa do zero", async () => {
    await db.exec("DELETE FROM public.approved_emails WHERE email = 'joao@fc.test'");
    expect(await umValor<number>("SELECT count(*)::int AS v FROM public.idiomas_compras WHERE email = 'joao@fc.test'")).toBe(0);
    await db.exec("INSERT INTO public.approved_emails (email, plan) VALUES ('joao@fc.test', 'br_mensal')");
    expect(await extras("joao@fc.test")).toEqual([]);
  });

  it("e-mail trocado no Admin leva junto as compras de idioma (o reembolso depois acha a compra)", async () => {
    await db.exec("INSERT INTO public.approved_emails (email, plan) VALUES ('troca@fc.test', 'br_mensal')");
    await adicionar("troca@fc.test", "idioma_it", ["it"]);
    await db.exec("UPDATE public.approved_emails SET email = 'novo@fc.test' WHERE email = 'troca@fc.test'");
    expect(await umValor<number>("SELECT count(*)::int AS v FROM public.idiomas_compras WHERE email = 'troca@fc.test'")).toBe(0);
    expect(await extras("novo@fc.test")).toEqual(["it"]);
    expect(await remover("novo@fc.test", "idioma_it", [])).toEqual([]);
  });

  it("só o service role chama as funções de idioma; o app (anon/authenticated) só lê o próprio status", async () => {
    for (const papel of ["anon", "authenticated"]) {
      await expect(db.transaction(async (tx) => {
        await tx.exec(`SET LOCAL ROLE ${papel}`);
        await tx.query("SELECT public.fc_idiomas_adicionar('maria@fc.test', 'idioma_de', ARRAY['de'])");
      }), papel).rejects.toThrow(/permission denied/);
      await expect(db.transaction(async (tx) => {
        await tx.exec(`SET LOCAL ROLE ${papel}`);
        await tx.query("SELECT * FROM public.idiomas_compras");
      }), papel).rejects.toThrow(/permission denied/);
    }
    const r = await db.transaction(async (tx) => {
      await tx.exec("SET LOCAL ROLE service_role");
      return (await tx.query<{ v: string[] }>("SELECT public.fc_idiomas_adicionar('maria@fc.test', 'idioma_de', ARRAY['de']) AS v")).rows[0].v;
    });
    expect(r).toEqual(["de", "en"]);
  });
});
