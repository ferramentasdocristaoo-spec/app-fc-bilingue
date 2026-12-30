import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Service worker de mentira: registro, versão esperando e troca de controle. */
function montar({ primeira = false } = {}) {
  const sw = Object.assign(new EventTarget(), { controller: primeira ? null : {}, register: vi.fn() });
  const reg = Object.assign(new EventTarget(), { waiting: null as null | { postMessage: ReturnType<typeof vi.fn> }, installing: null as null | (EventTarget & { state: string }), update: vi.fn(async () => {}) });
  sw.register.mockResolvedValue(reg);
  Object.defineProperty(navigator, "serviceWorker", { value: sw, configurable: true });
  const reload = vi.fn();
  vi.stubGlobal("location", { pathname: "/", hash: "", reload });
  const chegar = () => {
    const novo = Object.assign(new EventTarget(), { state: "installing" });
    reg.installing = novo; reg.dispatchEvent(new Event("updatefound"));
    reg.waiting = { postMessage: vi.fn(() => { sw.dispatchEvent(new Event("controllerchange")); }) };
    novo.state = "installed"; novo.dispatchEvent(new Event("statechange"));
  };
  return { sw, reg, reload, chegar };
}
/** Canal entre abas de mentira: `outra` é o que a outra aba responde. */
class CanalFalso { static outra: string | null = null; onmessage: ((e: { data: string }) => void) | null = null; postMessage(m: string) { if (m === "posso-trocar?" && CanalFalso.outra) this.onmessage?.({ data: CanalFalso.outra }); } }
const visivel = (v: "visible" | "hidden") => { Object.defineProperty(document, "visibilityState", { value: v, configurable: true }); document.dispatchEvent(new Event("visibilitychange")); };
/** O tempo de perguntar às outras abas. */
const passar = () => vi.advanceTimersByTimeAsync(500);
const tocar = () => window.dispatchEvent(new Event("pointerdown"));
// Cada teste liga um módulo novo: os ouvintes do anterior são soltos no fim.
const soltar: (() => void)[] = [];
for (const alvo of [document, window] as EventTarget[]) {
  const original = alvo.addEventListener.bind(alvo);
  alvo.addEventListener = ((t: string, f: EventListener, o?: AddEventListenerOptions) => { original(t, f, o); soltar.push(() => alvo.removeEventListener(t, f, o)); }) as typeof alvo.addEventListener;
}
const ligar = async () => { vi.resetModules(); const m = await import("@/lib/atualizacao"); m.iniciarAtualizacao(); await vi.advanceTimersByTimeAsync(0); return m; };

describe("atualização do app", () => {
  beforeEach(() => { vi.useFakeTimers(); vi.stubGlobal("BroadcastChannel", CanalFalso); CanalFalso.outra = null; sessionStorage.clear(); document.body.innerHTML = ""; Object.defineProperty(document, "visibilityState", { value: "visible", configurable: true }); });
  afterEach(() => { soltar.splice(0).forEach((f) => f()); vi.useRealTimers(); vi.unstubAllGlobals(); });

  it("registra o mesmo /sw.js (push e login continuam) e procura ao voltar para a tela", async () => {
    const { sw, reg } = montar();
    await ligar();
    expect(sw.register).toHaveBeenCalledWith("/sw.js", { scope: "/", updateViaCache: "none" });
    vi.advanceTimersByTime(60_000);
    visivel("hidden"); visivel("visible");
    expect(reg.update).toHaveBeenCalledTimes(1);
  });
  it("tela segura e sem toque: troca sozinho, uma vez só", async () => {
    const { reload, chegar } = montar();
    await ligar(); chegar(); await passar();
    expect(reload).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(10_000);
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it("campo com texto: não recarrega, avisa; o toque no aviso atualiza", async () => {
    const { reload, chegar } = montar();
    document.body.innerHTML = "<textarea></textarea>"; document.querySelector("textarea")!.value = "Meu sermão";
    const m = await ligar(); chegar(); await passar();
    expect(reload).not.toHaveBeenCalled();
    expect(m.lerEstadoVersao().nova).toBe(true);
    visivel("hidden"); visivel("visible"); await passar();
    expect(reload).not.toHaveBeenCalled();
    m.atualizarAgora();
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it("leitura, IA em curso, janela aberta e aba do Admin que envia: só avisa", async () => {
    for (const prepara of [
      (l: { pathname: string; hash: string }) => { l.pathname = "/biblia"; },
      (l: { pathname: string; hash: string }) => { l.pathname = "/oficina"; },
      (l: { pathname: string; hash: string }) => { l.pathname = "/fc-control-panel"; l.hash = "#jornada"; },
      () => { document.body.innerHTML = '<div role="dialog"></div>'; },
      (_: unknown, m: { iniciarTrabalho: () => () => void }) => { m.iniciarTrabalho(); },
    ]) {
      sessionStorage.clear(); document.body.innerHTML = ""; soltar.splice(0).forEach((f) => f());
      const { reload, chegar } = montar();
      const m = await ligar();
      prepara(window.location, m); chegar(); await passar();
      expect(reload).not.toHaveBeenCalled();
      expect(m.lerEstadoVersao().nova).toBe(true);
    }
  });
  it("Financeiro aberto e parado: atualiza sozinho; quem já tocou na tela recebe o aviso e troca ao sair", async () => {
    const { reload, chegar } = montar();
    Object.assign(window.location, { pathname: "/fc-control-panel", hash: "#receita" });
    const m = await ligar(); tocar(); chegar(); await passar();
    expect(reload).not.toHaveBeenCalled();
    expect(m.lerEstadoVersao().nova).toBe(true);
    visivel("hidden"); await passar();
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it("outra aba em uso: não troca por baixo dela, só avisa", async () => {
    const { reload, chegar } = montar(); CanalFalso.outra = "espera";
    const m = await ligar(); chegar(); await passar();
    expect(reload).not.toHaveBeenCalled();
    expect(m.lerEstadoVersao().nova).toBe(true);
  });
  it("primeira instalação não recarrega nem avisa", async () => {
    const { sw, reload } = montar({ primeira: true });
    const m = await ligar();
    sw.dispatchEvent(new Event("controllerchange"));
    expect(reload).not.toHaveBeenCalled();
    expect(m.lerEstadoVersao().nova).toBe(false);
  });
  it("se a troca falhar, não entra em ciclo de recargas (uma automática a cada 10 min)", async () => {
    const a = montar(); await ligar(); a.chegar(); await passar();
    expect(a.reload).toHaveBeenCalledTimes(1);
    const b = montar(); const m = await ligar(); b.chegar(); await passar(); // depois da recarga a versão continua esperando
    expect(b.reload).not.toHaveBeenCalled();
    expect(m.lerEstadoVersao().nova).toBe(true);
  });
  it("responde 'espera' ao service worker novo", async () => {
    const { sw } = montar(); await ligar();
    const porta = { postMessage: vi.fn() };
    sw.dispatchEvent(Object.assign(new Event("message"), { data: { tipo: "versao-nova?" }, ports: [porta] }));
    expect(porta.postMessage).toHaveBeenCalledWith("espera");
  });
});
