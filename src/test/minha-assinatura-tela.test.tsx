import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import i18n from "i18next";
import { APP_LANGUAGES } from "@/i18n/app-languages";
import { RENEW_URL } from "@/lib/planos";
import { esquecerAssinatura } from "@/lib/minha-assinatura";
import MinhaAssinaturaPage from "@/pages/MinhaAssinaturaPage";
import { planosParaMudar } from "../../supabase/functions/_shared/email/renovar";

const rpc = vi.fn(), invoke = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ email: "ana+fc@exemplo.com" }) }));

let acesso: Record<string, unknown>, detalhe: Record<string, unknown> | null, rede: boolean;
const FIM = "2027-01-20T12:00:00Z";
const comChave = () => localStorage.setItem("fc-assinatura-chave", JSON.stringify({ email: "ana+fc@exemplo.com", chave: "a".repeat(64) }));
const links = () => screen.getAllByRole("link").map((a) => a.getAttribute("href")!).filter((h) => h.includes("/checkout/"));

beforeEach(async () => {
  localStorage.clear(); await i18n.changeLanguage("pt-BR"); rede = true;
  acesso = { status: "ok", plan: "br_mensal", expires_at: FIM, idiomas_liberados: false, idiomas_extras: [] };
  detalhe = { email: "ana+fc@exemplo.com", plano: "br_mensal", sku: "KS10594", expires_at: FIM, moeda: "BRL", valor: 19.9, meses: 1, renova: "sim" };
  rpc.mockReset().mockImplementation(async (n: string) => (!rede ? { data: null, error: { message: "Failed to fetch" } } : { data: n === "app_access_info" ? acesso : detalhe, error: null }));
  invoke.mockReset().mockResolvedValue({ data: { ok: true, chave: "a".repeat(64) }, error: null });
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Minha assinatura", () => {
  it("Brasil, sem confirmar: plano, validade e os 3 planos com preço, por mês, e-mail e plano no link", async () => {
    render(<MinhaAssinaturaPage />);
    expect(await screen.findByText("Mensal")).toBeInTheDocument();
    expect(screen.getByText("Vale até 20 de janeiro de 2027.")).toBeInTheDocument();
    expect(screen.getByText(/dias que faltam do plano atual não se perdem/)).toBeInTheDocument();
    expect(screen.getByText(/R\$\s159,90/)).toBeInTheDocument();
    for (const v of ["16,63", "14,98", "13,33"]) expect(screen.getByText(new RegExp(`Sai por R\\$\\s${v} por mês`))).toBeInTheDocument();
    expect(links()[2]).toBe("https://app.kawaipay.com/checkout/10609?price=531a4dfd-e800-4e88-a764-eec0974c0def&email=ana%2Bfc%40exemplo.com");
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(["app_access_info"]); // sem chave, nem pergunta o detalhe
    expect(screen.queryByText("Renova sozinho no cartão.")).toBeNull();
  });
  it("confirma com o código e passa a mostrar se renova sozinho", async () => {
    render(<MinhaAssinaturaPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Receber o código" }));
    const campo = await screen.findByLabelText("Código de 6 números");
    fireEvent.change(campo, { target: { value: "12 34-56" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect(await screen.findByText("Renova sozinho no cartão.")).toBeInTheDocument();
    expect(invoke.mock.calls[1]).toEqual(["minha-assinatura", { body: { acao: "confirmar", email: "ana+fc@exemplo.com", codigo: "123456" } }]);
    esquecerAssinatura();
    expect(localStorage.getItem("fc-assinatura-chave")).toBeNull();
  });
  it("código errado avisa; falha no envio avisa", async () => {
    invoke.mockResolvedValueOnce({ data: null, error: { message: "x" } });
    render(<MinhaAssinaturaPage />);
    fireEvent.click(await screen.findByRole("button", { name: "Receber o código" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Não conseguimos agora/);
    fireEvent.click(screen.getByRole("button", { name: "Receber o código" }));
    fireEvent.change(await screen.findByLabelText("Código de 6 números"), { target: { value: "111111" } });
    invoke.mockResolvedValueOnce({ data: { ok: false, erro: "errado" }, error: null });
    fireEvent.click(screen.getByRole("button", { name: "Confirmar" }));
    expect(await screen.findByText(/Código errado/)).toBeInTheDocument();
  });
  it("fora do Brasil: sem confirmar não chuta preço; confirmado usa a moeda da compra, não o idioma", async () => {
    acesso.plan = "intl_mensal"; detalhe = { ...detalhe, plano: "intl_mensal", sku: "KS10838", moeda: "EUR" };
    await i18n.changeLanguage("en");
    const a = render(<MinhaAssinaturaPage />);
    await screen.findByText("Monthly");
    expect(links()).toEqual([]);
    expect(screen.getByText(/prices in the currency you already pay/)).toBeInTheDocument();
    a.unmount(); comChave();
    render(<MinhaAssinaturaPage />);
    expect(await screen.findByText("€108.00")).toBeInTheDocument();
    expect(links()[2]).toMatch(/^https:\/\/app\.kawaipay\.com\/checkout\/10853\?price=58a5c42f-/);
  });
  it("sem data de fim não oferece compra; plano de 12 meses não tem maior; produto desconhecido vai ao WhatsApp", async () => {
    acesso = { status: "ok", plan: "br_mensal", expires_at: null };
    let r = render(<MinhaAssinaturaPage />);
    await screen.findByText("Seu acesso não tem data para acabar."); expect(links()).toEqual([]); r.unmount();
    acesso = { status: "ok", plan: "br_12m", expires_at: FIM };
    r = render(<MinhaAssinaturaPage />);
    await screen.findByText("Você já está no plano mais longo."); expect(links()).toEqual([]); r.unmount();
    acesso = { status: "ok", plan: "intl_mensal", expires_at: FIM }; detalhe!.sku = "XX"; comChave();
    render(<MinhaAssinaturaPage />);
    await screen.findByText(/Para mudar de plano, fale com a gente/); expect(links()).toEqual([]);
  });
  it("volta do checkout: confere sozinha até o pagamento entrar", async () => {
    render(<MinhaAssinaturaPage />);
    const link = (await screen.findByText("Mudar para 12 meses")).closest("a")!;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    link.addEventListener("click", (e) => e.preventDefault()); fireEvent.click(link);
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(screen.getByText(/Conferindo o pagamento/)).toBeInTheDocument();
    // Renovou o mesmo plano enquanto isso: não é a troca.
    acesso = { ...acesso, expires_at: "2027-02-20T12:00:00Z" };
    await act(async () => { await vi.advanceTimersByTimeAsync(5_100); });
    expect(screen.getByText(/Conferindo o pagamento/)).toBeInTheDocument();
    acesso = { ...acesso, plan: "br_12m", expires_at: "2028-01-20T12:00:00Z" };
    await act(async () => { await vi.advanceTimersByTimeAsync(5_100); });
    expect(screen.getByText("Pagamento confirmado. Seu plano já mudou.")).toBeInTheDocument();
    expect(screen.getByText("12 meses")).toBeInTheDocument();
    expect(screen.queryByText(/Conferindo o pagamento/)).toBeNull();
    const n = rpc.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(rpc.mock.calls.length).toBe(n);
  });
  it("sem internet avisa e tenta de novo", async () => {
    rede = false; render(<MinhaAssinaturaPage />);
    const b = await screen.findByRole("button", { name: "Tentar de novo" });
    rede = true; fireEvent.click(b);
    await waitFor(() => expect(screen.getByText("Mensal")).toBeInTheDocument());
  });
});

describe("catálogo e textos", () => {
  it("cada produto muda dentro da própria moeda, com o plano travado no link", () => {
    const casos: [string, string, number, string][] = [["KS10594", "br_mensal", 10609, "BRL"], ["KS10595", "br_3m", 10609, "BRL"], ["KS10834", "intl_mensal", 10849, "USD"], ["KS10835", "intl_mensal", 10850, "GBP"], ["KS10837", "intl_mensal", 10852, "USD"],
      ["KS10838", "intl_mensal", 10853, "EUR"], ["KS10839", "intl_mensal", 10854, "EUR"], ["KS10840", "intl_mensal", 10855, "EUR"], ["KS10841", "intl_mensal", 10856, "EUR"], ["KS10842", "intl_6m", 10857, "EUR"]];
    for (const [sku, plano, id, moeda] of casos) {
      const l = planosParaMudar(sku, plano)!;
      expect(l.map((o) => o.meses), sku).toEqual(plano.endsWith("3m") ? [6, 12] : plano.endsWith("6m") ? [12] : [3, 6, 12]);
      for (const o of l) { expect(o.moeda).toBe(moeda); expect(o.url).toMatch(new RegExp(`/checkout/${id}\\?price=[0-9a-f-]{36}$`)); }
    }
    expect(planosParaMudar(null, "intl_mensal")).toBeNull();
    expect(RENEW_URL).toBe("https://br.ferramentadocristao.com/#planos");
  });
  it("os 7 idiomas têm todas as frases, sem repetir o português", () => {
    const br = i18n.getResourceBundle("pt-BR", "translation").assinatura as Record<string, string>;
    for (const { code } of APP_LANGUAGES) {
      const t = i18n.getResourceBundle(code, "translation").assinatura as Record<string, string>;
      expect(Object.keys(t), code).toEqual(Object.keys(br));
      for (const [k, v] of Object.entries(t)) expect((v.match(/\{\{\w+\}\}/g) ?? []).join(), `${code}.${k}`).toBe((br[k].match(/\{\{\w+\}\}/g) ?? []).join());
      if (!code.startsWith("pt")) expect(t.soma, code).not.toBe(br.soma);
    }
  });
});
