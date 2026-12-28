// @vitest-environment node
/** Migração 20261229010000: o dono entra com e-mail + senha e a Receita abre por uma chave temporária. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { beforeAll, describe, expect, it } from "vitest";

const ler = (n: string) => readFileSync(resolve(process.cwd(), "supabase/migrations", n), "utf8");
const BASE = /const BASE = `([\s\S]*?)`;/.exec(readFileSync(resolve(process.cwd(), "src/test/receita-consumo-sql.test.ts"), "utf8"))![1].replace(/\\\$/g, "$");
let db: PGlite;
async function anon<T>(sql: string, p: unknown[] = [], ip = "1.1.1.1") {
  return db.transaction(async (tx) => {
    await tx.query("SELECT set_config('request.headers', $1, true), set_config('request.jwt.claims', '', true)", [JSON.stringify({ "cf-connecting-ip": ip })]);
    await tx.exec("SET LOCAL ROLE anon");
    return (await tx.query<{ v: T }>(sql, p)).rows[0]?.v;
  });
}
const entrar = (senha: string, ip?: string, email = "Dono@fc.test ") => anon<{ chave?: string; erro?: string }>("SELECT public.admin_receita_entrar($1, $2) AS v", [email, senha], ip);
const LEITURAS: [string, unknown[]][] = [
  ["SELECT public.admin_receita_resumo($1, $2) AS v", []], ["SELECT public.admin_receita_assinantes($1, $2) AS v", []],
  ["SELECT public.admin_receita_faturas($1, $2) AS v", []], ["SELECT public.admin_receita_uso($1, $2, 30) AS v", []],
  ["SELECT public.admin_receita_cliente($1, $2, 'x@fc.test') AS v", []], ["SELECT public.admin_receita_consumo($1, $2, 'x@fc.test') AS v", []],
];

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(BASE);
  for (const m of ["20261121010000_admin_sessao_e_push.sql", "20261227010000_receita.sql", "20261228010000_receita_consumo.sql"]) await db.exec(ler(m));
  await db.exec(ler("20261229010000_receita_senha_dono.sql"));
  await db.exec(ler("20261229010000_receita_senha_dono.sql")); // idempotente
}, 60_000);

describe("Receita pela senha do dono", () => {
  it("senha certa devolve a chave, e a chave abre as 6 leituras", async () => {
    const { chave } = (await entrar("senha-certa"))!;
    expect(chave).toMatch(/^[0-9a-f]{64}$/);
    for (const [sql] of LEITURAS) await expect(anon(sql, ["dono@fc.test", chave])).resolves.toBeDefined();
    expect((await db.query<{ n: number }>("SELECT count(*)::int n FROM admin_chaves WHERE hash = $1", [chave])).rows[0].n).toBe(0);
  });
  it("nem a senha, nem vazio, nem chave de outro e-mail abrem uma leitura", async () => {
    const { chave } = (await entrar("senha-certa"))!;
    for (const [sql] of LEITURAS) for (const [e, k] of [["dono@fc.test", "senha-certa"], ["", ""], ["outro@fc.test", chave], ["dono@fc.test", "0".repeat(64)], ["dono@fc.test", null]]) {
      await expect(anon(sql, [e, k])).rejects.toThrow(/unauthorized/);
    }
  });
  it("chave vencida não vale, e trocar a senha derruba as chaves", async () => {
    const a = (await entrar("senha-certa"))!.chave;
    await db.exec("UPDATE admin_chaves SET expira_em = now() - interval '1 second'");
    await expect(anon(LEITURAS[0][0], ["dono@fc.test", a])).rejects.toThrow(/unauthorized/);
    const b = (await entrar("senha-certa"))!.chave;
    await db.exec("UPDATE admin_users SET password_hash = password_hash WHERE email = 'dono@fc.test'");
    await expect(anon(LEITURAS[0][0], ["dono@fc.test", b])).rejects.toThrow(/unauthorized/);
  });
  it("8 erros do mesmo endereço travam só aquele endereço, mesmo com a senha certa", async () => {
    for (let i = 0; i < 8; i++) expect(await entrar("errada", "9.9.9.9")).toEqual({ erro: "senha" });
    expect(await entrar("senha-certa", "9.9.9.9")).toEqual({ erro: "tentativas" });
    expect((await entrar("senha-certa", "2.2.2.2"))!.chave).toBeTruthy();
  });
  it("ataque espalhado no e-mail do dono trava estranhos, mas não o endereço em que o dono já entrou", async () => {
    await db.exec("DELETE FROM admin_tentativas; DELETE FROM admin_chaves");
    expect((await entrar("senha-certa", "5.5.5.5"))!.chave).toBeTruthy();
    await db.exec("INSERT INTO admin_tentativas (email, origem) SELECT 'dono@fc.test', 'ip' || g FROM generate_series(1, 45) g");
    expect(await entrar("senha-certa", "6.6.6.6")).toEqual({ erro: "tentativas" });
    expect((await entrar("senha-certa", "5.5.5.5"))!.chave).toBeTruthy();
    await db.exec("DELETE FROM admin_tentativas");
  });
  it("ninguém lê as tabelas de chave e tentativa nem chama a função interna", async () => {
    for (const q of ["SELECT hash AS v FROM public.admin_chaves", "SELECT email AS v FROM public.admin_tentativas", "SELECT public.receita_autorizado('', '') AS v"]) {
      await expect(anon(q)).rejects.toThrow(/permission denied/);
    }
  });
});
