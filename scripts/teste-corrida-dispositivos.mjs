// Corrida do 4º dispositivo com um Postgres de verdade e conexões ao mesmo tempo (o PGlite dos testes só tem uma). Dados fictícios.
// Uso (o Postgres de teste fica fora do projeto):
//   mkdir -p /tmp/fc-pg && cd /tmp/fc-pg && npm init -y && npm i embedded-postgres pg
//   node scripts/teste-corrida-dispositivos.mjs /tmp/fc-pg
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."), pasta = path.resolve(process.argv[2]);
const { default: Embedded } = await import(pathToFileURL(path.join(pasta, "node_modules/embedded-postgres/dist/index.js")));
const { Client } = createRequire(path.join(pasta, "x.js"))("pg");
const dados = path.join(pasta, "dados-corrida"), porta = 54988;
fs.rmSync(dados, { recursive: true, force: true });
const pg = new Embedded({ databaseDir: dados, user: "postgres", password: "teste", port: porta, persistent: false, onLog() {}, onError() {} });
const nova = async () => { const c = new Client({ host: "localhost", port: porta, user: "postgres", password: "teste", database: "postgres" }); await c.connect(); return c; };
const h = (s) => createHash("sha256").update(s).digest("hex"), IPHONE = { sistema: "iphone", navegador: "safari", tipo: "celular" }, PC = { sistema: "windows", navegador: "chrome", tipo: "computador" };
const problemas = [];
const conferir = (nome, obtido, esperado) => { const ok = JSON.stringify(obtido) === JSON.stringify(esperado); console.log(`${ok ? "ok " : "ERRO"} ${nome}: ${JSON.stringify(obtido)}`); if (!ok) problemas.push(nome); };

await pg.initialise(); await pg.start();
const c = await nova(), varias = await Promise.all(Array.from({ length: 12 }, nova));
try {
  const base = /const BASE = `([\s\S]*?)`;/.exec(fs.readFileSync(path.join(raiz, "src/test/receita-consumo-sql.test.ts"), "utf8"))[1].replace(/\\\$/g, "$");
  await c.query(base); await c.query("CREATE SCHEMA IF NOT EXISTS storage; CREATE TABLE IF NOT EXISTS storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[])");
  for (const m of ["20261121010000_admin_sessao_e_push", "20261227010000_receita", "20261228010000_receita_consumo", "20261229010000_receita_senha_dono", "20261230010000_financeiro", "20261231010000_minha_assinatura", "20270101010000_perfil", "20270102010000_aparelhos", "20270103010000_vencimento"])
    await c.query(fs.readFileSync(path.join(raiz, "supabase/migrations", `${m}.sql`), "utf8"));
  const conta = (await c.query("SELECT id FROM public.approved_emails WHERE email = 'ana@fc.test'")).rows[0].id;
  const ativos = async () => Object.fromEntries((await c.query("SELECT grupo, count(*)::int AS n FROM public.aparelhos WHERE conta_id = $1 AND bloqueado_em IS NULL AND expira_em > now() GROUP BY grupo ORDER BY grupo", [conta])).rows.map((r) => [r.grupo, r.n]));
  await c.query("SELECT public.fc_login_ligar(0)");

  for (let rodada = 0; rodada < 15; rodada++) {
    await c.query("DELETE FROM public.aparelhos; DELETE FROM public.assinatura_codigos");
    // Cada conexão tem o próprio código certo: o que se disputa é só a vaga.
    for (let i = 0; i < 12; i++) await c.query("INSERT INTO public.assinatura_codigos (email, origem, hash) VALUES ('ana@fc.test', $1, $2)", [`o${i}`, h(`cod${i}`)]);
    const entrar = (x, i) => x.query("SELECT public.fc_login_entrar('ana@fc.test', $1, $2, false, $3, NULL, $4, '{}', $5) AS r", [`o${i}`, h(`cod${i}`), h(`k${rodada}-${i}`), JSON.stringify(i % 2 ? PC : IPHONE), h(`a${rodada}-${i}`)]).then((r) => r.rows[0].r);
    // O primeiro código certo mata os outros (regra): devolve-os, para todos disputarem a vaga com código válido.
    await c.query("CREATE OR REPLACE FUNCTION public.t_vivo() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN NEW.usado := false; RETURN NEW; END $$; DROP TRIGGER IF EXISTS t_vivo ON public.assinatura_codigos; CREATE TRIGGER t_vivo BEFORE UPDATE ON public.assinatura_codigos FOR EACH ROW EXECUTE FUNCTION public.t_vivo()");
    const r = await Promise.all(varias.map(entrar));
    const n = await ativos();
    if (n.celular !== 3 || n.computador !== 2 || r.filter((x) => x.ok).length !== 5 || r.some((x) => !x.ok && x.motivo !== "cheio")) { conferir(`entrada, rodada ${rodada}`, [n, r.map((x) => x.motivo ?? "ok")], "3 celulares e 2 computadores"); break; }
  }
  conferir("12 entradas com código ao mesmo tempo, 15 rodadas", await ativos(), { celular: 3, computador: 2 });
  await c.query("DROP TRIGGER t_vivo ON public.assinatura_codigos");

  await c.query("DELETE FROM public.aparelhos");
  const direto = await Promise.allSettled(varias.map((x, i) => x.query("INSERT INTO public.aparelhos (conta_id, chave_hash, entrada, grupo, tipo, sistema, navegador, expira_em) VALUES ($1, $2, 'codigo', 'celular', 'celular', 'iphone', 'safari', now() + interval '1 day')", [conta, h(`d${i}`)])));
  conferir("12 INSERTs diretos ao mesmo tempo", direto.filter((x) => x.status === "fulfilled").length, 3);

  await c.query("DELETE FROM public.aparelhos; DELETE FROM public.aparelhos_contas; SELECT public.fc_login_ligar(30)");
  const abas = await Promise.all(varias.map((x) => x.query("SELECT public.aparelho_abrir($1, 'ana@fc.test', '{}', $2) AS r", ["a".repeat(64), JSON.stringify(IPHONE)]).then((r) => r.rows[0].r.status)));
  conferir("transição: 12 abas do mesmo aparelho", [[...new Set(abas)], await ativos()], [["ok"], { celular: 1 }]);
  await c.query("DELETE FROM public.aparelhos");
  await Promise.all(varias.map((x, i) => x.query("SELECT public.aparelho_abrir($1, 'ana@fc.test', '{}', $2)", [h(`t${i}`), JSON.stringify(IPHONE)])));
  conferir("transição: 12 antigos ao mesmo tempo, teto de 10", await ativos(), { celular: 10 });

  await c.query("UPDATE public.vencimento_config SET ligado = true; UPDATE public.approved_emails SET plan = 'br_3m', expires_at = ((now() AT TIME ZONE 'America/Sao_Paulo')::date + 3 + time '23:59') AT TIME ZONE 'America/Sao_Paulo' WHERE id = $1".replace("$1", `'${conta}'`));
  const av = (await c.query("SELECT public.fc_vencimento($1) AS v", [conta])).rows[0].v;
  const res = await Promise.all(varias.map((x) => x.query("SELECT public.fc_vencimento_reservar($1, $2) AS v", [conta, JSON.stringify(av)]).then((r) => r.rows[0].v)));
  conferir("aviso de vencimento: 12 rodadas ao mesmo tempo, um envio", res.filter(Boolean).length, 1);
} finally { await Promise.all([c, ...varias].map((x) => x.end())); await pg.stop(); }
console.log(problemas.length ? `${problemas.length} problema(s)` : "sem problemas");
process.exit(problemas.length ? 1 : 0);
