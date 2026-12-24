import { describe, expect, it } from "vitest";
import { IDIOMAS_AVULSOS, aplicarPlanos, idiomasDaCompra, idiomasDoPlano, lerCompra, planosComPeriodo, type PlanoSku } from "../../supabase/functions/purchase-webhook/parse";

// Idiomas avulsos (order bump de pagamento único, 24/12/2026). Linhas iguais às do SQL 20261224020000.
const linha = (sku: string, plan_name: string, idiomas: string[]): PlanoSku => ({ sku, plan_name, months: 0, unlocks_languages: false, idiomas });
const SKU_PLANS: PlanoSku[] = [
  { sku: "KS10594", plan_name: "br_mensal", months: 1, unlocks_languages: false, idiomas: null },
  { sku: "2c52d1a5-e569-438c-b358-bc7289f0fba2", plan_name: "br_mensal", months: 1, unlocks_languages: false, idiomas: null },
  linha("KS10876", "idioma_en", ["en"]),
  linha("2eea6e7e-b8fd-4907-8c8b-ef17f4f58a4b", "idioma_en", ["en"]),
  linha("KS10877", "idioma_es", ["es"]),
  linha("KS10875", "idiomas_todos", ["en", "es", "fr", "de", "it", "pt-PT"]),
  linha("ca456fb8-bd0a-4f7a-ad40-3dc921f33d5d", "idiomas_todos", ["en", "es", "fr", "de", "it", "pt-PT"]),
];

const aviso = (event_key: string, data: Record<string, unknown>, order_bumps: unknown[] = []) => ({
  events: [{ event_key, data: { order_id: "pedido-1", customer_email: "Ana@Exemplo.com", status: "paid", ...data } }],
  order_bumps,
  upsells: [],
});

/** O que o index.ts faz: lê, busca no sku_plans pelos candidatos e junta com o período. */
function planosDo(raw: unknown) {
  const compra = lerCompra(raw);
  const candidatos = new Set(compra.itens.flatMap((i) => i.candidatos));
  return { compra, planos: planosComPeriodo(compra, SKU_PLANS.filter((p) => candidatos.has(p.sku))) };
}

describe("idiomas avulsos · purchase-webhook", () => {
  it("idiomasDoPlano: só os 6 de fora, sem repetir, na ordem; pt-BR e lixo não entram", () => {
    expect(idiomasDoPlano({ idiomas: ["pt-PT", "en", "en", "pt-BR", "ja", ""] })).toEqual(["en", "pt-PT"]);
    expect(idiomasDoPlano({ idiomas: null })).toEqual([]);
    expect(idiomasDoPlano({})).toEqual([]);
    expect(IDIOMAS_AVULSOS).toEqual(["en", "es", "fr", "de", "it", "pt-PT"]);
  });

  it("assinatura + bump de Inglês no mesmo pedido: plano e validade da assinatura, Inglês somado", () => {
    const { compra, planos } = planosDo(aviso("compra_aprovada", { product_sku: "KS10594", product_id: "2c52d1a5-e569-438c-b358-bc7289f0fba2", billing_interval: "monthly" }, [
      { product_id: "2eea6e7e-b8fd-4907-8c8b-ef17f4f58a4b", product_sku: "KS10876", status: "paid" },
    ]));
    expect(compra.acao).toBe("liberar");
    expect(idiomasDaCompra(planos)).toEqual([{ produto: "idioma_en", idiomas: ["en"] }]); // SKU + uuid = 1 produto
    const agora = new Date("2026-12-24T12:00:00.000Z");
    const r = aplicarPlanos(null, planos, agora);
    expect(r).toMatchObject({ plan: "br_mensal", expires_at: "2027-01-24T12:00:00.000Z", idiomas_liberados: false });
  });

  it("bump de idioma sozinho (pedido filho / checkout do idioma): não dá validade nem troca o plano", () => {
    const { planos } = planosDo(aviso("compra_aprovada", { order_id: "pedido-2", product_sku: "KS10875", product_id: "ca456fb8-bd0a-4f7a-ad40-3dc921f33d5d" }));
    expect(planos.every((p) => p.months === 0)).toBe(true);
    expect(idiomasDaCompra(planos)).toEqual([{ produto: "idiomas_todos", idiomas: ["en", "es", "fr", "de", "it", "pt-PT"] }]);
    const atual = { plan: "br_12m", expires_at: "2027-06-01T00:00:00.000Z", idiomas_liberados: false };
    expect(aplicarPlanos(atual, planos)).toMatchObject({ plan: "br_12m", expires_at: "2027-06-01T00:00:00.000Z", idiomas_liberados: false });
  });

  it("dois idiomas no mesmo pedido: um registro por produto", () => {
    const { planos } = planosDo(aviso("compra_aprovada", { product_sku: "KS10594" }, [
      { product_sku: "KS10876", status: "paid" }, { product_sku: "KS10877", status: "paid" },
    ]));
    expect(idiomasDaCompra(planos)).toEqual([{ produto: "idioma_en", idiomas: ["en"] }, { produto: "idioma_es", idiomas: ["es"] }]);
  });

  it("bump recusado/reembolsado no aviso da compra não libera o idioma", () => {
    const { planos } = planosDo(aviso("compra_aprovada", { product_sku: "KS10594" }, [{ product_sku: "KS10876", status: "refunded" }]));
    expect(idiomasDaCompra(planos)).toEqual([]);
  });

  it("reembolso/chargeback do bump: só idioma(s) no aviso (soAdicional), a assinatura não é bloqueada", () => {
    for (const ev of ["reembolso", "chargeback"]) {
      const { compra, planos } = planosDo(aviso(ev, { order_id: "pedido-filho", product_sku: "KS10877", status: "refunded" }));
      expect(compra.acao, ev).toBe("bloquear");
      expect(planos.every((p) => p.months === 0), ev).toBe(true);
      expect(idiomasDaCompra(planos), ev).toEqual([{ produto: "idioma_es", idiomas: ["es"] }]);
    }
  });

  it("reembolso do pedido da assinatura com o bump ainda pago na lista: o idioma não é do item principal", () => {
    const { planos } = planosDo(aviso("reembolso", { product_sku: "KS10594", status: "refunded" }, [{ product_sku: "KS10876", status: "paid" }]));
    expect(planos.map((p) => [p.plan_name, p.origem])).toEqual([["br_mensal", "principal"], ["idioma_en", "bump"]]);
    // O index.ts só olha o principal no reembolso.
    expect(idiomasDaCompra(planos.filter((p) => p.origem === "principal"))).toEqual([]);
  });

  it("reembolso da assinatura: bloqueia a conta e não lista idioma para tirar", () => {
    const { planos } = planosDo(aviso("reembolso", { product_sku: "KS10594", status: "refunded" }));
    expect(planos.some((p) => p.months > 0)).toBe(true);
    expect(idiomasDaCompra(planos)).toEqual([]);
  });
});
