import { describe, expect, it } from "vitest";
import { lancamentoDoAviso, lancamentosDaVenda, CLASSE_DO_EVENTO } from "../../supabase/functions/purchase-webhook/receita";
import { lerCompra } from "../../supabase/functions/purchase-webhook/parse";
import { moedaDoProduto } from "../../supabase/functions/_shared/email/renovar";

/** Aviso no formato real da KawaiPay (webhook-payload.ts), com dados fictícios. */
const aviso = (event_key: string, data: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({
  webhook_name: "FC- Assinaturas", timestamp: "2026-12-27T15:00:00.000Z",
  events: [{ event_key, event_name: event_key, data: {
    order_id: "KP10000001", order_uuid: "uuid-1", product_id: "2c52d1a5-e569-438c-b358-bc7289f0fba2", product_sku: "KS10594",
    product_name: "Ferramentas do Cristão", customer_first_name: "Maria", customer_last_name: "Exemplo", customer_email: "Maria@Exemplo.com",
    customer_phone: "5511900000000", amount: 19.9, net_amount: 19.9, payment_method: "credit_card", status: "paid",
    utm_source: "FB", utm_campaign: "camp", utm_medium: "", event_time: "2026-12-27T15:00:00.000Z", billing_interval: "monthly",
    subscription_id: "sub-1", sale_type: "main", renovacao_numero: 0, periodo_plano_meses: 1, acesso_valido_ate: "2027-01-26", ...data } }],
  order_bumps: [], upsells: [], ...extra,
});

describe("aviso da KawaiPay → lançamento da receita", () => {
  it("compra aprovada: valor bruto, moeda pelo SKU, plano, UTM e contato", () => {
    const l = lancamentoDoAviso(aviso("compra_aprovada"))!;
    expect(l).toMatchObject({
      classe: "pago", evento: "compra_aprovada", email: "maria@exemplo.com", pedido: "KP10000001", pedido_uuid: "uuid-1",
      assinatura: "sub-1", renovacao: false, renovacao_numero: 0, valor: 19.9, moeda: "BRL", forma: "credit_card",
      periodo_meses: 1, valido_ate: "2027-01-26", nome: "Maria Exemplo", telefone: "5511900000000",
      utm: { source: "FB", campaign: "camp" }, adquirente: null, parcelas: null, motivo_recusa: null, origem: "webhook",
    });
    expect(l.candidatos).toEqual(["KS10594", "2c52d1a5-e569-438c-b358-bc7289f0fba2"]);
  });

  it("renovação e moeda estrangeira (produto em libra fica GBP, nunca real)", () => {
    const l = lancamentoDoAviso(aviso("assinatura_renovada", { product_sku: "KS10835", product_id: "x", renovacao_numero: 3, sale_type: "renewal", billing_interval: "yearly", amount: 99 }))!;
    expect(l).toMatchObject({ classe: "pago", renovacao: true, renovacao_numero: 3, moeda: "GBP", periodo_meses: 12 });
  });

  it("atrasada/suspensa trazem o link da fatura aberta e o vencimento", () => {
    const l = lancamentoDoAviso(aviso("assinatura_suspensa", { payment_url: "https://www.asaas.com/i/exemplo", due_date: "2026-12-20" }))!;
    expect(l).toMatchObject({ classe: "suspensao", link_pagamento: "https://www.asaas.com/i/exemplo", vence_em: "2026-12-20" });
    expect(lancamentoDoAviso(aviso("assinatura_atrasada", { payment_url: "javascript:alert(1)" }))!.link_pagamento).toBeNull();
    // Domínio fora das adquirentes (aviso forjado com site de golpe) não entra.
    for (const u of ["https://kawaipay-fatura.site/x", "https://asaas.com.golpe.net/i/1", "https://evilasaas.com/i/1"]) {
      expect(lancamentoDoAviso(aviso("assinatura_atrasada", { payment_url: u }))!.link_pagamento, u).toBeNull();
    }
    for (const u of ["https://invoice.stripe.com/i/acct_1/abc", "https://www.mercadopago.com.br/subscriptions/x", "https://api.pagar.me/core/v5/x"]) {
      expect(lancamentoDoAviso(aviso("assinatura_atrasada", { payment_url: u }))!.link_pagamento, u).toBe(u);
    }
  });

  it("eventos que hoje o acesso ignora viram cobrança (recusa, Pix gerado e expirado); carrinho não", () => {
    expect(lancamentoDoAviso(aviso("compra_recusada"))!.classe).toBe("recusa");
    expect(lancamentoDoAviso(aviso("pix_gerado"))!.classe).toBe("aberto");
    expect(lancamentoDoAviso(aviso("pix_expirado"))!.classe).toBe("expirado");
    expect(lancamentoDoAviso(aviso("carrinho_abandonado"))).toBeNull();
    // O acesso continua ignorando esses eventos (nada mudou no parse.ts).
    expect(lerCompra(aviso("compra_recusada")).acao).toBe("ignorar");
    expect(lerCompra(aviso("pix_gerado")).acao).toBe("ignorar");
  });

  it("order bumps vão junto como itens", () => {
    const l = lancamentoDoAviso(aviso("compra_aprovada", {}, { order_bumps: [{ product_id: "2eea6e7e-b8fd-4907-8c8b-ef17f4f58a4b", product_sku: "KS10876", product_name: "Inglês", amount: 29.9, status: "paid" }] }))!;
    expect(l.itens).toEqual([{ produto_id: "2eea6e7e-b8fd-4907-8c8b-ef17f4f58a4b", sku: "KS10876", nome: "Inglês", valor: 29.9, status: "paid" }]);
  });

  it("aviso estranho nunca quebra", () => {
    expect(lancamentoDoAviso(null)).toBeNull();
    expect(lancamentoDoAviso({ events: [] })).toBeNull();
    expect(lancamentoDoAviso({ email: "x@y.com", status: "paid" })).toBeNull(); // formato antigo (sem events)
    expect(lancamentoDoAviso(aviso("compra_aprovada", { customer_email: "" }))).toBeNull();
    expect(lancamentoDoAviso(aviso("compra_aprovada", { amount: "abc" }))!.valor).toBeNull();
    expect(lancamentoDoAviso({ body: aviso("reembolso") })!.classe).toBe("reembolso");
  });

  it("todos os eventos do FC estão mapeados", () => {
    for (const ev of ["compra_aprovada", "assinatura_renovada", "reembolso", "chargeback", "assinatura_atrasada", "assinatura_suspensa", "assinatura_reativada", "assinatura_cancelada"]) {
      expect(CLASSE_DO_EVENTO[ev], ev).toBeDefined();
    }
  });

  it("moeda: produto desconhecido fica sem moeda", () => {
    expect(moedaDoProduto(["KS10594"])).toBe("BRL");
    expect(moedaDoProduto(["KS10842"])).toBe("EUR");
    expect(moedaDoProduto(["KS10876"])).toBe("BRL");
    expect(moedaDoProduto(["qualquer"])).toBeNull();
  });
});

describe("importação: venda exportada da KawaiPay → lançamentos", () => {
  const venda = (o: Record<string, unknown> = {}) => ({
    order_number: "KP20000001", created_at: "2026-11-10T12:00:00Z", paid_at: "2026-11-10T12:01:00Z", status: "paid", method: "card",
    gateway: "pagarme", installments: 1, currency: "BRL", amount: 49.9, total: 49.9, product: { id: 10609, name: "Ferramentas do Cristão" },
    items: [], customer: { name: "João Exemplo", email: "joao@exemplo.com", phone: "5511911111111" },
    utm: { source: "FB", medium: null, campaign: "c", content: null, term: null }, refusal_reason: null, ...o,
  });

  it("paga: SKU pelo número do produto, plano pelo valor, adquirente e parcelas", () => {
    const [l] = lancamentosDaVenda(venda());
    expect(l).toMatchObject({ classe: "pago", pedido: "KP20000001", produto_sku: "KS10594", periodo_meses: 3, moeda: "BRL",
      adquirente: "pagarme", parcelas: 1, forma: "card", ocorreu_em: "2026-11-10T12:01:00.000Z", origem: "importacao", utm: { source: "FB", campaign: "c" } });
  });

  it("reembolsada vira pago + reembolso; recusada traz o motivo", () => {
    const ls = lancamentosDaVenda(venda({ status: "refunded", refunded_at: "2026-11-12T10:00:00Z" }));
    expect(ls.map((l) => l.classe)).toEqual(["pago", "reembolso"]);
    expect(ls[1].ocorreu_em).toBe("2026-11-12T10:00:00.000Z");
    const [r] = lancamentosDaVenda(venda({ status: "refused", paid_at: null, refusal_reason: "Saldo insuficiente" }));
    expect(r).toMatchObject({ classe: "recusa", motivo_recusa: "Saldo insuficiente" });
  });

  it("internacional em euro; bump do relatório (formato real: product.id + order_number) vira lançamento próprio", () => {
    const ls = lancamentosDaVenda(venda({ currency: "EUR", amount: 9.9, product: { id: 10855, name: "FC DE" },
      items: [{ order_number: "KP20000002", product: { id: 10891, name: "Inglês" }, amount: 29.9, status: "paid" }] }));
    expect(ls[0]).toMatchObject({ moeda: "EUR", produto_sku: "KS10840", periodo_meses: null, pedido: "KP20000001" });
    expect(ls[1]).toMatchObject({ pedido: "KP20000002", produto_sku: "KS10876", valor: 29.9, classe: "pago", produto_fc: true });
  });

  it("produto que não é do FC (e-book) fica de fora", () => {
    expect(lancamentosDaVenda(venda({ product: { id: 55555, name: "E-book" } }))).toEqual([]);
  });

  it("sem e-mail ou status desconhecido: nada", () => {
    expect(lancamentosDaVenda(venda({ customer: {} }))).toEqual([]);
    expect(lancamentosDaVenda(venda({ status: "abandoned" }))).toEqual([]);
    expect(lancamentosDaVenda("x")).toEqual([]);
  });
});
