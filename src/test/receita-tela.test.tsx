import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
// @ts-expect-error módulo .mjs de exemplo (sem tipos), compartilhado com os prints do Chrome
import * as EX from "../../scripts/receita-exemplo.mjs";

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), auth: { getSession: async () => ({ data: { session: { user: { id: "dono-1" } } } }) } } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import ReceitaSection from "@/components/admin/receita/ReceitaSection";
import type { SubReceita } from "@/components/admin/receita/ReceitaComum";

const creds = { _admin_email: "dono@exemplo.com", _admin_password: "" };
let vazio = false;
let semSql = false;
let semConsumo = false;
let antes = false;

function responder() {
  rpc.mockImplementation(async (nome: string, args: Record<string, unknown>) => {
    if (semSql) return { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
    switch (nome) {
      case "admin_receita_resumo": return { data: EX.resumo(vazio), error: null };
      case "admin_receita_assinantes": return { data: EX.assinantes(vazio), error: null };
      case "admin_receita_faturas": return { data: EX.faturas(args, vazio), error: null };
      case "admin_receita_uso": return { data: EX.uso(vazio), error: null };
      case "admin_receita_cliente": return { data: EX.ficha(args._email), error: null };
      case "admin_receita_consumo": return semConsumo ? { data: null, error: { code: "PGRST202", message: "Could not find the function" } } : { data: EX.consumo(args._email, antes), error: null };
      default: return { data: null, error: { message: "?" } };
    }
  });
}

const abrir = (sub: SubReceita, extra: Partial<{ sessao: boolean; abrirCliente: (e: string) => void; onIr: (s: SubReceita) => void; clienteEmail: string }> = {}) =>
  render(<ReceitaSection creds={creds} sessao={extra.sessao ?? true} sub={sub} onIr={extra.onIr ?? vi.fn()} onUnauthorized={vi.fn()} clienteEmail={extra.clienteEmail ?? ""} abrirCliente={extra.abrirCliente ?? vi.fn()} />);

describe("setor Receita do Admin", () => {
  beforeEach(() => { rpc.mockReset(); vazio = false; semSql = false; semConsumo = false; antes = false; responder(); window.scrollTo = vi.fn(); });

  it("Resumo: responde 'está tudo em dia?' antes do detalhe e mostra cada moeda separada", async () => {
    const onIr = vi.fn();
    abrir("receita", { onIr });
    expect(await screen.findByText("Quase: 3 pessoas estão com pagamento atrasado.")).toBeInTheDocument();
    expect(screen.getByText("R$ 4.870,30")).toBeInTheDocument();
    expect(screen.getAllByText("US$ 239,70").length).toBeGreaterThan(0);
    expect(screen.getAllByText("€ 128,70").length).toBeGreaterThan(0);
    // Nada de soma entre moedas: nenhum valor "misturado".
    expect(screen.queryByText(/5\.238/)).not.toBeInTheDocument();
    expect(screen.getByText(/Planos de 3, 6 e 12 meses entram divididos/)).toBeInTheDocument();
    expect(screen.getAllByText(/brutos/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /Ver inadimplentes/ }));
    expect(onIr).toHaveBeenCalledWith("receita-inadimplentes");
  });

  it("login antigo por senha: a Receita pede a conta de admin e não chama o servidor", async () => {
    abrir("receita", { sessao: false });
    expect(screen.getByText("Entre pela conta de admin do app")).toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("Resumo sem dados: estado vazio honesto, sem zeros", async () => {
    vazio = true;
    abrir("receita");
    expect(await screen.findByText("Ainda não há dados de pagamento")).toBeInTheDocument();
    expect(screen.queryByText("R$ 0,00")).not.toBeInTheDocument();
  });

  it("SQL ainda não publicado: avisa sem quebrar", async () => {
    semSql = true;
    abrir("receita");
    expect(await screen.findByText("Setor Receita ainda não publicado")).toBeInTheDocument();
  });

  it("Faturas: filtro por status chama o servidor e a pessoa abre a ficha", async () => {
    const abrirCliente = vi.fn();
    abrir("receita-faturas", { abrirCliente });
    expect(await screen.findByText(/faturas/, { selector: "p" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Recusadas" }));
    await screen.findAllByText("Recusada");
    expect(rpc).toHaveBeenLastCalledWith("admin_receita_faturas", expect.objectContaining({ _status: "recusada" }));
    const linha = screen.getAllByRole("row")[1];
    fireEvent.click(within(linha).getAllByRole("button")[0]);
    expect(abrirCliente).toHaveBeenCalled();
  });

  it("Inadimplentes: atrasados primeiro, link da fatura e texto pronto; nada é enviado", async () => {
    abrir("receita-inadimplentes");
    expect(await screen.findByText("Com pagamento atrasado")).toBeInTheDocument();
    expect(screen.getByText("Elisa Amostra")).toBeInTheDocument(); // suspensa, 15 dias
    const cartoes = screen.getAllByRole("article");
    expect(within(cartoes[0]).getByText("15 dias")).toBeInTheDocument();
    expect(within(cartoes[0]).getByRole("button", { name: /Copiar link da fatura/ })).toBeInTheDocument();
    expect(within(cartoes[0]).getByRole("link", { name: /Abrir no WhatsApp/ }).getAttribute("href")).toMatch(/^https:\/\/wa\.me\/55119/);
    expect(screen.getByText("Venceram e não renovaram")).toBeInTheDocument();
    expect(screen.getAllByText(/Nada é enviado sozinho/).length).toBeGreaterThan(0);
  });

  it("Mensalidades e Uso: situação de cada um e quem sumiu", async () => {
    const { unmount } = abrir("receita-mensalidades");
    expect(await screen.findByText("Ana Exemplo")).toBeInTheDocument();
    expect(screen.getAllByText("Em dia").length).toBeGreaterThan(0);
    unmount();
    abrir("receita-uso");
    expect((await screen.findAllByText("Nunca entrou depois de comprar")).length).toBeGreaterThan(0);
    expect(await screen.findByText("Oficina de Sermões")).toBeInTheDocument();
  });

  it("Ficha do cliente: frase da saúde, números, Consumo primeiro, depois Faturas, Linha do tempo e Dados", async () => {
    abrir("receita-cliente", { clienteEmail: "daniel.teste@exemplo.com" });
    expect(await screen.findByRole("heading", { name: "Daniel Teste" })).toBeInTheDocument();
    expect(screen.getByText("Já pagou")).toBeInTheDocument();
    expect(screen.getByText("Próxima cobrança")).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "Consumo" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByText("O que mais usa")).toBeInTheDocument();
    expect(screen.getByText("Dias em que entrou")).toBeInTheDocument();
    expect(screen.getByText("estimativa")).toBeInTheDocument();
    expect(screen.getByText(/^contando desde \d{2}\/\d{2}$/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Faturas" }));
    expect(screen.getAllByText(/Mensalidade atrasada/).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("tab", { name: "Linha do tempo" }));
    expect(screen.getByText("E-mail de pagamento atrasado")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Dados" }));
    expect(screen.getByText("daniel.teste@exemplo.com")).toBeInTheDocument();
  });

  it("Ficha antes da publicação: nunca mostra zero enganoso; sem o SQL da etapa 2, o resto da ficha funciona", async () => {
    antes = true;
    const r = abrir("receita-cliente", { clienteEmail: "daniel.teste@exemplo.com" });
    expect(await screen.findByText(/começa quando o app novo for publicado/)).toBeInTheDocument();
    r.unmount();
    semConsumo = true;
    abrir("receita-cliente", { clienteEmail: "daniel.teste@exemplo.com" });
    expect(await screen.findByText("Consumo ainda não publicado")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Faturas" }));
    expect(screen.getAllByText(/Mensalidade atrasada/).length).toBeGreaterThan(0);
  });
});
