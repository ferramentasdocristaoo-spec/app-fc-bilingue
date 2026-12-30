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
let semFin = false;
let semDup = false;
const COT = { date: "2026-12-29", rates: { BRL: 6, USD: 1.2, GBP: 0.8 } }; // US$ 1 = R$ 5 · € 1 = R$ 6
const cotacao = vi.fn();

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
      case "admin_financeiro": return semFin ? { data: null, error: { code: "PGRST202", message: "Could not find the function" } } : { data: EX.financeiro(vazio), error: null };
      case "admin_assinaturas_duplicadas": return semDup ? { data: null, error: { code: "PGRST202", message: "Could not find the function" } } : { data: vazio ? [] : EX.duplicadas(), error: null };
      case "admin_gasto_salvar": return { data: EX.gastoSalvar(args), error: null };
      case "admin_gasto_apagar": return { data: EX.gastoApagar(args), error: null };
      default: return { data: null, error: { message: "?" } };
    }
  });
}

const abrir = (sub: SubReceita, extra: Partial<{ sessao: boolean; abrirCliente: (e: string) => void; onIr: (s: SubReceita) => void; clienteEmail: string }> = {}) =>
  render(<ReceitaSection creds={creds} sessao={extra.sessao ?? true} sub={sub} onIr={extra.onIr ?? vi.fn()} onUnauthorized={vi.fn()} clienteEmail={extra.clienteEmail ?? ""} abrirCliente={extra.abrirCliente ?? vi.fn()} />);

describe("setor Receita do Admin", () => {
  beforeEach(() => { rpc.mockReset(); vazio = false; semSql = false; semConsumo = false; antes = false; semFin = false; semDup = false; EX.zerarGastos(); localStorage.clear(); cotacao.mockReset().mockResolvedValue({ ok: true, json: async () => COT }); vi.stubGlobal("fetch", cotacao); responder(); window.scrollTo = vi.fn(); });

  const cartao = (nome: RegExp) => screen.getByRole("region", { name: nome });

  it("Quem precisa de atenção: duas assinaturas, com o que cancelar; sem o SQL novo avisa e o resto segue", async () => {
    const a = abrir("receita");
    const at = within(await screen.findByRole("region", { name: "Quem precisa de atenção" }));
    expect(at.getByRole("heading", { name: "Duas assinaturas 1" })).toBeInTheDocument();
    expect(at.getByText("cancele a antiga no KawaiPay")).toBeInTheDocument();
    expect(at.getByText(/antiga: mensal de .* pedido KP00000001/)).toBeInTheDocument();
    a.unmount(); semDup = true; abrir("receita");
    expect(await screen.findByText(/Ainda não dá para ver quem está com duas assinaturas/)).toBeInTheDocument();
    expect(screen.queryByText("cancele a antiga no KawaiPay")).toBeNull();
  });

  it("Este mês: entrou, gastou e sobrou, com total aproximado em reais e cada moeda à vista", async () => {
    abrir("receita");
    await screen.findByRole("heading", { name: "Financeiro" });
    const mes = within(await screen.findByRole("region", { name: /^Este mês/ }));
    // Entrou: 4870,30 − 49,90 + 239,70×5 + 128,70×6 = 6.791,10
    expect(mes.getByText("≈ R$ 6.791,10")).toBeInTheDocument();
    expect(mes.getByText("R$ 4.820,40 · € 128,70 · US$ 239,70")).toBeInTheDocument();
    expect(mes.getByText(/já sem R\$ 49,90 de reembolso/)).toBeInTheDocument();
    // Gastou: 1450 + 212,40 + 59,90 + (25 + IA 5,26)×5 = 1.873,60
    expect(mes.getByText("≈ R$ 1.873,60")).toBeInTheDocument();
    expect(mes.getByText(/US\$ 5,26 de IA \(estimativa\)/)).toBeInTheDocument();
    expect(mes.getByText("≈ R$ 4.917,50")).toBeInTheDocument();
    expect(mes.getByText(/Cotação de 29\/12\/2026: € 1,00 = R\$ 6,00 · US\$ 1,00 = R\$ 5,00/)).toBeInTheDocument();
  });

  it("Mês que vem: separa quem renova sozinho de quem depende, abre a lista e deixa o risco fora da conta", async () => {
    const abrirCliente = vi.fn();
    abrir("receita", { abrirCliente });
    await screen.findByRole("region", { name: /^Mês que vem/ });
    const prox = within(cartao(/^Mês que vem/));
    expect(prox.getByText(/Venda nova não entra nesta conta/)).toBeInTheDocument();
    expect(prox.getByText("Renova sozinho")).toBeInTheDocument();
    expect(prox.getByText("Depende de o cliente renovar")).toBeInTheDocument();
    expect(prox.getByText(/3 pessoas atrasadas ou suspensas\. Fora da conta acima/)).toBeInTheDocument();
    fireEvent.click(prox.getByRole("button", { name: "Abrir a ficha de Ana Exemplo" }));
    expect(abrirCliente).toHaveBeenCalledWith("ana.exemplo@exemplo.com");
    // Quem cancelou não aparece na previsão.
    expect(prox.queryByText("Marta Protótipo")).not.toBeInTheDocument();
  });

  it("Sem cotação: nunca soma moedas, mostra cada uma e um gráfico por moeda", async () => {
    cotacao.mockRejectedValue(new Error("sem internet"));
    abrir("receita");
    const mes = within(await screen.findByRole("region", { name: /^Este mês/ }));
    expect(mes.getByText("R$ 4.820,40")).toBeInTheDocument();
    expect(mes.getAllByText("US$ 239,70").length).toBeGreaterThan(0);
    expect(mes.getByText(/Não deu para buscar a cotação/)).toBeInTheDocument();
    expect(screen.queryByText(/≈/)).not.toBeInTheDocument();
    expect(screen.getByText("Em EUR")).toBeInTheDocument();
  });

  it("Gráfico: 6 meses para trás, o atual e 3 para a frente; mês antes do histórico não vira zero", async () => {
    abrir("receita");
    const g = within(await screen.findByRole("region", { name: /^Próximos meses/ }));
    const cols = g.getAllByRole("button", { name: / de \d{4}: / });
    expect(cols).toHaveLength(10);
    expect(cols[9].getAttribute("aria-label")).toMatch(/previsto ≈\sR\$/);
    fireEvent.click(cols[7]);
    expect(cols[7]).toHaveAttribute("aria-pressed", "true");
  });

  it("Mais números: tudo o que o Resumo antigo mostrava continua lá", async () => {
    const onIr = vi.fn();
    abrir("receita", { onIr });
    const mais = (await screen.findByText("Mais números")).closest("details")!;
    mais.open = true; fireEvent(mais, new Event("toggle"));
    expect(await screen.findByText("Quase: 3 pessoas estão com pagamento atrasado.")).toBeInTheDocument();
    for (const t of ["Recebido neste mês", "Receita mensal recorrente", "Assinantes pagando", "Previsto para receber", "Recebido por dia (últimos 30 dias)", "Por plano (30 dias)", "Por produto e idioma (30 dias)", "Fora da receita (aparecem separados)"]) expect(screen.getByText(t)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Ver inadimplentes/ }));
    expect(onIr).toHaveBeenCalledWith("receita-inadimplentes");
  });

  it("Migração do Financeiro ainda fora do banco: avisa e o resto continua funcionando", async () => {
    semFin = true;
    const { unmount } = abrir("receita");
    expect(await screen.findByText(/Falta uma etapa no banco/)).toBeInTheDocument();
    expect(within(cartao(/^Este mês/)).getAllByText("≈ R$ 6.791,10").length).toBeGreaterThan(0);
    expect(within(cartao(/^Mês que vem/)).getByText("Renova sozinho")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Lançar gasto/ })).not.toBeInTheDocument();
    unmount();
    abrir("receita-gastos");
    expect(await screen.findByText(/Os gastos ainda não estão ligados/)).toBeInTheDocument();
  });

  it("Gastos: lança, recusa valor inválido, muda só daqui para a frente e apaga com confirmação", async () => {
    abrir("receita-gastos");
    fireEvent.click(await screen.findByRole("button", { name: "Lançar gasto" }));
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(screen.getByRole("alert")).toHaveTextContent("maior que zero");
    fireEvent.change(screen.getByLabelText("Valor"), { target: { value: "1.234,56" } });
    fireEvent.change(screen.getByLabelText("Observação (opcional)"), { target: { value: "Tráfego" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByText("R$ 1.234,56")).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith("admin_gasto_salvar", expect.objectContaining({ _gasto: expect.objectContaining({ valor: 1234.56, categoria: "anuncio", moeda: "BRL", todo_mes: false }), _a_partir_de: null }));
    // Gasto de todo mês que começou antes: o padrão é valer deste mês em diante.
    fireEvent.click(screen.getByRole("button", { name: /Editar Ferramenta de R\$ 59,90/ }));
    expect(screen.getByLabelText(/os meses antes ficam iguais/)).toBeChecked();
    fireEvent.change(screen.getByLabelText("Valor"), { target: { value: "79,90" } });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(await screen.findByText("R$ 79,90")).toBeInTheDocument();
    expect(rpc).toHaveBeenCalledWith("admin_gasto_salvar", expect.objectContaining({ _a_partir_de: expect.stringMatching(/^\d{4}-\d{2}-01$/), _novo_id: expect.any(String) }));
    fireEvent.click(screen.getByRole("button", { name: /Editar Taxa/ }));
    fireEvent.click(screen.getByRole("button", { name: "Apagar" }));
    expect(rpc).not.toHaveBeenCalledWith("admin_gasto_apagar", expect.anything());
    fireEvent.click(screen.getByRole("button", { name: "Sim, apagar" }));
    await screen.findByText("R$ 79,90");
    expect(screen.queryByText("R$ 212,40")).not.toBeInTheDocument();
  });

  it("Menu com 5 opções; endereços antigos abrem dentro de Clientes", async () => {
    const { unmount } = abrir("receita-clientes");
    const menu = within(screen.getByRole("navigation", { name: "Financeiro" }));
    expect(menu.getAllByRole("button").map((b) => b.textContent)).toEqual(["Resumo", "Faturas", "Clientes", "Gastos", "Uso"]);
    expect(await screen.findByText("Ana Exemplo")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abrir a ficha pelo e-mail" })).toBeInTheDocument();
    unmount();
    abrir("receita-inadimplentes");
    expect(screen.getByRole("button", { name: "Clientes" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "Inadimplentes" })).toHaveAttribute("aria-pressed", "true");
    await screen.findByText("Com pagamento atrasado");
  });

  it("login antigo por senha: a Receita pede a conta de admin e não chama o servidor", async () => {
    abrir("receita", { sessao: false });
    expect(screen.getByText("Entre pela conta de admin do app")).toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalled();
  });

  it("Resumo sem dados: estado vazio honesto, sem zeros", async () => {
    vazio = true; EX.zerarGastos(true);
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
    fireEvent.change(screen.getByLabelText("Situação"), { target: { value: "recusada" } });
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
