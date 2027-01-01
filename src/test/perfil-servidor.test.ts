// @vitest-environment node
/** Perfil ponta a ponta com dados fictícios: função perfil de verdade + migração 20270101010000 num Postgres em memória. */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";
import { PGlite } from "@electric-sql/pglite";
import { pgcrypto } from "@electric-sql/pglite/contrib/pgcrypto";
import { beforeAll, beforeEach, describe, expect, it } from "vitest";
import { atender } from "../../supabase/functions/perfil/perfil";
import { limparJpeg, nomeValido, sugestaoDeNome } from "../../supabase/functions/_shared/perfil";

const ler = (n: string) => readFileSync(resolve(process.cwd(), "supabase/migrations", n), "utf8");
const BASE = /const BASE = `([\s\S]*?)`;/.exec(readFileSync(resolve(process.cwd(), "src/test/receita-consumo-sql.test.ts"), "utf8"))![1].replace(/\\\$/g, "$");
let db: PGlite;
const arquivos = new Map<string, Uint8Array>();
let storageFora = false;
const chamarSql = (papel: string) => async (nome: string, a: Record<string, unknown>) => {
  const ks = Object.keys(a);
  try {
    const v = await db.transaction(async (tx) => {
      await tx.exec(`SET LOCAL ROLE ${papel}`);
      return (await tx.query<{ v: unknown }>(`SELECT public.${nome}(${ks.map((k, i) => `${k} => $${i + 1}`).join(", ")}) AS v`, ks.map((k) => (a[k] && typeof a[k] === "object" ? JSON.stringify(a[k]) : a[k])))).rows[0]?.v ?? null;
    });
    return { data: v, error: null };
  } catch (e) { return { data: null, error: e as Error }; }
};
const sb = {
  rpc: chamarSql("service_role"),
  storage: { from: () => ({
    upload: async (c: string, b: Uint8Array) => { if (storageFora) return { error: {} }; arquivos.set(c, b); return { error: null }; },
    remove: async (l: string[]) => { if (storageFora) return { error: {} }; l.forEach((c) => arquivos.delete(c)); return { error: null }; },
    createSignedUrl: async (c: string, s: number) => (arquivos.has(c) ? { data: { signedUrl: `https://x/${c}?vence=${s}` }, error: null } : { data: null, error: {} }),
  }) },
};
const ped = (b: object) => atender(b, { sb, chamador: { rpc: chamarSql("anon") } }).then((r) => r.corpo as Record<string, string | null | boolean>);
const ANA = "a".repeat(64), BETO = "b".repeat(64);
const conta = async (e: string) => (await db.query<{ id: string }>("SELECT id FROM public.approved_emails WHERE email = $1", [e])).rows[0]?.id;

/** JPEG mínimo bem formado, com Exif (localização) e comentário para provar que saem. */
function jpeg({ lado = 512, extra = [] as number[], exif = true } = {}): Uint8Array {
  const seg = (m: number, d: number[]) => [0xff, m, (d.length + 2) >> 8, (d.length + 2) & 255, ...d];
  const txt = (s: string) => [...s].map((c) => c.charCodeAt(0));
  return Uint8Array.from([0xff, 0xd8, ...seg(0xe0, txt("JFIF\0\x01\x01\0\0\x01\0\x01\0\0")), ...(exif ? [...seg(0xe1, txt("Exif\0\0GPS-23.55,-46.63")), ...seg(0xfe, txt("comentario-secreto"))] : []),
    ...seg(0xdb, Array(65).fill(1)), ...seg(0xc0, [8, lado >> 8, lado & 255, lado >> 8, lado & 255, 1, 1, 0x11, 0]), ...seg(0xda, [1, 1, 0, 0, 63, 0]), 1, 2, 0xff, 0, 3, 0xff, 0xd0, 4, 0xff, 0xd9, ...extra]);
}
const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");
const foto = b64(jpeg());

beforeAll(async () => {
  db = new PGlite({ extensions: { pgcrypto } });
  await db.exec(BASE);
  await db.exec("CREATE SCHEMA IF NOT EXISTS storage; CREATE TABLE IF NOT EXISTS storage.buckets (id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[])");
  for (const m of ["20261121010000_admin_sessao_e_push.sql", "20261227010000_receita.sql", "20261228010000_receita_consumo.sql", "20261229010000_receita_senha_dono.sql", "20261230010000_financeiro.sql", "20261231010000_minha_assinatura.sql"]) await db.exec(ler(m));
  await db.exec(ler("20270101010000_perfil.sql"));
  await db.exec(ler("20270101010000_perfil.sql")); // idempotente
}, 60_000);
beforeEach(async () => {
  arquivos.clear(); storageFora = false;
  await db.exec("DELETE FROM public.approved_emails; TRUNCATE public.perfil_fotos_fila, public.receita_cobrancas CASCADE");
  for (const [e, c] of [["ana@fc.test", ANA], ["beto@fc.test", BETO]]) {
    await db.query("INSERT INTO public.approved_emails (email) VALUES ($1)", [e]);
    await db.query("INSERT INTO public.assinatura_chaves (hash, email, expira_em) VALUES ($1, $2, now() + interval '1 day')", [createHash("sha256").update(c).digest("hex"), e]);
  }
});

describe("perfil: só a própria pessoa", () => {
  it("nome e foto de uma não aparecem para a outra; o arquivo fica na pasta da conta", async () => {
    expect(await ped({ acao: "ler", chave: ANA })).toEqual({ ok: true, email: "ana@fc.test", nome: null, sugestao: "", foto: null });
    expect(await ped({ acao: "nome", chave: ANA, nome: "  Ana   Lima " })).toEqual({ ok: true, nome: "Ana Lima" });
    expect((await ped({ acao: "foto", chave: ANA, foto })).ok).toBe(true);
    const id = await conta("ana@fc.test");
    expect([...arquivos.keys()]).toEqual([expect.stringMatching(new RegExp(`^${id}/[0-9a-f-]{36}\\.jpg$`))]);
    expect(await ped({ acao: "ler", chave: ANA })).toMatchObject({ nome: "Ana Lima", foto: expect.stringContaining("vence=3600") });
    expect(await ped({ acao: "ler", chave: BETO })).toMatchObject({ email: "beto@fc.test", nome: null, foto: null });
  });
  it("sem chave, com e-mail no lugar, chave vencida ou inventada: nada lê nem grava", async () => {
    await db.exec("UPDATE public.assinatura_chaves SET expira_em = now() - interval '1 minute' WHERE email = 'beto@fc.test'");
    for (const chave of [undefined, "", "ana@fc.test", "0".repeat(64), BETO]) for (const b of [{ acao: "ler" }, { acao: "nome", nome: "Outro" }, { acao: "foto", foto }, { acao: "tirar_foto" }]) {
      expect(await ped({ ...b, chave, email: "ana@fc.test" })).toEqual({ ok: false, erro: "sessao" });
    }
    expect((await db.query("SELECT 1 FROM public.perfis")).rows).toHaveLength(0); expect(arquivos.size).toBe(0);
  });
  it("tabelas e funções internas fechadas; o caminho de outra conta é recusado", async () => {
    for (const papel of ["anon", "authenticated"]) {
      for (const q of ["SELECT * FROM public.perfis", "SELECT * FROM public.perfil_fotos_fila", "INSERT INTO public.perfis (conta_id) VALUES (gen_random_uuid())", "SELECT public.fc_perfil_ler('x')", "SELECT public.fc_perfil_nome('x', 'yy')", "SELECT public.fc_perfil_foto_abrir('x')", "SELECT public.fc_perfil_foto_gravar('x', null)", "SELECT public.fc_perfil_fila()", "SELECT public.fc_conta_da_chave('x')"]) {
        await expect(db.transaction(async (tx) => { await tx.exec(`SET LOCAL ROLE ${papel}`); await tx.query(q); }), `${papel} ${q}`).rejects.toThrow(/permission denied/);
      }
    }
    const { data } = await sb.rpc("fc_perfil_foto_abrir", { _chave: ANA });
    expect((await sb.rpc("fc_perfil_foto_gravar", { _chave: BETO, _caminho: (data as { caminho: string }).caminho })).data).toBe(false);
    expect((await db.query<{ public: boolean }>("SELECT public FROM storage.buckets")).rows).toEqual([{ public: false }]);
  });
  it("sugestão é o nome da compra, e some depois de confirmar", async () => {
    await db.exec("INSERT INTO public.receita_cobrancas (chave, email, nome, tipo, status, paga_em) VALUES ('k1', 'ana@fc.test', 'ANA MARIA DE SOUZA', 'primeira', 'paga', now())");
    expect((await ped({ acao: "ler", chave: ANA })).sugestao).toBe("Ana Maria de Souza");
    await ped({ acao: "nome", chave: ANA, nome: "Ana" });
    expect(await ped({ acao: "ler", chave: ANA })).toMatchObject({ nome: "Ana", sugestao: "" });
  });
});

describe("foto: troca, remoção, exclusão e Admin", () => {
  it("trocar apaga a antiga; remover apaga o arquivo; falha no Storage deixa na fila para depois", async () => {
    await ped({ acao: "foto", chave: ANA, foto }); const [um] = arquivos.keys();
    await ped({ acao: "foto", chave: ANA, foto }); expect(arquivos.size).toBe(1); expect(arquivos.has(um)).toBe(false);
    storageFora = true;
    expect(await ped({ acao: "foto", chave: ANA, foto })).toEqual({ ok: false, erro: "banco" });
    expect((await ped({ acao: "tirar_foto", chave: ANA })).ok).toBe(true);
    expect(arquivos.size).toBe(1);
    storageFora = false;
    expect(await ped({ acao: "limpar" })).toEqual({ ok: true, apagadas: 1 });
    expect(arquivos.size).toBe(0);
    // O envio que falhou no meio também tem o caminho marcado para apagar.
    expect((await db.query("SELECT 1 FROM public.perfil_fotos_fila")).rows).toHaveLength(1);
  });
  it("conta excluída leva perfil e foto; trocar o e-mail não perde nada", async () => {
    await ped({ acao: "nome", chave: ANA, nome: "Ana" }); await ped({ acao: "foto", chave: ANA, foto });
    await db.exec("UPDATE public.approved_emails SET email = 'nova@fc.test' WHERE email = 'ana@fc.test'");
    expect(await ped({ acao: "ler", chave: ANA })).toEqual({ ok: false, erro: "sessao" }); // e-mail novo, código novo
    expect((await db.query("SELECT nome FROM public.perfis")).rows).toEqual([{ nome: "Ana" }]); expect(arquivos.size).toBe(1);
    await db.exec("DELETE FROM public.approved_emails WHERE email = 'nova@fc.test'");
    expect((await db.query("SELECT 1 FROM public.perfis")).rows).toHaveLength(0);
    await ped({ acao: "limpar" }); expect(arquivos.size).toBe(0);
  });
  it("20 fotos por dia", async () => {
    for (let i = 0; i < 20; i++) expect((await ped({ acao: "foto", chave: ANA, foto })).ok).toBe(true);
    expect(await ped({ acao: "foto", chave: ANA, foto })).toEqual({ ok: false, erro: "limite" });
    expect(arquivos.size).toBe(1);
  });
  it("Admin vê e remove a foto com a chave da Receita; sem ela, não", async () => {
    await ped({ acao: "nome", chave: ANA, nome: "Ana" }); await ped({ acao: "foto", chave: ANA, foto });
    const chave = ((await chamarSql("anon")("admin_receita_entrar", { _admin_email: "dono@fc.test", _admin_password: "senha-certa" })).data as { chave: string }).chave;
    const adm = { admin_email: "dono@fc.test", email: "ana@fc.test" };
    for (const acao of ["admin_ler", "admin_tirar_foto"]) expect(await ped({ acao, ...adm, admin_chave: ANA })).toEqual({ ok: false, erro: "acesso" });
    expect(await ped({ acao: "admin_ler", ...adm, admin_chave: chave })).toMatchObject({ ok: true, nome: "Ana", foto: expect.stringContaining("https://") });
    expect(await ped({ acao: "admin_tirar_foto", ...adm, admin_chave: chave })).toEqual({ ok: true });
    expect(arquivos.size).toBe(0);
    expect(await ped({ acao: "ler", chave: ANA })).toMatchObject({ nome: "Ana", foto: null });
  });
});

describe("o que é aceito", () => {
  it("foto: só JPEG inteiro até 1024 px; localização, comentário e sobra saem do arquivo guardado", async () => {
    await ped({ acao: "foto", chave: ANA, foto: b64(jpeg({ extra: [...Buffer.from("<script>alert(1)</script>")] })) });
    const guardado = Buffer.from([...arquivos.values()][0]).toString("latin1");
    for (const s of ["Exif", "GPS", "secreto", "script"]) expect(guardado).not.toContain(s);
    expect(guardado).toContain("JFIF");
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg">${" ".repeat(200)}</svg>`), png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47]), Buffer.alloc(200)]);
    for (const ruim of [b64(svg), b64(png), b64(jpeg({ lado: 2000 })), b64(jpeg().slice(0, -2)), b64(Buffer.concat([jpeg(), Buffer.alloc(300_000)])), "não é base64", "", null, { a: 1 }]) {
      expect(await ped({ acao: "foto", chave: ANA, foto: ruim })).toEqual({ ok: false, erro: "foto" });
    }
    expect(limparJpeg(jpeg())).toEqual(jpeg({ exif: false }));
  });
  it("nome: 2 a 40 caracteres, sem link nem HTML", async () => {
    for (const n of ["José da Silva", "Pr. João", "Pr.João", "Ana-Lúcia D'Ávila", "李明", "J.R. Silva"]) expect(nomeValido(n), n).toBe(n);
    for (const n of ["A", "a".repeat(41), "<b>Ana</b>", "www.golpe.com", "golpe.com", "https://x", "ana@x.com", "12345", "", null, 5, "‮​"]) expect(nomeValido(n), String(n)).toBeNull();
    expect(nomeValido("Ana‮ Lima\n")).toBe("Ana Lima");
    expect(sugestaoDeNome("joão pedro de alcântara francisco xavier bragança")).toBe("João Pedro de Alcântara Francisco Xavier");
    expect(await ped({ acao: "nome", chave: ANA, nome: "golpe.com" })).toEqual({ ok: false, erro: "nome" });
  });
});
