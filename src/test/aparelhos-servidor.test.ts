// @vitest-environment node
/** Login com código e dispositivos, ponta a ponta com dados fictícios: função minha-assinatura de verdade + migração 20270102010000 num Postgres em memória.
 *  A corrida do 4º dispositivo com conexões de verdade ao mesmo tempo está em scripts/teste-corrida-dispositivos.mjs. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { atender, redeDe } from "../../supabase/functions/minha-assinatura/codigo";
import { emailDoAviso } from "../../supabase/functions/minha-assinatura/aviso";
import { IDIOMAS_EMAIL } from "../../supabase/functions/_shared/email/modelos";

const ler = (n: string) => readFileSync(resolve(process.cwd(), "supabase/migrations", n), "utf8");
const BASE = /const BASE = `([\s\S]*?)`;/.exec(readFileSync(resolve(process.cwd(), "src/test/receita-consumo-sql.test.ts"), "utf8"))![1].replace(/\\\$/g, "$");
const NOVA = ler("20270102010000_aparelhos.sql");
type Obj = Record<string, unknown>;
let db: PGlite;
const q = async <T = Obj>(sql: string, p: unknown[] = []) => (await db.query<T>(sql, p)).rows;
const como = (papel: string) => async (nome: string, a: Obj) => {
  const ks = Object.keys(a);
  try {
    const v = await db.transaction(async (tx) => {
      await tx.query("SELECT set_config('request.headers', $1, true)", [JSON.stringify({ "x-forwarded-for": "7.7.7.7" })]);
      await tx.exec(`SET LOCAL ROLE ${papel}`);
      return (await tx.query<{ v: unknown }>(`SELECT public.${nome}(${ks.map((k, i) => `${k} => $${i + 1}`).join(", ")}) AS v`, ks.map((k) => (a[k] && typeof a[k] === "object" && !Array.isArray(a[k]) ? JSON.stringify(a[k]) : a[k])))).rows[0]?.v ?? null;
    });
    return { data: v, error: null };
  } catch (e) { return { data: null, error: e as { code?: string; message: string } }; }
};
const servico = como("service_role"), anon = como("anon");
const app = async <T = Obj>(nome: string, a: Obj) => { const r = await anon(nome, a); if (r.error) throw r.error; return r.data as T; };

const cfg = { apiKey: "teste", de: "FC <a@b.c>", responderPara: "r@b.c", appUrl: "https://app.exemplo", whatsapp: "https://wa.me/1" };
let cartas: { para: string; assunto: string; texto: string }[] = [], pushes: { tokens: string[]; link: string }[] = [], pushOk = 1;
const f = (async (_u: string, o: RequestInit) => { const b = JSON.parse(String(o.body)); cartas.push({ para: b.to[0], assunto: b.subject, texto: b.text }); return new Response(JSON.stringify({ id: "1" }), { status: 200 }); }) as unknown as typeof fetch;
const ped = (b: Obj, origem = "9.9.9.9") => atender(b, { sb: { rpc: servico }, cfg, origem, f, push: async (tokens, c) => { pushes.push({ tokens, link: c.link }); return pushOk; } }).then((r) => r.corpo as Obj & { ok: boolean; erro?: string; aparelhos?: { id: string; sistema: string }[] });
const codigo = () => /\d{6}/.exec(cartas.filter((c) => /\d{6}/.test(c.assunto)).at(-1)!.assunto)![0];
const chave = (n: number | string) => createHash("sha256").update(`chave ${n}`).digest("hex");
const IPHONE = { sistema: "iphone", tipo: "celular", navegador: "safari", instalado: false, idioma: "pt-BR" }, PC = { sistema: "windows", tipo: "computador", navegador: "chrome", instalado: false, idioma: "pt-BR" };
const ANA = "ana@fc.test", BETO = "beto@fc.test";
/** Pede o código e entra. Zera o teto por pessoa antes: aqui o assunto é outro. */
async function entrar(n: number | string, aparelho: Obj = IPHONE, extra: Obj = {}, email = ANA) {
  await q("UPDATE public.assinatura_codigos SET criado_em = now() - interval '2 hours' WHERE usado"); await q("DELETE FROM public.assinatura_codigos WHERE criado_em < now() - interval '1 hour'");
  expect((await ped({ acao: "pedir", email, idioma: "pt-BR" })).ok).toBe(true);
  return ped({ acao: "entrar", email, codigo: codigo(), chave: chave(n), aparelho, ...extra });
}
const abrir = (n: number | string, email: string | null = ANA, provas: string[] = [], ap: Obj = IPHONE) => app<{ exigir: boolean; status?: string; confirmado?: boolean; avisos?: { id: string }[] }>("aparelho_abrir", { _chave: chave(n), _email: email, _provas: provas, _ap: ap });
const meus = (n: number | string) => app<{ aparelhos: { id: string; este: boolean; grupo: string; sistema: string }[]; bloqueados: { id: string }[] } | null>("meus_aparelhos", { _chave: chave(n) });
const ativos = async (email = ANA) => (await q<{ n: number }>("SELECT count(*)::int AS n FROM public.aparelhos a JOIN public.approved_emails e ON e.id = a.conta_id WHERE e.email = $1 AND bloqueado_em IS NULL AND expira_em > now()", [email]))[0].n;
const ligar = (dias = 0) => q("SELECT public.fc_login_ligar($1)", [dias]);
const tokenDoAviso = () => /#t=([0-9a-f]{64})/.exec(pushes.at(-1)?.link ?? cartas.at(-1)!.texto)![1];

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(BASE);
  await db.exec("CREATE SCHEMA IF NOT EXISTS storage; CREATE TABLE IF NOT EXISTS storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[])");
  for (const m of ["20261121010000_admin_sessao_e_push.sql", "20261227010000_receita.sql", "20261228010000_receita_consumo.sql", "20261229010000_receita_senha_dono.sql", "20261230010000_financeiro.sql", "20261231010000_minha_assinatura.sql", "20270101010000_perfil.sql"]) await db.exec(ler(m));
  await db.exec(NOVA);
  for (let i = 0; i < 2; i++) await db.exec(ler("20270105010000_perfil_sem_codigo.sql")); // idempotente
}, 60_000);
beforeEach(async () => {
  cartas = []; pushes = []; pushOk = 1;
  await db.exec("DELETE FROM public.approved_emails; DELETE FROM public.assinatura_codigos; DELETE FROM public.login_tentativas; DELETE FROM public.avisos_emails; DELETE FROM public.email_envios; DELETE FROM public.uso_eventos; DELETE FROM public.push_inscricoes; DELETE FROM public.login_config; INSERT INTO public.login_config DEFAULT VALUES");
  for (const e of [ANA, BETO]) await q("INSERT INTO public.approved_emails (email, expires_at, plan) VALUES ($1, now() + interval '90 days', 'br_3m')", [e]);
});

describe("chave de ligar e desligar", () => {
  it("nasce desligada: nada é gravado, nada é exigido, a porta deixa passar", async () => {
    expect(await q("SELECT exigir, max_celulares, max_computadores FROM public.login_config")).toEqual([{ exigir: false, max_celulares: 3, max_computadores: 2 }]);
    expect(await app("login_exige_codigo", {})).toBe(false);
    expect(await abrir(1)).toEqual({ exigir: false }); expect(await ativos()).toBe(0);
    expect(await app("fc_porta", { _chave: null, _email: ANA })).toEqual({ ok: true, email: ANA });
    expect((await ped({ acao: "entrar", email: ANA, codigo: "123456", chave: chave(1), aparelho: IPHONE })).erro).toBe("desligado");
    await ped({ acao: "pedir", email: ANA }); const r = await ped({ acao: "confirmar", email: ANA, codigo: codigo() }); // Meu perfil como está hoje
    expect(r.chave).toMatch(/^[0-9a-f]{64}$/); expect(await app("minha_assinatura", { _chave: r.chave })).toMatchObject({ email: ANA });
  });
  it("Meu perfil sem código: desligado abre pela conta; ligado só dispositivo conectado; nome da compra só confirmado", async () => {
    const abrirPerfil = (n: number | string, email = ANA) => app<boolean>("perfil_abrir", { _email: email, _chave: chave(n) });
    const lerP = async (n: number | string) => (await servico("fc_perfil_ler", { _chave: chave(n) })).data as Obj | null;
    await q("INSERT INTO public.receita_cobrancas (chave, email, nome, pedido, tipo, status, valor, moeda, paga_em) VALUES ('k-nome', $1, 'Ana Compra', 'p-nome', 'primeira', 'paga', 10, 'BRL', now())", [ANA]);
    expect(await abrirPerfil("s")).toBe(true); expect(await abrirPerfil("s")).toBe(true); expect(await abrirPerfil("s", BETO)).toBe(false); // a chave é de uma conta só
    expect(await abrirPerfil("x", "ninguem@fc.test")).toBe(false); expect(await app("perfil_abrir", { _email: ANA, _chave: "curta" })).toBe(false);
    expect(await lerP("s")).toMatchObject({ email: ANA, nome: null, nome_compra: null }); expect(await app("minha_assinatura", { _chave: chave("s") })).toMatchObject({ email: ANA });
    expect((await servico("fc_perfil_nome", { _chave: chave("s"), _nome: "Ana" })).data).toBe(true); expect(await lerP("s")).toMatchObject({ nome: "Ana" }); expect(await lerP("outra")).toBeNull();
    for (const t of ["SELECT * FROM public.perfil_sessoes", "SELECT public.fc_conta_da_chave('x')", "SELECT public.fc_perfil_ler('x')"]) await expect(db.transaction(async (tx) => { await tx.exec("SET LOCAL ROLE anon"); await tx.query(t); })).rejects.toThrow(/permission denied/);
    // Ligado: a sessão sozinha não vale; não abre outra; quem já estava conectado edita, mas não vê os dispositivos sem o código.
    await ligar(30); expect(await lerP("s")).toBeNull(); expect(await app("minha_assinatura", { _chave: chave("s") })).toBeNull(); expect(await abrirPerfil("t")).toBe(false);
    expect(await abrir("s")).toMatchObject({ status: "ok", confirmado: false }); expect(await lerP("s")).toMatchObject({ nome: "Ana" }); expect(await meus("s")).toBeNull();
    expect((await entrar(9)).ok).toBe(true); expect(await lerP(9)).toMatchObject({ nome_compra: "Ana Compra" });
    await q("UPDATE public.aparelhos SET bloqueado_em = now() WHERE NOT confirmado"); expect(await lerP("s")).toBeNull();
    // Trocou o e-mail da conta: a sessão antiga não abre mais.
    await q("SELECT public.fc_login_desligar()"); expect(await lerP("s")).not.toBeNull(); await q("UPDATE public.approved_emails SET email = 'ana2@fc.test' WHERE email = $1", [ANA]); expect(await lerP("s")).toBeNull();
    await q("DELETE FROM public.receita_cobrancas WHERE pedido = 'p-nome'");
  });
  it("limite do dono: 2 de mão + 1 computador, 30 dias sem uso; não liga nem desconecta", async () => {
    await ligar(); for (const n of [1, 2, 3]) expect((await entrar(n)).ok).toBe(true);
    await db.exec(ler("20270104010000_limite_tres.sql")); expect(await ativos()).toBe(3);
    expect(await q("SELECT exigir, max_celulares, max_computadores, celular_dias, computador_dias FROM public.login_config")).toEqual([{ exigir: true, max_celulares: 2, max_computadores: 1, celular_dias: 30, computador_dias: 30 }]);
    expect((await entrar("pc", PC)).ok).toBe(true); expect(await entrar("pc2", PC)).toMatchObject({ erro: "cheio", grupo: "computador", max: 1 });
    expect(await entrar(4)).toMatchObject({ erro: "cheio", grupo: "celular", max: 2 });
    await db.exec("ALTER TABLE public.login_config ALTER COLUMN max_celulares SET DEFAULT 3, ALTER COLUMN max_computadores SET DEFAULT 2, ALTER COLUMN celular_dias SET DEFAULT 180");
  });
  it("rodar o SQL de novo não religa nem muda limite; desligar volta na hora", async () => {
    await ligar(); await q("UPDATE public.login_config SET max_celulares = 5"); await db.exec(NOVA);
    expect(await q("SELECT exigir, max_celulares FROM public.login_config")).toEqual([{ exigir: true, max_celulares: 5 }]);
    await q("SELECT public.fc_login_desligar()"); expect(await abrir(1)).toEqual({ exigir: false });
  });
  it("só o dono liga: o app e as funções não conseguem", async () => {
    for (const papel of [anon, como("authenticated"), servico]) for (const x of ["fc_login_ligar", "fc_login_desligar"]) expect((await papel(x, {})).error?.message).toMatch(/permission denied/);
  });
  it("o bloco VOLTAR ATRÁS desfaz tudo e a migração entra de novo", async () => {
    const volta = NOVA.slice(NOVA.indexOf("-- VOLTAR ATRÁS")).split("\n").slice(1).map((l) => l.replace(/^--\s?/, "")).join("\n");
    await db.exec(volta);
    expect(await q("SELECT 1 FROM pg_class WHERE relname IN ('aparelhos', 'login_config', 'aparelhos_avisos', 'login_tentativas')")).toHaveLength(0);
    await q("UPDATE public.approved_emails SET email = 'outra@fc.test' WHERE email = $1", [ANA]); // nenhum gatilho órfão
    await db.exec(NOVA); expect(await app("login_exige_codigo", {})).toBe(false);
  });
});

describe("entrar com código", () => {
  beforeEach(async () => { await ligar(); });
  it("sem código não entra; com ele, a mesma chave abre o app, o Meu perfil e a IA", async () => {
    expect(await abrir(1)).toMatchObject({ status: "codigo" });
    expect(await entrar(1)).toEqual({ ok: true });
    expect(await abrir(1)).toMatchObject({ status: "ok", confirmado: true });
    expect(await app("minha_assinatura", { _chave: chave(1) })).toMatchObject({ email: ANA });
    expect(await app("fc_porta", { _chave: chave(1), _email: BETO })).toEqual({ ok: true, email: ANA }); // o e-mail digitado não manda
    expect(cartas).toHaveLength(1); // primeiro dispositivo: sem "Foi você?"
    const tudo = JSON.stringify([await q("SELECT * FROM public.aparelhos"), await q("SELECT * FROM public.assinatura_codigos"), await q("SELECT * FROM public.aparelhos_registro")]);
    expect(tudo).not.toContain(chave(1)); expect(tudo).not.toContain("9.9.9.9\",\"sistema");
  });
  it("código errado, de outra pessoa, repetido e vencido; repetir o pedido certo não ocupa outra vaga", async () => {
    await ped({ acao: "pedir", email: ANA }); const c = codigo();
    expect((await ped({ acao: "entrar", email: BETO, codigo: c, chave: chave(9), aparelho: IPHONE })).erro).toBe("vencido");
    expect((await ped({ acao: "entrar", email: ANA, codigo: c === "000000" ? "111111" : "000000", chave: chave(1), aparelho: IPHONE })).erro).toBe("errado");
    expect((await ped({ acao: "entrar", email: ANA, codigo: c, chave: chave(1), aparelho: IPHONE })).ok).toBe(true);
    expect((await ped({ acao: "entrar", email: ANA, codigo: c, chave: chave(1), aparelho: IPHONE })).ok).toBe(true); // resposta perdida
    expect(await ativos()).toBe(1);
    expect((await ped({ acao: "entrar", email: ANA, codigo: c, chave: chave(2), aparelho: IPHONE })).erro).toBe("vencido");
    expect((await ped({ acao: "entrar", email: ANA, codigo: c, chave: "abc", aparelho: IPHONE })).ok).toBe(false);
    await q("DELETE FROM public.assinatura_codigos"); await ped({ acao: "pedir", email: ANA }); await q("UPDATE public.assinatura_codigos SET criado_em = now() - interval '16 minutes'");
    expect((await ped({ acao: "entrar", email: ANA, codigo: codigo(), chave: chave(3), aparelho: IPHONE })).erro).toBe("vencido");
  });
  it("5 erros matam o código; 40 erros do mesmo endereço param por um dia", async () => {
    await ped({ acao: "pedir", email: ANA }); const c = codigo(), errado = c === "000000" ? "111111" : "000000";
    for (let i = 0; i < 5; i++) expect((await ped({ acao: "entrar", email: ANA, codigo: errado, chave: chave(1), aparelho: IPHONE })).erro).toBe("errado");
    expect((await ped({ acao: "entrar", email: ANA, codigo: c, chave: chave(1), aparelho: IPHONE })).erro).toBe("vencido");
    await q("UPDATE public.login_config SET erros_origem_dia = 6");
    expect((await ped({ acao: "entrar", email: BETO, codigo: c, chave: chave(1), aparelho: IPHONE })).erro).toBe("limite");
    expect((await ped({ acao: "entrar", email: BETO, codigo: c, chave: chave(1), aparelho: IPHONE }, "1.1.1.1")).erro).toBe("vencido");
  });
  it("4º celular: mostra os 3, a pessoa escolhe, e o código não precisa ser pedido de novo; computador tem conta separada", async () => {
    for (const n of [1, 2, 3]) expect((await entrar(n)).ok).toBe(true);
    expect((await entrar("pc1", PC)).ok).toBe(true); expect((await entrar("pc2", PC)).ok).toBe(true);
    const r = await entrar(4);
    expect(r).toMatchObject({ ok: false, erro: "cheio", grupo: "celular", max: 3, faltam: 1 }); expect(r.aparelhos).toHaveLength(3);
    expect(await ativos()).toBe(5);
    const n = cartas.length, sai = r.aparelhos![2].id;
    expect(await ped({ acao: "entrar", email: ANA, chave: chave(4), aparelho: IPHONE, tirar: [sai] })).toEqual({ ok: true });
    expect(cartas.slice(n).filter((c) => /\d{6}/.test(c.assunto))).toHaveLength(0);
    expect(await ativos()).toBe(5); expect((await meus(4))!.aparelhos.map((a) => a.id)).not.toContain(sai);
    expect(await entrar("pc3", PC)).toMatchObject({ erro: "cheio", grupo: "computador", max: 2 });
    // A permissão de 30 minutos é só daquele aparelho e acaba quando ele entra.
    expect((await ped({ acao: "entrar", email: ANA, chave: chave(5), aparelho: IPHONE, tirar: [sai] })).erro).toBe("vencido");
  });
  it("o banco recusa o 4º por qualquer caminho, e ninguém volta por atualização", async () => {
    for (const n of [1, 2, 3]) await entrar(n);
    const id = (await q<{ id: string }>("SELECT id FROM public.approved_emails WHERE email = $1", [ANA]))[0].id;
    await expect(q("INSERT INTO public.aparelhos (conta_id, chave_hash, entrada, grupo, tipo, sistema, navegador, expira_em) VALUES ($1, $2, 'codigo', 'celular', 'celular', 'iphone', 'safari', now() + interval '1 day')", [id, chave("x")])).rejects.toThrow(/limite_aparelhos/);
    await q("UPDATE public.aparelhos SET bloqueado_em = now() WHERE chave_hash = $1", [createHash("sha256").update(chave(1)).digest("hex")]); await entrar(4);
    await expect(q("UPDATE public.aparelhos SET bloqueado_em = NULL")).rejects.toThrow(/aparelho_fixo/);
  });
  it("iPhone, iPad e Android não passam por computador; valor inventado vira 'outro'", async () => {
    await entrar(1, { sistema: "iphone", tipo: "computador", navegador: "<script>" }); await entrar(2, { sistema: "ipad", tipo: "computador" }); await entrar(3, { sistema: "android", tipo: "computador", temporario: true });
    expect(await q("SELECT DISTINCT grupo, temporario FROM public.aparelhos")).toEqual([{ grupo: "celular", temporario: false }]);
    expect(await entrar(4)).toMatchObject({ erro: "cheio", grupo: "celular" });
  });
  it("computador 30 dias parado sai da conta; emprestado dura 12 h e não renova; celular em uso renova", async () => {
    await entrar("pc", PC); await entrar("lan", { ...PC, temporario: true }); await entrar(1);
    const horas = async (t: string) => Math.round((await q<{ h: number }>(`SELECT extract(epoch FROM expira_em - now())::float / 3600 AS h FROM public.aparelhos WHERE ${t}`))[0].h);
    expect(await horas("temporario")).toBe(12); expect(await horas("grupo = 'computador' AND NOT temporario")).toBe(720); expect(await horas("grupo = 'celular'")).toBe(4320);
    await q("UPDATE public.aparelhos SET ultimo_uso = now() - interval '5 hours', expira_em = expira_em - interval '5 hours'");
    for (const n of ["pc", "lan", 1]) expect((await abrir(n, ANA, [], n === 1 ? IPHONE : PC)).status).toBe("ok");
    expect(await horas("temporario")).toBe(7); expect(await horas("grupo = 'computador' AND NOT temporario")).toBe(720);
    await q("UPDATE public.aparelhos SET expira_em = now() - interval '1 second' WHERE grupo = 'computador'");
    expect((await abrir("pc", ANA, [], PC)).status).toBe("codigo"); expect(await app("fc_porta", { _chave: chave("lan"), _email: ANA })).toMatchObject({ ok: false });
    expect((await entrar("a", PC)).ok).toBe(true); expect((await entrar("b", PC)).ok).toBe(true);
  });
  it("dono entra com a senha de admin, sem código; senha errada não entra", async () => {
    await q("INSERT INTO public.approved_emails (email) VALUES ('dono@fc.test')");
    expect((await ped({ acao: "entrar", email: "dono@fc.test", senha: "errada", chave: chave("d"), aparelho: PC })).erro).toBe("errado");
    expect((await ped({ acao: "entrar", email: "dono@fc.test", senha: "senha-certa", chave: chave("d"), aparelho: PC })).ok).toBe(true);
    expect((await ped({ acao: "entrar", email: ANA, senha: "senha-certa", chave: chave("e"), aparelho: PC })).erro).toBe("errado");
    expect(cartas).toHaveLength(0);
  });
});

describe("transição: quem já estava conectado", () => {
  const sessao = (id: string, email = ANA, quando = "now() - interval '2 days'") => q(`INSERT INTO public.uso_eventos (email, acao, sessao, ocorreu_em) VALUES ($1, 'sessao', $2, ${quando})`, [email, id]);
  it("continua sem código; com prova ninguém é incomodado; sem prova, o dispositivo confirmado pergunta", async () => {
    await sessao("sessaoantiga01"); await ligar(30);
    expect(await abrir(1, ANA, ["sessaoantiga01"])).toMatchObject({ status: "ok", confirmado: false });
    await entrar(2); expect((await abrir(2)).avisos).toEqual([]);
    expect(await abrir(3, ANA, ["inventada00"])).toMatchObject({ status: "ok", confirmado: false });
    await q("UPDATE public.aparelhos_avisos SET resposta = 'sim' WHERE token_hash IS NOT NULL");
    expect((await abrir(2)).avisos).toHaveLength(1);
    expect(cartas.filter((c) => !/\d{6}/.test(c.assunto))).toHaveLength(1); // só o do dispositivo 2, que entrou com código
  });
  it("prova: só a de antes de ligar, da própria conta, e uma vez só", async () => {
    await sessao("sessaoantiga01"); await sessao("sessaodobeto1", BETO); await ligar(30); await sessao("sessaodepois1", ANA, "now() + interval '1 second'");
    await q("UPDATE public.login_config SET transicao_exige_prova = true");
    for (const p of [[], ["sessaodobeto1"], ["sessaodepois1"]]) expect((await abrir(1, ANA, p)).status).toBe("codigo");
    expect((await abrir(1, ANA, ["sessaoantiga01"])).status).toBe("ok"); expect((await abrir(2, ANA, ["sessaoantiga01"])).status).toBe("codigo");
  });
  it("não confirmado usa o app e o perfil, mas não vê dispositivos nem desconecta ninguém", async () => {
    await ligar(30); await abrir(1); await entrar(2);
    expect(await app("minha_assinatura", { _chave: chave(1) })).toMatchObject({ email: ANA }); expect(await meus(1)).toBeNull();
    expect(await app("aparelho_desconectar", { _chave: chave(1), _id: null })).toBeNull(); expect(await ativos()).toBe(2);
    expect(await app("fc_porta", { _chave: chave(1), _email: null })).toMatchObject({ ok: true, email: ANA });
    // Confirmar depois é o mesmo dispositivo: não ocupa outra vaga nem pergunta "Foi você?".
    const n = cartas.length; expect(await entrar(1)).toEqual({ ok: true }); expect(cartas.length).toBe(n + 1); expect(await ativos()).toBe(2); expect((await meus(1))!.aparelhos).toHaveLength(2);
  });
  it("mais de 3 antigos: ninguém cai; para entrar um novo, precisa caber no limite", async () => {
    await ligar(30); for (const n of [1, 2, 3, 4, 5]) expect((await abrir(n)).status).toBe("ok");
    const r = await entrar(6); expect(r).toMatchObject({ erro: "cheio", faltam: 3 }); expect(await ativos()).toBe(5);
    expect(await ped({ acao: "entrar", email: ANA, chave: chave(6), aparelho: IPHONE, tirar: [r.aparelhos![0].id] })).toMatchObject({ erro: "cheio", faltam: 2 });
    expect((await ped({ acao: "entrar", email: ANA, chave: chave(6), aparelho: IPHONE, tirar: r.aparelhos!.slice(1, 3).map((a) => a.id) })).ok).toBe(true);
    expect(await ativos()).toBe(3);
  });
  it("acabou o prazo, teto de 10 por conta, de 20 por endereço, e conta que já desconectou alguém: só com código", async () => {
    await ligar(30); for (let n = 1; n <= 10; n++) await abrir(n); expect((await abrir(11)).status).toBe("codigo");
    expect((await abrir("b1", BETO)).status).toBe("ok"); await q("UPDATE public.login_config SET antigos_origem_dia = 11"); expect((await abrir("b2", BETO)).status).toBe("codigo");
    await q("UPDATE public.login_config SET antigos_origem_dia = 99"); await entrar("bc", IPHONE, {}, BETO); await app("aparelho_desconectar", { _chave: chave("bc"), _id: null });
    expect((await abrir("b1", BETO)).status).toBe("codigo"); expect((await abrir("b3", BETO)).status).toBe("codigo");
    await q("UPDATE public.login_config SET transicao_ate = now()"); expect((await abrir(12)).status).toBe("codigo"); expect((await abrir(1)).status).toBe("ok");
  });
  it("quem confirmou no Meu perfil antes de ligar não precisa de outro código, nem depois do prazo", async () => {
    await ped({ acao: "pedir", email: ANA }); const k = (await ped({ acao: "confirmar", email: ANA, codigo: codigo() })).chave;
    await q("UPDATE public.assinatura_chaves SET criada_em = now() - interval '1 hour'"); await ligar(0);
    expect(await app("aparelho_abrir", { _chave: k, _email: BETO, _provas: [], _ap: IPHONE })).toMatchObject({ status: "ok", confirmado: true, email: ANA });
  });
  it("porta: sem chave passa só na transição; chave errada nunca passa", async () => {
    await ligar(30); expect(await app("fc_porta", { _chave: null, _email: ANA })).toMatchObject({ ok: true }); expect(await app("fc_porta", { _chave: chave("z"), _email: ANA })).toEqual({ ok: false, motivo: "aparelho" });
    await ligar(0); expect(await app("fc_porta", { _chave: null, _email: ANA })).toEqual({ ok: false, motivo: "aparelho" });
    await entrar(1); await q("UPDATE public.approved_emails SET expires_at = now() - interval '1 day' WHERE email = $1", [ANA]); expect(await app("fc_porta", { _chave: chave(1), _email: ANA })).toEqual({ ok: false, motivo: "acesso" });
  });
});

describe("dispositivo alheio", () => {
  beforeEach(async () => { await ligar(); });
  it("com a chave de uma conta ou só com o e-mail, nada se vê nem se mexe na outra", async () => {
    await entrar(1); await entrar(2); await entrar("b", IPHONE, {}, BETO);
    const daAna = (await meus(1))!.aparelhos.map((a) => a.id);
    expect((await meus("b"))!.aparelhos.map((a) => a.id)).not.toContain(daAna[0]);
    expect(await app("aparelho_desconectar", { _chave: chave("b"), _id: daAna[0] })).toBe(0);
    const aviso = (await q<{ id: string }>("SELECT id FROM public.aparelhos_avisos"))[0].id;
    expect(await app("aparelho_responder", { _chave: chave("b"), _aviso: aviso, _resposta: "nao" })).toBe(false);
    const r = await entrar("b9", IPHONE, { tirar: daAna }, BETO); expect(r.ok).toBe(true); // ids de outra conta no pedido não fazem nada
    expect(await ativos()).toBe(2);
    for (const c of [ANA, "", null, chave("z")]) { expect(await app("meus_aparelhos", { _chave: c })).toBeNull(); expect(await app("aparelho_desconectar", { _chave: c, _id: daAna[0] })).toBeNull(); expect(await app("aparelho_sair", { _chave: c })).toBe(false); }
  });
  it("tabelas e funções internas fechadas", async () => {
    for (const papel of ["anon", "authenticated"]) {
      for (const t of ["login_config", "aparelhos", "aparelhos_contas", "aparelhos_avisos", "avisos_emails", "aparelhos_registro", "login_tentativas"]) for (const s of [`SELECT * FROM public.${t}`, `DELETE FROM public.${t}`])
        await expect(db.transaction(async (tx) => { await tx.exec(`SET LOCAL ROLE ${papel}`); await tx.query(s); }), s).rejects.toThrow(/permission denied/);
      const abertas = (await q<{ n: string }>("SELECT p.proname AS n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND has_function_privilege($1, p.oid, 'EXECUTE') AND (p.proname LIKE 'fc\\_%' OR p.proname LIKE '%aparelho%' OR p.proname LIKE 'login%')", [papel])).map((x) => x.n).sort();
      expect(abertas).toEqual(["admin_aparelho_tirar", "admin_aparelhos", "aparelho_abrir", "aparelho_aviso", "aparelho_desbloquear", "aparelho_desconectar", "aparelho_push", "aparelho_responder", "aparelho_sair", "fc_porta", "fc_troca_moedas", "login_exige_codigo", "meus_aparelhos"]);
    }
  });
  it("desconectar um, os outros e sair: perde app, perfil e IA na hora", async () => {
    await entrar(1); await entrar(2); await entrar(3);
    const l = (await meus(1))!.aparelhos; expect(l[0].este).toBe(true);
    expect(await app("aparelho_desconectar", { _chave: chave(1), _id: l[1].id })).toBe(1); expect(await ativos()).toBe(2);
    expect(await app("aparelho_desconectar", { _chave: chave(1), _id: null })).toBe(1); expect((await meus(1))!.aparelhos).toHaveLength(1);
    for (const n of [2, 3]) { expect((await abrir(n)).status).toBe("codigo"); expect(await app("minha_assinatura", { _chave: chave(n) })).toBeNull(); expect(await app("fc_porta", { _chave: chave(n), _email: ANA })).toMatchObject({ ok: false }); }
    expect(await app("aparelho_sair", { _chave: chave(1) })).toBe(true); expect(await ativos()).toBe(0);
  });
  it("chave só do Meu perfil (fora da lista) não sobrevive a 'não fui eu' nem a desconectar todos", async () => {
    await entrar(1);
    for (const fim of ["todos", "nao"]) {
      await q("DELETE FROM public.assinatura_codigos"); await ped({ acao: "pedir", email: ANA }); const k = (await ped({ acao: "confirmar", email: ANA, codigo: codigo() })).chave;
      expect(await app("minha_assinatura", { _chave: k })).not.toBeNull(); expect(await app("fc_porta", { _chave: k, _email: ANA })).toMatchObject({ ok: false });
      if (fim === "todos") await app("aparelho_desconectar", { _chave: chave(1), _id: null }); else { await entrar(2); await app("aparelho_responder", { _chave: chave(1), _aviso: (await abrir(1)).avisos![0].id, _resposta: "nao" }); }
      expect(await app("minha_assinatura", { _chave: k }), fim).toBeNull(); expect(await app("minha_assinatura", { _chave: chave(1) })).not.toBeNull();
    }
  });
  it("excluir a conta apaga tudo; trocar o e-mail derruba os dispositivos", async () => {
    await entrar(1); await entrar(2); await entrar("b", IPHONE, {}, BETO);
    await q("DELETE FROM public.approved_emails WHERE email = $1", [ANA]); await q("UPDATE public.approved_emails SET email = 'novo@fc.test' WHERE email = $1", [BETO]);
    for (const t of ["aparelhos", "aparelhos_avisos", "assinatura_chaves"]) expect(await q(`SELECT 1 FROM public.${t}`), t).toHaveLength(0);
    expect((await q<{ n: number }>("SELECT count(*)::int AS n FROM public.aparelhos_registro r JOIN public.approved_emails e ON e.id = r.conta_id"))[0].n).toBe((await q("SELECT 1 FROM public.aparelhos_registro")).length);
  });
});

describe("Foi você?", () => {
  const T = (x: string) => `${x}${"t".repeat(120)}`;
  const inscrever = (n: number | string, t: string) => app("aparelho_push", { _chave: chave(n), _token: t, _antigo: null, _lang: "pt-BR", _plataforma: "ios" });
  beforeEach(async () => { await ligar(); });
  it("avisa por notificação quem já ativou; sem nenhuma entregue, por e-mail; nunca no pedido do código", async () => {
    await entrar(1); expect(pushes).toHaveLength(0); expect(await inscrever(1, T("a"))).toBe("ok");
    await entrar(2); expect(pushes).toEqual([{ tokens: [T("a")], link: expect.stringMatching(/^\/foi-voce#t=[0-9a-f]{64}$/) }]); expect(cartas).toHaveLength(2);
    pushOk = 0; await entrar(3); expect(cartas.at(-1)).toMatchObject({ para: ANA, assunto: "Foi você que entrou no aplicativo?" }); expect(cartas.at(-1)!.texto).toContain("iPhone, Safari");
    await ped({ acao: "pedir", email: ANA }); expect(pushes).toHaveLength(2);
  });
  it("inscrição só com o e-mail não recebe a pergunta (senão o invasor a responderia)", async () => {
    await entrar(1); await app("push_inscrever", { _email: ANA, _token: T("z"), _antigo: null, _lang: "pt-BR", _plataforma: "ios" });
    await entrar(2); expect(pushes).toHaveLength(0); expect(cartas.at(-1)!.assunto).toMatch(/Foi você/);
  });
  it("abrir o link não muda nada; 'não fui eu' derruba só aquele, uma vez; a conta continua", async () => {
    await entrar(1); await inscrever(1, T("a")); await entrar(2); await inscrever(2, T("b")); const tk = tokenDoAviso();
    await ped({ acao: "pedir", email: ANA }); const aberto = codigo();
    for (let i = 0; i < 3; i++) expect(await app("aparelho_aviso", { _token: tk, _resposta: null })).toMatchObject({ status: "aberto", email: "a***@fc.test", aparelho: { sistema: "iphone" } });
    expect((await abrir(2)).status).toBe("ok");
    expect(await app("aparelho_aviso", { _token: tk, _resposta: "nao" })).toEqual({ status: "respondido", resposta: "nao" });
    expect(await app("aparelho_aviso", { _token: tk, _resposta: "sim" })).toEqual({ status: "respondido", resposta: "nao" });
    expect((await abrir(2)).status).toBe("bloqueado"); expect((await abrir(1)).status).toBe("ok"); expect(await app("fc_porta", { _chave: chave(2), _email: ANA })).toMatchObject({ ok: false });
    expect(await q("SELECT token FROM public.push_inscricoes")).toEqual([{ token: T("a") }]);
    expect((await ped({ acao: "entrar", email: ANA, codigo: aberto, chave: chave(7), aparelho: IPHONE })).erro).toBe("vencido"); // código que estava aberto morreu
    expect((await entrar("novachave", IPHONE, { anterior: chave(2) })).erro).toBe("bloqueado"); // o mesmo navegador não volta com outra chave
    const b = (await meus(1))!.bloqueados[0].id; expect(await app("aparelho_desbloquear", { _chave: chave(1), _id: b })).toBe(true);
    expect((await entrar(2)).ok).toBe(true);
  });
  it("dentro do app: o confirmado responde; quem está sob pergunta não responde sobre ninguém nem desbloqueia", async () => {
    await entrar(1); await entrar(2); const v = (await abrir(1)).avisos!; expect(v).toHaveLength(1); expect((await abrir(2)).avisos).toEqual([]);
    expect(await app("aparelho_responder", { _chave: chave(2), _aviso: v[0].id, _resposta: "sim" })).toBe(false);
    await entrar(3); const outro = (await q<{ id: string }>("SELECT id FROM public.aparelhos_avisos ORDER BY criado_em DESC LIMIT 1"))[0].id;
    expect(await app("aparelho_responder", { _chave: chave(2), _aviso: outro, _resposta: "nao" })).toBe(false);
    expect(await app("aparelho_responder", { _chave: chave(1), _aviso: v[0].id, _resposta: "sim" })).toBe(true); expect(await app("aparelho_responder", { _chave: chave(1), _aviso: outro, _resposta: "nao" })).toBe(true);
    expect((await abrir(3)).status).toBe("bloqueado"); expect((await abrir(1)).avisos).toEqual([]);
  });
  it("invasor que tira todo mundo ao entrar ainda é denunciado, e o token vence em 7 dias", async () => {
    await entrar(1); await inscrever(1, T("a")); await entrar(2); await entrar(3); const r = await entrar(4); pushes = [];
    await ped({ acao: "entrar", email: ANA, chave: chave(4), aparelho: IPHONE, tirar: r.aparelhos!.map((a) => a.id) });
    expect(pushes.at(-1)!.tokens).toEqual([T("a")]); const tk = tokenDoAviso();
    await q("UPDATE public.aparelhos_avisos SET expira_em = now()"); expect(await app("aparelho_aviso", { _token: tk, _resposta: "nao" })).toEqual({ status: "vencido" }); expect((await abrir(4)).status).toBe("ok");
    for (const t of ["", "x", "0".repeat(64), null]) expect(await app("aparelho_aviso", { _token: t, _resposta: "nao" })).toEqual({ status: "vencido" });
  });
  it("e-mail do aviso nos 7 idiomas", () => {
    for (const l of IDIOMAS_EMAIL) { const m = emailDoAviso("iPhone, Safari", l, ANA, "https://app.exemplo/foi-voce#t=abc", cfg); expect(m.html, l).toContain("https://app.exemplo/foi-voce#t=abc"); expect(m.texto, l).toContain("iPhone, Safari"); expect(m.html + m.texto, l).not.toMatch(/\{\w+\}/); }
  });
});

describe("limites de e-mail e liberação do suporte", () => {
  beforeEach(async () => { await ligar(); });
  it("3 por hora por pessoa (espera); 20 por endereço, 60 no dia e 85 com a venda (limite); tudo na login_config", async () => {
    for (let i = 0; i < 3; i++) expect((await ped({ acao: "pedir", email: ANA })).ok).toBe(true);
    expect(await ped({ acao: "pedir", email: ANA })).toEqual({ ok: false, erro: "limite", detalhe: "espera" });
    await q("UPDATE public.login_config SET codigos_origem_dia = 3"); expect(await ped({ acao: "pedir", email: BETO })).toMatchObject({ detalhe: "limite" }); expect((await ped({ acao: "pedir", email: BETO }, "1.1.1.1")).ok).toBe(true);
    await q("UPDATE public.login_config SET codigos_dia = 4"); expect(await ped({ acao: "pedir", email: BETO }, "2.2.2.2")).toMatchObject({ detalhe: "limite" });
    await q("UPDATE public.login_config SET codigos_dia = 60, emails_dia = 10"); await q("INSERT INTO public.email_envios (tipo) SELECT 'boas_vindas' FROM generate_series(1, 6)"); expect(await ped({ acao: "pedir", email: BETO }, "2.2.2.2")).toMatchObject({ detalhe: "limite" });
    expect(await ped({ acao: "pedir", email: "ninguem@fc.test" }, "3.3.3.3")).toEqual({ ok: true }); expect(cartas).toHaveLength(4);
  });
  it("aviso sem cota não sai por e-mail, mas a pergunta aparece no app", async () => {
    await q("UPDATE public.login_config SET avisos_email_dia = 0"); await entrar(1); await entrar(2);
    expect(cartas.every((c) => /\d{6}/.test(c.assunto))).toBe(true); expect((await abrir(1)).avisos).toHaveLength(1);
  });
  it("suporte: código para passar ao cliente, um uso, com motivo e registro; só com a chave de admin", async () => {
    await q("UPDATE public.login_config SET codigos_dia = 0");
    expect((await anon("admin_liberar_entrada", { _admin_email: "dono@fc.test", _admin_password: "senha-certa", _email: ANA, _motivo: "não chegou" })).error?.message).toMatch(/unauthorized/);
    const adm = { _admin_email: "dono@fc.test", _admin_password: (await app<{ chave: string }>("admin_receita_entrar", { _admin_email: "dono@fc.test", _admin_password: "senha-certa" })).chave };
    expect(await app("admin_liberar_entrada", { ...adm, _email: ANA, _motivo: " " })).toEqual({ erro: "motivo" });
    const { codigo: c, minutos } = await app<{ codigo: string; minutos: number }>("admin_liberar_entrada", { ...adm, _email: ANA, _motivo: "e-mail não chegou" }); expect(c).toMatch(/^\d{6}$/); expect(minutos).toBe(60);
    await q("UPDATE public.assinatura_codigos SET criado_em = now() - interval '40 minutes', vale_ate = now() + interval '20 minutes'");
    expect((await ped({ acao: "entrar", email: ANA, codigo: c, chave: chave(1), aparelho: IPHONE })).ok).toBe(true); expect((await ped({ acao: "entrar", email: ANA, codigo: c, chave: chave(2), aparelho: IPHONE })).ok).toBe(false);
    const d = await app<{ aparelhos: { id: string }[]; registro: Obj[] }>("admin_aparelhos", { ...adm, _email: ANA });
    expect(d.aparelhos).toHaveLength(1); expect(d.registro).toEqual([expect.objectContaining({ acao: "entrou", quem: "suporte" }), expect.objectContaining({ acao: "liberou", quem: "dono@fc.test", motivo: "e-mail não chegou" })]);
    expect(await app("admin_aparelho_tirar", { ...adm, _email: ANA, _id: null })).toBe(1); expect((await abrir(1)).status).toBe("codigo");
    for (const [n, a] of [["admin_aparelhos", { _email: ANA }], ["admin_aparelho_tirar", { _email: ANA, _id: null }]] as const) expect((await anon(n, { _admin_email: "dono@fc.test", _admin_password: chave(1), ...a })).error?.message).toMatch(/unauthorized/);
  });
  it("IPv6 conta pela rede da casa", () => {
    expect(redeDe("2804:14c:1:2:aaaa:bbbb:cccc:dddd")).toBe(redeDe("2804:014c:1:2::1")); expect(redeDe("2804:14c:1:3::1")).not.toBe(redeDe("2804:14c:1:2::1")); expect(redeDe("1.2.3.4")).toBe("1.2.3.4"); expect(redeDe("::ffff:1.2.3.4")).toBe("::ffff:1.2.3.4");
  });
});
