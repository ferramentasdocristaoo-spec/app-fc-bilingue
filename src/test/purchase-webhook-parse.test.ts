import { describe, expect, it } from "vitest";
import {
  aplicarPlanos, autorizarAviso, calcularValidade, chaveDoEvento, decidirSuspensao, iguaisTempoConstante, fimDoDiaBrasilia, lerCompra, normalizarEvento, periodoDoEvento, planosComPeriodo,
} from "../../supabase/functions/purchase-webhook/parse";

// Payload no formato que a KawaiPay dispara (dispatch-webhooks): events[0] + order_bumps/upsells no topo.
const kawaipay = (event_key: string, extra: Record<string, unknown> = {}, data: Record<string, unknown> = {}) => ({
  webhook_name: "FC bilíngue",
  timestamp: "2026-11-14T18:00:00.000Z",
  events: [{
    event_key,
    event_name: { compra_aprovada: "Compra aprovada", compra_recusada: "Compra recusada", reembolso: "Reembolso" }[event_key] ?? event_key,
    data: {
      order_id: "KP-1001",
      product_id: "7f2c0c6e-0000-4000-8000-000000000001",
      product_sku: "FC-BR-MENSAL",
      product_name: "FC · Mensal",
      customer_first_name: "Maria",
      customer_email: "Maria.Silva@Exemplo.com",
      status: event_key === "compra_aprovada" ? "paid" : "refused",
      ...data,
    },
  }],
  order_bumps: [],
  upsells: [],
  ...extra,
});

const planos = {
  mensal: { sku: "FC-BR-MENSAL", plan_name: "br_mensal", months: 1, unlocks_languages: false },
  anual: { sku: "FC-BR-12M", plan_name: "br_12m", months: 12, unlocks_languages: false },
  idiomas: { sku: "FC-ADICIONAL-IDIOMAS", plan_name: "adicional_idiomas", months: 0, unlocks_languages: true },
  intl: { sku: "FC-INTL-MENSAL", plan_name: "intl_mensal", months: 1, unlocks_languages: true },
};

describe("purchase-webhook · leitura do payload da KawaiPay", () => {
  it("compra_aprovada libera, com e-mail normalizado e os dois identificadores do produto", () => {
    const c = lerCompra(kawaipay("compra_aprovada"));
    expect(c.acao).toBe("liberar");
    expect(c.evento).toBe("compra_aprovada");
    expect(c.email).toBe("maria.silva@exemplo.com");
    expect(c.itens).toEqual([{ candidatos: ["FC-BR-MENSAL", "7f2c0c6e-0000-4000-8000-000000000001"], origem: "principal" }]);
  });

  it("assinatura_renovada (evento próprio da renovação) também libera", () => {
    expect(lerCompra(kawaipay("assinatura_renovada", {}, { status: "paid" })).acao).toBe("liberar");
  });

  it("reembolso e chargeback bloqueiam", () => {
    expect(lerCompra(kawaipay("reembolso", {}, { status: "refunded" })).acao).toBe("bloquear");
    expect(lerCompra(kawaipay("chargeback", {}, { status: "charged_back" })).acao).toBe("bloquear");
  });

  it("compra_recusada, pix_gerado, carrinho_abandonado e boleto_gerado são ignorados", () => {
    for (const ev of ["compra_recusada", "pix_gerado", "carrinho_abandonado", "boleto_gerado", "pix_expirado"]) {
      expect(lerCompra(kawaipay(ev)).acao, ev).toBe("ignorar");
    }
  });

  it("assinatura_cancelada e assinatura_atrasada mantêm o acesso até o fim do período pago (ação 'manter')", () => {
    expect(lerCompra(kawaipay("assinatura_cancelada", {}, { status: "cancelada" })).acao).toBe("manter");
    expect(lerCompra(kawaipay("assinatura_atrasada", {}, { status: "atrasada" })).acao).toBe("manter");
  });

  it("order bump do adicional de idiomas entra como item separado; bump reembolsado não entra", () => {
    const c = lerCompra(kawaipay("compra_aprovada", {
      order_bumps: [
        { product_id: "bump-uuid", product_sku: "FC-ADICIONAL-IDIOMAS", product_name: "Idiomas", amount: 5, status: "paid" },
        { product_id: "bump-2", product_sku: "OUTRO", status: "refunded" },
      ],
      upsells: [{ product_id: "up-1", product_sku: "FC-BR-12M", status: "paid" }],
    }));
    expect(c.itens.map((i) => i.origem)).toEqual(["principal", "bump", "upsell"]);
    expect(c.itens[1].candidatos).toEqual(["FC-ADICIONAL-IDIOMAS", "bump-uuid"]);
  });

  it("sem event_key, usa o event_name ('Compra aprovada' → compra_aprovada)", () => {
    expect(normalizarEvento({ event_name: "Compra aprovada" })).toBe("compra_aprovada");
    expect(normalizarEvento({ event_name: "Reembolso" })).toBe("reembolso");
    const body = kawaipay("compra_aprovada") as { events: Array<Record<string, unknown>> };
    delete body.events[0].event_key;
    expect(lerCompra(body).acao).toBe("liberar");
  });

  it("corpo embrulhado ({ body: {...} }) e lista ([{ body }]) são lidos igual", () => {
    expect(lerCompra({ body: kawaipay("compra_aprovada") }).email).toBe("maria.silva@exemplo.com");
    expect(lerCompra([{ body: kawaipay("compra_aprovada") }]).acao).toBe("liberar");
  });

  it("formatos antigos: campo direto, Hotmart e Kiwify continuam liberando", () => {
    expect(lerCompra({ email: "a@b.com", sku: "KS1" })).toMatchObject({ acao: "liberar", email: "a@b.com", itens: [{ candidatos: ["KS1"], origem: "principal" }] });
    const hotmart = lerCompra({ data: { buyer: { email: "H@x.com" }, purchase: { offer: { code: "OF1" } }, product: { id: 99 } } });
    expect(hotmart.email).toBe("h@x.com");
    expect(hotmart.itens[0].candidatos).toEqual(expect.arrayContaining(["OF1", "99"]));
    expect(lerCompra({ Customer: { email: "k@x.com" }, Product: { id: "P1" } })).toMatchObject({ acao: "liberar", email: "k@x.com" });
  });

  it("payload vazio ou estranho nunca lança: vira 'ignorar'", () => {
    expect(lerCompra(null).acao).toBe("ignorar");
    expect(lerCompra("texto").acao).toBe("ignorar");
    expect(lerCompra({ events: [] }).acao).toBe("ignorar");
  });
});

describe("purchase-webhook · validade e planos", () => {
  const agora = new Date("2026-11-14T12:00:00.000Z");

  it("compra nova: validade conta de hoje", () => {
    expect(calcularValidade(null, 1, agora)).toBe("2026-12-14T12:00:00.000Z");
    expect(calcularValidade(null, 12, agora)).toBe("2027-11-14T12:00:00.000Z");
  });

  it("renovação antes de vencer: estende a partir da validade atual (não perde dias)", () => {
    expect(calcularValidade("2026-11-20T12:00:00.000Z", 1, agora)).toBe("2026-12-20T12:00:00.000Z");
  });

  it("renovação depois de vencida: conta de hoje", () => {
    expect(calcularValidade("2026-10-01T12:00:00.000Z", 3, agora)).toBe("2027-02-14T12:00:00.000Z");
  });

  it("dia 31 + 1 mês cai no último dia do mês seguinte", () => {
    expect(calcularValidade(null, 1, new Date("2027-01-31T12:00:00.000Z"))).toBe("2027-02-28T12:00:00.000Z");
  });

  it("aplicarPlanos: plano mensal novo", () => {
    expect(aplicarPlanos(null, [planos.mensal], agora)).toEqual({ plan: "br_mensal", expires_at: "2026-12-14T12:00:00.000Z", idiomas_liberados: false, sku: "FC-BR-MENSAL" });
  });

  it("aplicarPlanos: mensal + bump de idiomas → validade do mensal e idiomas ligados", () => {
    const r = aplicarPlanos(null, [planos.mensal, planos.idiomas], agora);
    expect(r).toMatchObject({ plan: "br_mensal", expires_at: "2026-12-14T12:00:00.000Z", idiomas_liberados: true, sku: "FC-BR-MENSAL" });
  });

  it("aplicarPlanos: só o adicional de idiomas não mexe na validade nem no plano", () => {
    const atual = { plan: "br_12m", expires_at: "2027-06-01T00:00:00.000Z", idiomas_liberados: false };
    expect(aplicarPlanos(atual, [planos.idiomas], agora)).toEqual({ plan: "br_12m", expires_at: "2027-06-01T00:00:00.000Z", idiomas_liberados: true, sku: "FC-ADICIONAL-IDIOMAS" });
  });

  it("aplicarPlanos: plano internacional não liga o adicional (o app dá os 6 idiomas pelo nome intl_*)", () => {
    const intl = { sku: "KS10834", plan_name: "intl_mensal", months: 1, unlocks_languages: false };
    expect(aplicarPlanos(null, [intl], agora)).toMatchObject({ plan: "intl_mensal", idiomas_liberados: false });
  });

  it("aplicarPlanos: SKU desconhecido → null (nada liberado)", () => {
    expect(aplicarPlanos(null, [], agora)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// 22/12/2026 · Período do plano vindo do evento (KawaiPay: billing_interval, periodo_plano_meses,
// acesso_valido_ate, subscription_id, renovacao_numero) — produtos intl têm 4 planos no mesmo SKU.
// ---------------------------------------------------------------------------------------------

// sku_plans como fica no SQL de 22/12 (SKU e uuid do mesmo produto cadastrados).
const SKU_PLANS = {
  br3Sku: { sku: "KS10595", plan_name: "br_3m", months: 3, unlocks_languages: false },
  br3Id: { sku: "767e7c85-a369-4b9b-a934-d620387c1e6c", plan_name: "br_3m", months: 3, unlocks_languages: false },
  enSku: { sku: "KS10834", plan_name: "intl_mensal", months: 1, unlocks_languages: false },
  enId: { sku: "1e2b6228-897c-4213-9ef6-9526ee87988e", plan_name: "intl_mensal", months: 1, unlocks_languages: false },
  idiomas: { sku: "FC-ADICIONAL-IDIOMAS", plan_name: "adicional_idiomas", months: 0, unlocks_languages: true },
};

const intlEN = (event_key: string, interval: string, extra: Record<string, unknown> = {}) =>
  kawaipay(event_key, {}, {
    product_id: "1e2b6228-897c-4213-9ef6-9526ee87988e", product_sku: "KS10834", product_name: "FC — Subscription (USD)",
    customer_email: "john@example.com", status: "paid", order_id: "5001", order_uuid: "ord-uuid-5001",
    price_type: "recurring", billing_interval: interval, subscription_id: "sub-en-1", sale_type: "main",
    tipo_venda: "assinatura", periodo_plano_meses: { monthly: 1, quarterly: 3, semiannual: 6, yearly: 12 }[interval] ?? 0,
    renovacao_numero: 0, acesso_valido_ate: "",
    ...extra,
  });

describe("purchase-webhook · período do plano no evento (22/12)", () => {
  const agora = new Date("2026-12-22T15:00:00.000Z");
  const linhasEN = [SKU_PLANS.enSku, SKU_PLANS.enId];

  it("lê billing_interval → meses (monthly=1, quarterly=3, semiannual=6, yearly=12)", () => {
    for (const [interval, meses] of [["monthly", 1], ["quarterly", 3], ["semiannual", 6], ["yearly", 12]] as const) {
      expect(lerCompra(intlEN("compra_aprovada", interval)).periodo.meses, interval).toBe(meses);
    }
  });

  it("sem billing_interval usa periodo_plano_meses; semanal/estranho fica null (vale o sku_plans)", () => {
    expect(periodoDoEvento({ periodo_plano_meses: 6 }).meses).toBe(6);
    expect(periodoDoEvento({ billing_interval: "weekly", periodo_plano_meses: 0 }).meses).toBeNull();
    expect(periodoDoEvento({}).meses).toBeNull();
    expect(periodoDoEvento({ acesso_valido_ate: "22/12/2026" }).validoAte).toBeNull();
    expect(periodoDoEvento({ acesso_valido_ate: "2027-01-21" }).validoAte).toBe("2027-01-21");
  });

  it("intl: o MESMO produto vira intl_mensal / intl_3m / intl_6m / intl_12m pelo período do evento", () => {
    const esperado = { monthly: ["intl_mensal", "2027-01-22T15:00:00.000Z"], quarterly: ["intl_3m", "2027-03-22T15:00:00.000Z"], semiannual: ["intl_6m", "2027-06-22T15:00:00.000Z"], yearly: ["intl_12m", "2027-12-22T15:00:00.000Z"] } as const;
    for (const [interval, [plan, validade]] of Object.entries(esperado)) {
      const compra = lerCompra(intlEN("compra_aprovada", interval));
      const r = aplicarPlanos(null, planosComPeriodo(compra, linhasEN), agora);
      expect(r, interval).toMatchObject({ plan, expires_at: validade, idiomas_liberados: false });
    }
  });

  it("SKU e uuid do mesmo produto no sku_plans contam UMA vez (anual não vira 24 meses)", () => {
    const compra = lerCompra(intlEN("compra_aprovada", "yearly"));
    const p = planosComPeriodo(compra, linhasEN);
    expect(p).toHaveLength(1);
    expect(aplicarPlanos(null, p, agora)?.expires_at).toBe("2027-12-22T15:00:00.000Z");
  });

  it("BR (23/12): um produto só com os 4 planos — o período do evento decide (yearly → br_12m)", () => {
    const br = { sku: "KS10594", plan_name: "br_mensal", months: 1, unlocks_languages: false };
    const anual = lerCompra(kawaipay("compra_aprovada", {}, { product_sku: "KS10594", billing_interval: "yearly" }));
    expect(aplicarPlanos(null, planosComPeriodo(anual, [br]), agora)).toMatchObject({ plan: "br_12m", expires_at: "2027-12-22T15:00:00.000Z" });
    const tri = lerCompra(kawaipay("compra_aprovada", {}, { product_sku: "KS10594", billing_interval: "quarterly" }));
    expect(aplicarPlanos(null, planosComPeriodo(tri, [br]), agora)?.plan).toBe("br_3m");
  });

  it("plano gravado é o do produto principal, mesmo com upsell de outro plano", () => {
    const compra = lerCompra(intlEN("compra_aprovada", "yearly", {}));
    (compra.itens as { candidatos: string[]; origem: string }[]).push({ candidatos: ["KS10594"], origem: "upsell" });
    const mensalBR = { sku: "KS10594", plan_name: "br_mensal", months: 1, unlocks_languages: false };
    expect(aplicarPlanos(null, planosComPeriodo(compra, [...linhasEN, mensalBR]), agora)?.plan).toBe("intl_12m");
  });

  it("BR: produto 3M com billing_interval quarterly → br_3m, 3 meses", () => {
    const compra = lerCompra(kawaipay("compra_aprovada", {}, {
      product_id: "767e7c85-a369-4b9b-a934-d620387c1e6c", product_sku: "KS10595", billing_interval: "quarterly", subscription_id: "sub-br-1", order_uuid: "o-br-1",
    }));
    const r = aplicarPlanos(null, planosComPeriodo(compra, [SKU_PLANS.br3Sku, SKU_PLANS.br3Id]), agora);
    expect(r).toMatchObject({ plan: "br_3m", expires_at: "2027-03-22T15:00:00.000Z", idiomas_liberados: false });
  });

  it("BR sem período no evento (payload antigo): vale o months do sku_plans", () => {
    const compra = lerCompra(kawaipay("compra_aprovada", {}, { product_sku: "KS10595", product_id: "x" }));
    expect(compra.periodo.meses).toBeNull();
    expect(aplicarPlanos(null, planosComPeriodo(compra, [SKU_PLANS.br3Sku]), agora)?.expires_at).toBe("2027-03-22T15:00:00.000Z");
  });

  it("renovação antes de vencer estende a partir da validade atual", () => {
    const atual = { plan: "intl_3m", expires_at: "2027-01-10T12:00:00.000Z", idiomas_liberados: false };
    const compra = lerCompra(intlEN("assinatura_renovada", "quarterly", { sale_type: "renewal", renovacao_numero: 1 }));
    expect(compra.acao).toBe("liberar");
    expect(aplicarPlanos(atual, planosComPeriodo(compra, linhasEN), agora)).toMatchObject({ plan: "intl_3m", expires_at: "2027-04-10T12:00:00.000Z" });
  });

  it("renovação depois de vencida conta de hoje", () => {
    const atual = { plan: "br_mensal", expires_at: "2026-12-01T12:00:00.000Z", idiomas_liberados: true };
    const compra = lerCompra(kawaipay("assinatura_renovada", {}, { product_sku: "KS10594", billing_interval: "monthly", subscription_id: "s", renovacao_numero: 2 }));
    const mensal = { sku: "KS10594", plan_name: "br_mensal", months: 1, unlocks_languages: false };
    expect(aplicarPlanos(atual, planosComPeriodo(compra, [mensal]), agora)).toMatchObject({ plan: "br_mensal", expires_at: "2027-01-22T15:00:00.000Z", idiomas_liberados: true });
  });

  it("acesso_valido_ate da KawaiPay é piso: a validade nunca fica antes do fim do período pago", () => {
    const compra = lerCompra(intlEN("compra_aprovada", "monthly", { acesso_valido_ate: "2027-02-05" }));
    const r = aplicarPlanos(null, planosComPeriodo(compra, linhasEN), agora);
    expect(r?.expires_at).toBe(fimDoDiaBrasilia("2027-02-05"));
    expect(fimDoDiaBrasilia("2027-02-05")).toBe("2027-02-06T02:59:59.000Z");
    // Validade calculada já maior que o piso: fica a calculada.
    const r2 = aplicarPlanos(null, planosComPeriodo(lerCompra(intlEN("compra_aprovada", "monthly", { acesso_valido_ate: "2027-01-01" })), linhasEN), agora);
    expect(r2?.expires_at).toBe("2027-01-22T15:00:00.000Z");
  });

  it("período do evento vale só para o produto principal; o bump de idiomas continua sem validade", () => {
    const compra = lerCompra(kawaipay("compra_aprovada", {
      order_bumps: [{ product_id: "bump-uuid", product_sku: "FC-ADICIONAL-IDIOMAS", status: "paid" }],
    }, { product_sku: "KS10595", product_id: "767e7c85-a369-4b9b-a934-d620387c1e6c", billing_interval: "quarterly" }));
    const p = planosComPeriodo(compra, [SKU_PLANS.br3Sku, SKU_PLANS.idiomas]);
    expect(p.find((x) => x.sku === "FC-ADICIONAL-IDIOMAS")?.months).toBe(0);
    expect(aplicarPlanos(null, p, agora)).toMatchObject({ plan: "br_3m", idiomas_liberados: true, expires_at: "2027-03-22T15:00:00.000Z" });
  });

  it("cancelamento e atraso: ação 'manter' (validade não muda)", () => {
    expect(lerCompra(intlEN("assinatura_cancelada", "yearly", { status: "cancelada" })).acao).toBe("manter");
    expect(lerCompra(intlEN("assinatura_atrasada", "monthly", { status: "atrasada" })).acao).toBe("manter");
  });

  it("reembolso e chargeback do plano intl bloqueiam", () => {
    expect(lerCompra(intlEN("reembolso", "monthly", { status: "reembolsado" })).acao).toBe("bloquear");
    expect(lerCompra(intlEN("chargeback", "monthly", { status: "chargeback" })).acao).toBe("bloquear");
  });

  it("chave do evento: evento + pedido + e-mail (cada renovação tem pedido novo); sem pedido, renovação por assinatura + número", () => {
    expect(chaveDoEvento(lerCompra(intlEN("compra_aprovada", "monthly")))).toBe("compra_aprovada:ord-uuid-5001:john@example.com");
    // Renovações diferentes = pedidos diferentes = chaves diferentes (cada uma estende).
    expect(chaveDoEvento(lerCompra(intlEN("assinatura_renovada", "monthly", { order_uuid: "ord-ren-1" })))).toBe("assinatura_renovada:ord-ren-1:john@example.com");
    expect(chaveDoEvento(lerCompra(intlEN("assinatura_renovada", "monthly", { order_uuid: "ord-ren-2" })))).toBe("assinatura_renovada:ord-ren-2:john@example.com");
    // E-mail corrigido na KawaiPay e reenviado: chave nova, aplica para o e-mail certo.
    expect(chaveDoEvento(lerCompra(intlEN("compra_aprovada", "monthly", { customer_email: "john@gmail.com" })))).toBe("compra_aprovada:ord-uuid-5001:john@gmail.com");
    expect(chaveDoEvento(lerCompra(intlEN("assinatura_renovada", "monthly", { order_uuid: "", order_id: "", renovacao_numero: 3 })))).toBe("assinatura_renovada:sub-en-1:3:john@example.com");
    expect(chaveDoEvento(lerCompra(intlEN("assinatura_renovada", "monthly", { order_uuid: "", order_id: "", subscription_id: "" })))).toBeNull();
    expect(chaveDoEvento(lerCompra({ email: "a@b.com", sku: "KS1" }))).toBeNull();
  });
});

describe("autenticidade do aviso (Authorization: Bearer <token do webhook KawaiPay>)", () => {
  it("com o secret definido, só passa o token certo", () => {
    expect(autorizarAviso("Bearer tok-123", "tok-123")).toEqual({ ok: true, modo: "token" });
    expect(autorizarAviso("bearer   tok-123 ", "tok-123")).toEqual({ ok: true, modo: "token" });
    expect(autorizarAviso("Bearer tok-124", "tok-123")).toEqual({ ok: false, motivo: "token_errado" });
    expect(autorizarAviso("Bearer tok-1234", "tok-123")).toEqual({ ok: false, motivo: "token_errado" });
    expect(autorizarAviso("tok-123", "tok-123")).toEqual({ ok: false, motivo: "sem_header" });
    expect(autorizarAviso(null, "tok-123")).toEqual({ ok: false, motivo: "sem_header" });
    expect(autorizarAviso("Bearer ", "tok-123")).toEqual({ ok: false, motivo: "sem_header" });
  });
  it("sem secret (transição), aceita e marca sem_token", () => {
    expect(autorizarAviso(null, undefined)).toEqual({ ok: true, modo: "sem_token" });
    expect(autorizarAviso("Bearer x", "  ")).toEqual({ ok: true, modo: "sem_token" });
  });
  it("comparação em tempo constante", () => {
    expect(iguaisTempoConstante("abc", "abc")).toBe(true);
    expect(iguaisTempoConstante("abc", "abd")).toBe(false);
    expect(iguaisTempoConstante("abc", "ab")).toBe(false);
    expect(iguaisTempoConstante("", "")).toBe(true);
  });
});

describe("purchase-webhook · suspensão e reativação (KawaiPay 24/12)", () => {
  it("assinatura_suspensa → suspender; assinatura_reativada → reativar", () => {
    expect(lerCompra(kawaipay("assinatura_suspensa", {}, { product_sku: "KS10594" })).acao).toBe("suspender");
    expect(lerCompra(kawaipay("assinatura_reativada", {}, { product_sku: "KS10594" })).acao).toBe("reativar");
  });
  it("atrasada continua só marcando (sem travar)", () => {
    expect(lerCompra(kawaipay("assinatura_atrasada", {}, { product_sku: "KS10594" })).acao).toBe("manter");
  });
  it("status do aviso real (suspended/active, em inglês) e do botão Testar não mudam a ação: vale o evento", () => {
    expect(lerCompra(kawaipay("assinatura_suspensa", {}, { product_sku: "KS10594", status: "suspended" })).acao).toBe("suspender");
    expect(lerCompra(kawaipay("assinatura_reativada", {}, { product_sku: "KS10594", status: "active" })).acao).toBe("reativar");
    expect(lerCompra(kawaipay("assinatura_suspensa", {}, { product_sku: "KS10594", status: "suspensa" })).acao).toBe("suspender");
    // Evento novo/desconhecido: ignorado (200), nunca quebra.
    expect(lerCompra(kawaipay("assinatura_pausada_xyz", {}, { product_sku: "KS10594", status: "paid" })).acao).toBe("ignorar");
  });
  it("renovação do Asaas chega como compra_aprovada com sale_type renewal: marcada como renovação", () => {
    expect(lerCompra(kawaipay("compra_aprovada", {}, { sale_type: "renewal", renovacao_numero: 2 })).periodo.renovacao).toBe(true);
    expect(lerCompra(kawaipay("compra_aprovada", {}, { sale_type: "main", renovacao_numero: 0 })).periodo.renovacao).toBe(false);
  });
});

describe("purchase-webhook · suspensão/reativação fora de ordem e repetidas", () => {
  const agora = new Date("2026-12-24T15:00:00Z");
  const venceu = "2026-12-21T02:59:59.000Z"; // período pago terminou em 20/12 (Brasília)
  const suspensa = { status: "suspensa", bloqueado: true, expires_at: venceu };
  it("suspensão normal (período vencido há 3 dias) trava", () => {
    expect(decidirSuspensao("suspender", { status: "ativa", bloqueado: false, expires_at: venceu }, "2026-12-20", agora).fazer).toBe("travar");
    // Validade daqui um pouco à frente da KawaiPay (mês de 31 dias) não impede: o período da KawaiPay venceu.
    expect(decidirSuspensao("suspender", { status: "atrasada", bloqueado: false, expires_at: "2026-12-26T02:59:59Z" }, "2026-12-20", agora).fazer).toBe("travar");
    // Sem acesso_valido_ate: trava.
    expect(decidirSuspensao("suspender", { status: null, bloqueado: false, expires_at: venceu }, null, agora).fazer).toBe("travar");
  });
  it("suspensão velha reenviada depois do pagamento não trava quem já pagou", () => {
    expect(decidirSuspensao("suspender", { status: "ativa", bloqueado: false, expires_at: "2027-01-21T02:59:59Z" }, "2027-01-20", agora))
      .toEqual({ fazer: "nada", motivo: "periodo_ja_pago" });
  });
  it("reembolso/chargeback e bloqueio por outro motivo: suspensão e reativação não mexem", () => {
    for (const status of ["reembolsada", "chargeback"]) {
      expect(decidirSuspensao("suspender", { status, bloqueado: true, expires_at: venceu }, "2026-12-20", agora).fazer).toBe("nada");
      expect(decidirSuspensao("reativar", { status, bloqueado: true, expires_at: venceu }, "2027-01-20", agora).fazer).toBe("nada");
    }
    // Reembolso antigo (antes da coluna de status): bloqueado sem status. A suspensão não assume a trava…
    expect(decidirSuspensao("suspender", { status: null, bloqueado: true, expires_at: venceu }, "2026-12-20", agora).fazer).toBe("nada");
    // …e a reativação depois não destrava.
    expect(decidirSuspensao("reativar", { status: null, bloqueado: true, expires_at: venceu }, "2027-01-20", agora).fazer).toBe("so_status");
  });
  it("reativada destrava só quem está suspenso; antes da suspensão, só marca ativa", () => {
    expect(decidirSuspensao("reativar", suspensa, "2027-01-20", agora).fazer).toBe("destravar");
    expect(decidirSuspensao("reativar", { status: "ativa", bloqueado: false, expires_at: venceu }, "2027-01-20", agora).fazer).toBe("so_status");
  });
  it("suspensão repetida de quem já está suspenso: trava de novo (sem efeito) e o e-mail não repete (mudouAcesso)", () => {
    expect(decidirSuspensao("suspender", suspensa, "2026-12-20", agora).fazer).toBe("travar");
  });
});
