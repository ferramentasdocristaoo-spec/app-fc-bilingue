import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a) } }));

import { __uso, acompanharSessao, descreverAparelho, registrarUmaVez, registrarUso } from "@/lib/uso";

const EMAIL = "ana.exemplo@exemplo.com"; // fictício

beforeEach(() => {
  vi.useFakeTimers();
  rpc.mockReset();
  rpc.mockResolvedValue({ error: null });
  __uso.reiniciar();
  localStorage.clear();
  localStorage.setItem("fc-sermon-auth-email", EMAIL);
});
afterEach(() => { vi.useRealTimers(); });

describe("registro mínimo de uso", () => {
  it("junta as ações em um envio e manda só o que foi feito (sem conteúdo)", async () => {
    registrarUso("esboco_montado", { iaGerada: true });
    registrarUso("pdf_gerado");
    expect(rpc).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(2_100);
    expect(rpc).toHaveBeenCalledTimes(1);
    const [nome, args] = rpc.mock.calls[0];
    expect(nome).toBe("registrar_uso");
    expect(args._email).toBe(EMAIL);
    expect(args._eventos).toEqual([{ acao: "esboco_montado", ia_gerada: true }, { acao: "pdf_gerado" }]);
  });

  it("capítulo: só o formato livro:capítulo passa; qualquer outro texto some", async () => {
    registrarUso("capitulo_concluido", { detalhe: "genesis:5" });
    registrarUso("capitulo_concluido", { detalhe: "Senhor, cura minha família" });
    registrarUso("mural_pedido", { detalhe: "genesis:5" });
    await vi.advanceTimersByTimeAsync(2_100);
    expect(rpc.mock.calls[0][1]._eventos).toEqual([{ acao: "capitulo_concluido", detalhe: "genesis:5" }, { acao: "capitulo_concluido" }, { acao: "mural_pedido" }]);
  });

  it("sem e-mail (não logado) não envia nada", async () => {
    localStorage.removeItem("fc-sermon-auth-email");
    registrarUso("pdf_gerado");
    await vi.advanceTimersByTimeAsync(3_000);
    expect(rpc).not.toHaveBeenCalled();
  });

  it("sem internet ou erro: não lança e o app segue", async () => {
    rpc.mockRejectedValue(new Error("offline"));
    expect(() => registrarUso("pdf_gerado")).not.toThrow();
    await vi.advanceTimersByTimeAsync(2_100);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("banco sem a função (SQL não publicado): para de tentar", async () => {
    rpc.mockResolvedValue({ error: { code: "PGRST202", message: "Could not find the function" } });
    registrarUso("pdf_gerado");
    await vi.advanceTimersByTimeAsync(2_100);
    registrarUso("pdf_gerado");
    await vi.advanceTimersByTimeAsync(2_100);
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it("fila tem teto (20) — nunca cresce sem limite", async () => {
    rpc.mockImplementation(() => new Promise(() => { /* nunca responde */ }));
    for (let i = 0; i < 50; i++) registrarUso("mural_orou");
    expect(__uso.fila().length).toBeLessThanOrEqual(20);
  });

  it("registrarUmaVez: anotação salva a cada tecla conta 1 por janela", async () => {
    for (let i = 0; i < 10; i++) registrarUmaVez("nota:genesis:1", "anotacao_salva", 30 * 60_000);
    registrarUmaVez("nota:genesis:2", "anotacao_salva", 30 * 60_000);
    await vi.advanceTimersByTimeAsync(2_100);
    expect(rpc.mock.calls[0][1]._eventos).toHaveLength(2);
  });
});

describe("sessão e aparelho", () => {
  it("aba esquecida/hibernou: não soma horas; outra conta no aparelho começa sessão nova", async () => {
    const vis = { v: "visible" as DocumentVisibilityState };
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => vis.v });
    const parar = acompanharSessao();
    await vi.advanceTimersByTimeAsync(10);
    const id = rpc.mock.calls[0][1]._eventos[0].sessao;
    // Relógio salta 3 h sem pulso (sono): o próximo pulso fecha e abre outra, sem somar 3 h.
    vi.setSystemTime(Date.now() + 3 * 3_600_000);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    const ult = rpc.mock.calls.at(-1)![1]._eventos.at(-1);
    expect(ult.sessao).not.toBe(id);
    expect(ult.duracao_seg).toBe(0);
    parar();
    localStorage.setItem("fc-sermon-auth-email", "outra.pessoa@exemplo.com");
    const parar2 = acompanharSessao();
    await vi.advanceTimersByTimeAsync(10);
    expect(rpc.mock.calls.at(-1)![1]._eventos.at(-1).sessao).not.toBe(ult.sessao);
    parar2();
  });

  it("tipo de aparelho e sistema (só a categoria)", () => {
    expect(descreverAparelho("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile", true, 390)).toEqual({ aparelho: "celular", sistema: "iphone" });
    expect(descreverAparelho("Mozilla/5.0 (Linux; Android 14; SM-S911B) Mobile Safari", true, 412)).toEqual({ aparelho: "celular", sistema: "android" });
    expect(descreverAparelho("Mozilla/5.0 (Linux; Android 13; SM-X200) Safari", true, 800)).toEqual({ aparelho: "tablet", sistema: "android" });
    expect(descreverAparelho("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", true, 1024)).toEqual({ aparelho: "tablet", sistema: "iphone" });
    expect(descreverAparelho("Mozilla/5.0 (Windows NT 10.0; Win64; x64)", false, 1440)).toEqual({ aparelho: "computador", sistema: "windows" });
  });

  it("abre sessão na hora e manda a duração ao sair do app; volta em 30 min = mesma sessão", async () => {
    const vis = { v: "visible" as DocumentVisibilityState };
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => vis.v });
    const parar = acompanharSessao();
    await vi.advanceTimersByTimeAsync(10);
    const inicio = rpc.mock.calls[0][1]._eventos[0];
    expect(inicio).toMatchObject({ acao: "sessao", duracao_seg: 0 });
    expect(inicio.sessao).toMatch(/^[A-Za-z0-9_-]{8,40}$/);

    await vi.advanceTimersByTimeAsync(4 * 60_000);
    vis.v = "hidden"; document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(10);
    const fim = rpc.mock.calls.at(-1)![1]._eventos.at(-1);
    expect(fim.sessao).toBe(inicio.sessao);
    expect(fim.duracao_seg).toBeGreaterThanOrEqual(239);

    await vi.advanceTimersByTimeAsync(10 * 60_000);
    vis.v = "visible"; document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(10);
    const chamadas = rpc.mock.calls.length;
    vis.v = "hidden"; document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(10);
    expect(rpc.mock.calls.length).toBeGreaterThan(chamadas);
    expect(rpc.mock.calls.at(-1)![1]._eventos.at(-1).sessao).toBe(inicio.sessao);

    await vi.advanceTimersByTimeAsync(31 * 60_000);
    vis.v = "visible"; document.dispatchEvent(new Event("visibilitychange"));
    await vi.advanceTimersByTimeAsync(10);
    expect(rpc.mock.calls.at(-1)![1]._eventos.at(-1).sessao).not.toBe(inicio.sessao);
    parar();
  });
});
