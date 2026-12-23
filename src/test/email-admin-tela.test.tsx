import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, within } from "@testing-library/react";
import { ENVIOS_EXEMPLO, STATUS_EXEMPLO, DETALHE_EXEMPLO } from "./fixtures/email-admin";

const invoke = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), warning: vi.fn() } }));
if (typeof globalThis.ResizeObserver === "undefined") {
  globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} } as unknown as typeof ResizeObserver;
}

import EmailSection from "@/components/admin/EmailSection";

const creds = { _admin_email: "dono@exemplo.com", _admin_password: "x" };

function responder(extra: Record<string, (b: Record<string, unknown>) => unknown> = {}) {
  invoke.mockImplementation(async (_n: string, { body }: { body: Record<string, unknown> }) => {
    const a = String(body.acao);
    if (extra[a]) return { data: extra[a](body), error: null };
    if (a === "status") return { data: STATUS_EXEMPLO, error: null };
    if (a === "historico") return { data: { ok: true, envios: ENVIOS_EXEMPLO }, error: null };
    if (a === "detalhe") return { data: DETALHE_EXEMPLO, error: null };
    if (a === "ver") return { data: { ok: true, html: "<p>oi</p>", exato: true }, error: null };
    if (a === "modelos") return { data: { ok: true, modelos: [], automaticos: STATUS_EXEMPLO.automaticos }, error: null };
    if (a === "cliente") return { data: { ok: true, encontrado: true, plano: "br_anual", validade: null, bloqueado: false, spam: false, spamEm: null, devolvido: false, devolvidoEm: null }, error: null };
    return { data: { ok: true }, error: null };
  });
}

describe("aba E-mail do Admin", () => {
  beforeEach(() => { invoke.mockReset(); });

  it("mostra cota com aviso perto do limite, tiques e o spam destacado", async () => {
    responder();
    render(<EmailSection creds={creds} onUnauthorized={vi.fn()} />);
    expect(await screen.findByText("joana.almeida@exemplo.com")).toBeInTheDocument();
    expect(screen.getByText(/Perto do limite do plano do Resend/)).toBeInTheDocument();
    expect(screen.getAllByText("Aberto").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Marcado como spam").length).toBeGreaterThan(0);
    expect(screen.getByText(/abertura não é 100% confiável/)).toBeInTheDocument();
    const spam = screen.getByText("marie.dubois@exemplo.com").closest("li")!;
    expect(spam.className).toContain("adm-mail-item-spam");
  });

  it("abre o registro de prova com a linha do tempo", async () => {
    responder();
    render(<EmailSection creds={creds} onUnauthorized={vi.fn()} />);
    const item = (await screen.findByText("joana.almeida@exemplo.com")).closest("li")!;
    fireEvent.click(within(item).getByRole("button", { name: /Detalhes/ }));
    expect(await screen.findByText("Registro do e-mail nº 41")).toBeInTheDocument();
    expect(screen.getByText("Entregue na caixa do destinatário")).toBeInTheDocument();
    expect(screen.getByText("Conteúdo exato que foi enviado")).toBeInTheDocument();
  });

  it("Escrever só libera com motivo e pede confirmação extra para quem marcou spam", async () => {
    let chamadas = 0;
    responder({
      enviar: (b) => { chamadas++; return b.confirmarSpam ? { ok: true, id: 50, status: "enviado" } : { ok: false, error: "marcado_spam", spamEm: "2026-12-20T10:00:00Z" }; },
    });
    render(<EmailSection creds={creds} onUnauthorized={vi.fn()} />);
    await screen.findByText("joana.almeida@exemplo.com");
    fireEvent.click(screen.getByRole("tab", { name: /Escrever/ }));
    fireEvent.change(screen.getByLabelText("E-mail do cliente"), { target: { value: "marie.dubois@exemplo.com" } });
    fireEvent.change(screen.getByLabelText("Assunto"), { target: { value: "Seu acesso" } });
    fireEvent.change(screen.getByLabelText("Mensagem"), { target: { value: "{saudacao}\n\nTeste" } });
    const botao = screen.getByRole("button", { name: /Revisar e enviar/ });
    expect(botao).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Motivo do envio/), { target: { value: "acesso" } });
    expect(botao).not.toBeDisabled();
    fireEvent.click(botao);
    fireEvent.click(await screen.findByRole("button", { name: /^Enviar$/ }));
    expect(await screen.findByText("Esta pessoa marcou um e-mail nosso como spam")).toBeInTheDocument();
    const enviarMesmo = screen.getByRole("button", { name: /Enviar mesmo assim/ });
    expect(enviarMesmo).toBeDisabled();
    fireEvent.click(screen.getByLabelText(/A pessoa pediu este e-mail/));
    fireEvent.click(enviarMesmo);
    await waitFor(() => expect(chamadas).toBe(2));
    const ultimo = invoke.mock.calls.filter((c) => (c[1] as { body: { acao: string } }).body.acao === "enviar").at(-1)![1] as { body: Record<string, unknown> };
    expect(ultimo.body).toMatchObject({ motivo: "acesso", confirmarSpam: true, para: "marie.dubois@exemplo.com" });
  });
});
