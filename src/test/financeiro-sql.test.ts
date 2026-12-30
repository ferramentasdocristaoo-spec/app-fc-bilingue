// @vitest-environment node
/** Migração 20261230010000 (Financeiro) num Postgres em memória, por cima das que já estão no ar. Dados fictícios. */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { beforeAll, describe, expect, it } from "vitest";

const ler = (n: string) => readFileSync(resolve(process.cwd(), "supabase/migrations", n), "utf8");
const BASE = /const BASE = `([\s\S]*?)`;/.exec(readFileSync(resolve(process.cwd(), "src/test/receita-consumo-sql.test.ts"), "utf8"))![1].replace(/\\\$/g, "$");
const NOVA = ler("20261230010000_financeiro.sql");
let db: PGlite;
let chave = "";
type Papel = "anon" | "authenticated";
const CLIENTE = { sub: "22222222-2222-2222-2222-222222222222", email: "cliente@fc.test", role: "authenticated" };
async function como<T>(papel: Papel, claims: object | null, sql: string, params: unknown[] = []) {
  return db.transaction(async (tx) => {
    await tx.query("SELECT set_config('request.headers', $1, true), set_config('request.jwt.claims', $2, true)", [JSON.stringify({ "cf-connecting-ip": "1.1.1.1" }), claims ? JSON.stringify(claims) : ""]);
    await tx.exec(`SET LOCAL ROLE ${papel}`);
    return (await tx.query<{ v: T }>(sql, params)).rows[0]?.v;
  });
}
const dono = <T,>(sql: string, params: unknown[] = []) => como<T>("anon", null, sql, ["dono@fc.test", chave, ...params]);
type Fin = { hoje: string; meses: { mes: string; moeda: string; recebido: number; devolvido: number }[]; assinaturas: Record<string, unknown>[]; recusadas: { email: string }[]; gastos: Record<string, unknown>[]; anuncios: Record<string, unknown>[]; anuncio_ligado: boolean; ia: Record<string, unknown>[] };
const financeiro = () => dono<Fin>("SELECT public.admin_financeiro($1, $2) AS v") as Promise<Fin>;
const uid = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
const gasto = (o: object = {}) => JSON.stringify({ id: uid(1), dia: "2026-10-05", categoria: "ferramenta", valor: 25, moeda: "USD", observacao: " Banco ", todo_mes: true, ...o });
const salvar = (g: string, ini: string | null = null, novo: string | null = null) => dono<string>("SELECT public.admin_gasto_salvar($1, $2, $3::jsonb, $4::date, $5::uuid) AS v", [g, ini, novo]);

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(BASE);
  for (const m of ["20261121010000_admin_sessao_e_push.sql", "20261227010000_receita.sql", "20261228010000_receita_consumo.sql", "20261229010000_receita_senha_dono.sql"]) await db.exec(ler(m));
  await db.exec(NOVA);
  await db.exec(NOVA); // idempotente
  chave = (await como<{ chave: string }>("anon", null, "SELECT public.admin_receita_entrar($1, $2) AS v", ["dono@fc.test", "senha-certa"]))!.chave;
}, 60_000);

describe("segurança", () => {
  const CHAMADAS: [string, unknown[]][] = [
    ["SELECT public.admin_financeiro($1, $2) AS v", []],
    ["SELECT public.admin_gasto_salvar($1, $2, $3::jsonb) AS v", [gasto()]],
    ["SELECT public.admin_gasto_apagar($1, $2, $3::uuid) AS v", [uid(1)]],
  ];
  it("anônimo, cliente comum, senha em texto e chave de outro e-mail não leem nem gravam", async () => {
    for (const [sql, extra] of CHAMADAS) {
      for (const [papel, claims, e, k] of [["anon", null, "", ""], ["authenticated", CLIENTE, "cliente@fc.test", ""], ["anon", null, "dono@fc.test", "senha-certa"], ["anon", null, "outro@fc.test", chave], ["anon", null, "dono@fc.test", null]] as const) {
        await expect(como(papel, claims, sql, [e, k, ...extra])).rejects.toThrow(/unauthorized/);
      }
    }
    expect((await db.query("SELECT 1 FROM financeiro_gastos")).rows).toHaveLength(0);
  });
  it("ninguém toca nas tabelas direto (ler, gravar, apagar, esvaziar), e a RLS está ligada", async () => {
    for (const t of ["financeiro_gastos", "financeiro_anuncios", "financeiro_chaves"]) {
      for (const papel of ["anon", "authenticated"] as const) for (const q of [`SELECT 1 AS v FROM public.${t}`, `DELETE FROM public.${t}`, `TRUNCATE public.${t}`]) {
        await expect(como(papel, CLIENTE, q)).rejects.toThrow(/permission denied/);
      }
    }
    const r = await db.query<{ n: number }>("SELECT count(*)::int n FROM pg_class WHERE relname LIKE 'financeiro\\_%' AND relkind = 'r' AND relrowsecurity");
    expect(r.rows[0].n).toBe(3);
  });
  it("todas as funções novas têm search_path fixo", async () => {
    const r = await db.query<{ proname: string; ok: boolean }>("SELECT proname, prosecdef AND array_to_string(proconfig, ',') LIKE '%search_path=%' AS ok FROM pg_proc WHERE proname IN ('admin_financeiro','admin_gasto_salvar','admin_gasto_apagar','financeiro_gravar_anuncio')");
    expect(r.rows).toHaveLength(4);
    expect(r.rows.every((x) => x.ok)).toBe(true);
  });
});

describe("gastos", () => {
  it("salvar duas vezes o mesmo formulário não duplica", async () => {
    await salvar(gasto()); await salvar(gasto());
    expect((await financeiro()).gastos).toEqual([expect.objectContaining({ id: uid(1), valor: 25, observacao: "Banco", todo_mes: true, termina_em: null })]);
  });
  it("mudar 'a partir deste mês' preserva os meses passados, e repetir o pedido não cria outro", async () => {
    for (let i = 0; i < 2; i++) expect(await salvar(gasto({ valor: 40 }), "2026-12-01", uid(2))).toBe(uid(2));
    const g = (await financeiro()).gastos;
    expect(g).toHaveLength(2);
    // Corrigiu o valor antes de tentar de novo: vale o último, nunca "atualizado" sem gravar.
    await salvar(gasto({ valor: 45 }), "2026-12-01", uid(2));
    expect((await financeiro()).gastos.find((x) => x.id === uid(2))).toMatchObject({ valor: 45 });
    expect(g.find((x) => x.id === uid(1))).toMatchObject({ valor: 25, dia: "2026-10-05", termina_em: "2026-11-30" });
    expect(g.find((x) => x.id === uid(2))).toMatchObject({ valor: 40, dia: "2026-12-01", termina_em: null });
  });
  it("parar mantém o histórico; apagar some de vez", async () => {
    expect(await dono("SELECT public.admin_gasto_apagar($1, $2, $3::uuid, true) AS v", [uid(2)])).toBe(true);
    const fim = (await financeiro()).gastos.find((x) => x.id === uid(2))!.termina_em as string;
    expect(fim.slice(0, 7)).toBe((await financeiro()).hoje.slice(0, 7));
    await dono("SELECT public.admin_gasto_apagar($1, $2, $3::uuid) AS v", [uid(2)]);
    await dono("SELECT public.admin_gasto_apagar($1, $2, $3::uuid) AS v", [uid(1)]);
    expect((await financeiro()).gastos).toEqual([]);
  });
  it("recusa valor, categoria, moeda, data e texto fora do limite", async () => {
    for (const o of [{ valor: 0 }, { valor: -1 }, { valor: 1000001 }, { valor: "NaN" }, { valor: "x" }, { valor: null }, { categoria: "salario" }, { moeda: "JPY" }, { dia: "1999-01-01" }, { dia: "ontem" }, { observacao: "a".repeat(201) }, { id: "1" }]) {
      await expect(salvar(gasto(o)), JSON.stringify(o)).rejects.toThrow(/gasto_invalido/);
    }
  });
});

describe("anúncio automático", () => {
  const CHAVE = "ab".repeat(32);
  const gravar = (k: string | null, dia: string, valor: unknown = 63, conta = "act_2560750807628071", moeda = "usd") =>
    como<boolean>("anon", null, "SELECT public.financeiro_gravar_anuncio($1, $2::date, $3, $4::numeric, $5) AS v", [k, dia, conta, valor, moeda]);
  it("nasce desligado: sem chave cadastrada nada grava", async () => {
    const f = await financeiro();
    expect(f.anuncio_ligado).toBe(false);
    for (const k of [CHAVE, "", null]) expect(await gravar(k, f.hoje)).toBe(false);
  });
  it("com a chave grava, e repetir o mesmo dia atualiza em vez de somar", async () => {
    const { hoje } = await financeiro();
    await db.query("INSERT INTO financeiro_chaves (hash, nome) VALUES ($1, 'teste')", [createHash("sha256").update(CHAVE).digest("hex")]);
    expect(await gravar(CHAVE, hoje, 50)).toBe(true);
    expect(await gravar(CHAVE, hoje, 63)).toBe(true);
    expect((await financeiro()).anuncios).toEqual([{ mes: hoje.slice(0, 7), moeda: "USD", conta: "2560750807628071", valor: 63 }]);
  });
  it("a chave não lê nada nem lança outro gasto; dado fora do limite e chave desligada não gravam", async () => {
    const { hoje } = await financeiro();
    await expect(como("anon", null, "SELECT public.admin_financeiro('dono@fc.test', $1) AS v", [CHAVE])).rejects.toThrow(/unauthorized/);
    await expect(como("anon", null, "SELECT public.admin_gasto_salvar('dono@fc.test', $1, $2::jsonb) AS v", [CHAVE, gasto()])).rejects.toThrow(/unauthorized/);
    for (const a of [[hoje, -1], [hoje, 100001], [hoje, "NaN"], ["2020-01-01", 5], ["2090-01-01", 5], [hoje, 5, "abc"], [hoje, 5, "12345", "XYZ"]] as [string, unknown, string?, string?][]) expect(await gravar(CHAVE, ...a), String(a)).toBe(false);
    await db.exec("UPDATE financeiro_chaves SET ativa = false");
    expect(await gravar(CHAVE, hoje, 99)).toBe(false);
  });
});

describe("leitura", () => {
  it("reembolso sai do mês em que aconteceu, no dia de Brasília; conta de teste não entra", async () => {
    const mes = (n: number) => `(date_trunc('month', now() AT TIME ZONE 'America/Sao_Paulo') + interval '${n} months')`;
    // 23h30 do último dia do mês passado em Brasília já é o mês atual em UTC.
    await db.exec(`INSERT INTO receita_contas_teste (email) VALUES ('teste@fc.test');
      INSERT INTO receita_cobrancas (chave, email, tipo, status, valor, moeda, paga_em, devolvida_em, assinatura, produto_sku, proxima_cobranca, forma) VALUES
      ('a', 'Ana@fc.test', 'primeira', 'paga', 19.9, 'BRL', (${mes(0)} - interval '30 minutes') AT TIME ZONE 'America/Sao_Paulo', NULL, 'sub-1', 'KS10594', '2027-01-10', 'card'),
      ('b', 'bia@fc.test', 'primeira', 'reembolsada', 100, 'USD', (${mes(-2)} + interval '3 days') AT TIME ZONE 'America/Sao_Paulo', now(), NULL, 'KS10834', NULL, 'card'),
      ('c', 'teste@fc.test', 'primeira', 'paga', 999, 'BRL', now(), NULL, NULL, 'KS10594', NULL, 'card'),
      ('d', 'dono@fc.test', 'primeira', 'paga', 999, 'BRL', now(), NULL, NULL, 'KS10594', NULL, 'card');
      INSERT INTO receita_cobrancas (chave, email, tipo, status, valor, moeda, criada_em) VALUES
      ('e', 'ana@fc.test', 'primeira', 'recusada', 19.9, 'BRL', ${mes(0)} - interval '10 days'), ('f', 'caio@fc.test', 'primeira', 'recusada', 19.9, 'BRL', now() - interval '1 day');`);
    const f = await financeiro();
    const [a, m] = f.hoje.split("-").map(Number);
    const rot = (n: number) => new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7);
    expect(f.meses).toEqual([
      { mes: rot(-2), moeda: "USD", recebido: 100, devolvido: 0, qtd: 1 }, { mes: rot(-1), moeda: "BRL", recebido: 19.9, devolvido: 0, qtd: 1 }, { mes: rot(0), moeda: "USD", recebido: 0, devolvido: 100, qtd: 0 },
    ]);
    expect(f.assinaturas).toEqual([{ email: "ana@fc.test", assinatura: true, sku: "KS10594", fim_do_periodo: "2027-01-10" }]);
    // Recusada e paga depois não precisa de atenção.
    expect(f.recusadas.map((r) => r.email)).toEqual(["caio@fc.test"]);
  });
  it("sem as migrações da Receita, para com mensagem clara e não cria nada", async () => {
    const vazio = new PGlite({ extensions: { pgcrypto } });
    await expect(vazio.exec(NOVA)).rejects.toThrow(/Rode antes as migrações/);
  }, 30_000);
});
