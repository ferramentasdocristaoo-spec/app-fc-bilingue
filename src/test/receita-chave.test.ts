import { beforeEach, describe, expect, it, vi } from "vitest";
const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), auth: { getSession: async () => ({ data: { session: null } }) } } }));
import { esquecerChaveReceita, lerResumo, lerUso } from "@/components/admin/receita/receita-dados";

const dono = { _admin_email: "dono@fc.test", _admin_password: "minha-senha" };
const nomes = () => rpc.mock.calls.map((c) => c[0]);
let valida = "";
let n = 0;
beforeEach(() => {
  esquecerChaveReceita(); rpc.mockReset(); n = 0;
  rpc.mockImplementation(async (nome: string, a: Record<string, unknown>) => {
    if (nome === "admin_receita_entrar") {
      if (a._admin_password !== "minha-senha") return { data: { erro: "senha" }, error: null };
      valida = `chave-${++n}`; return { data: { chave: valida }, error: null };
    }
    return a._admin_password === valida ? { data: { ok: true }, error: null } : { data: null, error: { code: "P0001", message: "unauthorized" } };
  });
});

describe("Receita com e-mail e senha do dono", () => {
  it("troca a senha por uma chave só uma vez e nunca manda a senha nas leituras", async () => {
    await Promise.all([lerResumo(dono), lerUso(dono)]);
    await lerResumo(dono);
    expect(nomes().filter((x) => x === "admin_receita_entrar")).toHaveLength(1);
    for (const [nome, a] of rpc.mock.calls) if (nome !== "admin_receita_entrar") expect(a._admin_password).toBe("chave-1");
  });
  it("chave vencida: pede outra uma vez e segue, mesmo com leituras juntas", async () => {
    await lerResumo(dono); valida = "derrubada";
    await expect(Promise.all([lerResumo(dono), lerUso(dono)])).resolves.toHaveLength(2);
    expect(nomes().filter((x) => x === "admin_receita_entrar")).toHaveLength(2);
  });
  it("senha errada, muitas tentativas e SQL ausente viram a falha certa, sem repetir", async () => {
    await expect(lerResumo({ ...dono, _admin_password: "x" })).rejects.toMatchObject({ tipo: "acesso" });
    expect(rpc).toHaveBeenCalledTimes(1);
    rpc.mockResolvedValue({ data: { erro: "tentativas" }, error: null });
    await expect(lerResumo(dono)).rejects.toMatchObject({ tipo: "tentativas" });
    rpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function" } });
    await expect(lerResumo(dono)).rejects.toMatchObject({ tipo: "sem_sql" });
  });
  it("pela sessão do app (sem senha) não pede chave", async () => {
    valida = "";
    await lerResumo({ _admin_email: "dono@fc.test", _admin_password: "" });
    expect(nomes()).toEqual(["admin_receita_resumo"]);
  });
});
