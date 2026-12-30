import { describe, expect, it } from "vitest";
import {
  colunas, emRisco, emReais, entradasDoMes, gastoNoMes, gastosDoMes, juntar, lerValor, menos, preverCobrancas, quantiasEmRisco, renovaSozinho, somarMeses, somarMesesAoMes, topoRedondo,
  type Financeiro, type Gasto,
} from "@/components/admin/receita/financeiro-util";
import { diaBr, type Assinante } from "@/components/admin/receita/receita-util";

const p = (o: Partial<Assinante> = {}): Assinante => ({
  email: "ana@exemplo.com", plano: "br_mensal", sku: "KS10594", expires_at: "2027-01-10T23:59:59-03:00", bloqueado: false, assinatura_status: "ativa", desde: null,
  idiomas_liberados: false, idiomas_extras: [], teste: false, origem_acesso: "pago", situacao: "em_dia", nome: "Ana", telefone: null, ultimo_valor: 19.9, ultima_moeda: "BRL",
  ultimo_periodo: 1, ultima_forma: "card", ultima_paga_em: null, pagas: 1, pend_valor: null, pend_moeda: null, pend_vence: null, pend_link: null, pend_situacao: null,
  dias_atraso: null, primeira_paga_em: null, ultimo_uso: null, usos_30d: 0, dias_ativos_30d: 0, usou_depois_da_compra: false, ...o,
});
const HOJE = "2026-12-29";
const prever = (a: Partial<Assinante>, info: Partial<Financeiro["assinaturas"][number]> | null = null, ate = "2027-03", hoje = HOJE) =>
  preverCobrancas([p(a)], info ? [{ email: "ana@exemplo.com", assinatura: true, sku: "KS10594", fim_do_periodo: null, ...info }] : [], hoje, ate).map((x) => `${x.dia} ${x.valor} ${x.sozinho ? "sozinho" : "depende"}`);

describe("previsão: só o que está contratado", () => {
  it("mensal no cartão cobra todo mês, atravessando a virada do ano", () => {
    expect(prever({})).toEqual(["2027-01-10 19.9 sozinho", "2027-02-10 19.9 sozinho", "2027-03-10 19.9 sozinho"]);
    expect(prever({ expires_at: "2026-12-31T23:59:59-03:00" })).toEqual(["2026-12-31 19.9 sozinho", "2027-01-31 19.9 sozinho", "2027-02-28 19.9 sozinho", "2027-03-31 19.9 sozinho"]);
  });
  it("3, 6 e 12 meses no cartão renovam sozinhos, no mês em que vencem e com o valor cheio", () => {
    expect(prever({ ultimo_periodo: 3, ultimo_valor: 49.9 }, null, "2027-04")).toEqual(["2027-01-10 49.9 sozinho", "2027-04-10 49.9 sozinho"]);
    expect(prever({ ultimo_periodo: 6, ultimo_valor: 89.9, expires_at: "2027-02-15T12:00:00Z" })).toEqual(["2027-02-15 89.9 sozinho"]);
    expect(prever({ ultimo_periodo: 12, ultimo_valor: 159.9, expires_at: "2027-12-01T12:00:00Z" })).toEqual([]);
  });
  it("Pix, PayPal e boleto dependem do cliente, e só a próxima renovação conta", () => {
    for (const f of ["pix", "paypal", "boleto", null]) expect(prever({ ultima_forma: f, ultimo_periodo: 3, ultimo_valor: 49.9 }, {}, "2027-12")).toEqual(["2027-01-10 49.9 depende"]);
  });
  it("produto antigo sem número de assinatura não é dado como renovação automática", () => {
    expect(renovaSozinho(p({ sku: "KS10595" }), undefined)).toBe(false);
    expect(renovaSozinho(p({ sku: "KS10595" }), { email: "", assinatura: true, sku: "KS10595", fim_do_periodo: null })).toBe(true);
    expect(renovaSozinho(p({ ultima_forma: "credit_card" }), undefined)).toBe(true);
  });
  it("cancelado, reembolsado, vitalício, teste, bloqueado, vencido, atrasado, suspenso e sem pagamento ficam fora", () => {
    for (const situacao of ["cancelado", "vitalicio", "teste", "bloqueado", "vencido", "atrasado", "suspenso"] as const) expect(prever({ situacao }), situacao).toEqual([]);
    expect(prever({ teste: true })).toEqual([]);
    expect(prever({ origem_acesso: "sem_registro" })).toEqual([]);
    expect(prever({ expires_at: null })).toEqual([]);
    expect(prever({ ultimo_valor: null })).toEqual([]);
  });
  it("fuso: 31/01 às 23h59 em Brasília é janeiro, mesmo já sendo fevereiro em UTC", () => {
    expect(prever({ expires_at: "2027-02-01T02:59:59Z" }, null, "2027-01")).toEqual(["2027-01-31 19.9 sozinho"]);
    expect(diaBr(new Date("2027-01-01T02:30:00Z"))).toBe("2026-12-31");
  });
  it("cartão usa o fim do período pago, não o acesso esticado à mão", () => {
    expect(prever({ expires_at: "2027-06-30T12:00:00Z" }, { fim_do_periodo: "2027-01-05" }, "2027-01")).toEqual(["2027-01-05 19.9 sozinho"]);
    expect(prever({}, { fim_do_periodo: "2026-12-20" }, "2027-01")).toEqual(["2027-01-10 19.9 sozinho"]);
  });
  it("venda importada sem período: o preço do catálogo diz se é 3, 6 ou 12 meses", () => {
    expect(prever({ ultimo_valor: 108, ultima_moeda: "USD", sku: "KS10834" }, null, "2027-06")).toEqual(["2027-01-10 108 sozinho"]);
    expect(prever({ ultimo_valor: 33, ultima_moeda: "EUR", sku: "KS10841" }, null, "2027-04")).toEqual(["2027-01-10 33 sozinho", "2027-04-10 33 sozinho"]);
  });
  it("em risco: atrasados e suspensos, pela fatura aberta, sem contas de teste", () => {
    const l = emRisco([p({ situacao: "atrasado", pend_valor: 49.9, pend_moeda: "BRL" }), p({ situacao: "suspenso", ultima_moeda: "EUR", ultimo_valor: 12 }), p({ situacao: "atrasado", teste: true }), p()]);
    expect(quantiasEmRisco(l)).toEqual([{ moeda: "BRL", valor: 49.9 }, { moeda: "EUR", valor: 12 }]);
  });
});

describe("moedas", () => {
  const cot = { data: "2026-12-29", emReais: { USD: 5, EUR: 6, GBP: 7 } };
  it("converte cada moeda; sem cotação ou com moeda desconhecida não inventa total", () => {
    expect(emReais([{ moeda: "BRL", valor: 10 }, { moeda: "USD", valor: 2 }, { moeda: "EUR", valor: 1 }], cot)).toBe(26);
    expect(emReais([{ moeda: "BRL", valor: 10 }], null)).toBe(10);
    expect(emReais([{ moeda: "USD", valor: 2 }], null)).toBeNull();
    expect(emReais([{ moeda: null, valor: 2 }], cot)).toBeNull();
    expect(emReais([], null)).toBe(0);
  });
  it("junta e subtrai por moeda, sem misturar", () => {
    expect(juntar([{ moeda: "USD", valor: 0.1 }, { moeda: "USD", valor: 0.2 }, { moeda: "BRL", valor: 1 }])).toEqual([{ moeda: "BRL", valor: 1 }, { moeda: "USD", valor: 0.3 }]);
    expect(menos([{ moeda: "BRL", valor: 5 }], [{ moeda: "USD", valor: 3 }])).toEqual([{ moeda: "BRL", valor: 5 }, { moeda: "USD", valor: -3 }]);
  });
  it("lê o valor do jeito que se escreve", () => {
    expect(["1.234,56", "1234.56", "R$ 49,9", "1.234", "20", "0,5"].map(lerValor)).toEqual([1234.56, 1234.56, 49.9, 1234, 20, 0.5]);
    for (const x of ["", "abc", "0", "-5", "1,2,3", "0,001", "99999999"]) expect(lerValor(x), x).toBeNull();
  });
});

describe("gastos", () => {
  const g = (o: Partial<Gasto> = {}): Gasto => ({ id: "1", dia: "2026-11-30", categoria: "ferramenta", valor: 25, moeda: "USD", observacao: null, todo_mes: false, termina_em: null, ...o });
  const f = (o: Partial<Financeiro> = {}): Financeiro => ({ hoje: HOJE, meses: [], assinaturas: [], recusadas: [], gastos: [], anuncios: [], anuncio_ligado: false, anuncio_ultimo: null, ia: [], ia_desde: null, ...o });
  it("único conta só no mês dele; todo mês conta do começo ao fim, inclusive na virada do ano", () => {
    const meses = ["2026-10", "2026-11", "2026-12", "2027-01", "2027-02"];
    expect(meses.map((m) => gastoNoMes(g(), m))).toEqual([false, true, false, false, false]);
    expect(meses.map((m) => gastoNoMes(g({ todo_mes: true }), m))).toEqual([false, true, true, true, true]);
    expect(meses.map((m) => gastoNoMes(g({ todo_mes: true, termina_em: "2027-01-31" }), m))).toEqual([false, true, true, true, false]);
  });
  it("IA é estimativa e sai da soma quando a conta de verdade foi lançada", () => {
    const ia = [{ mes: "2026-12", acao: "esboco_montado", n: 1000 }, { mes: "2026-12", acao: "mural_orou", n: 9 }, { mes: "2026-11", acao: "esboco_montado", n: 5 }];
    expect(gastosDoMes(f({ ia }), "2026-12")).toMatchObject({ iaUsd: 4.2, iaGeracoes: 1000, iaConta: true, total: [{ moeda: "USD", valor: 4.2 }] });
    expect(gastosDoMes(f({ ia, gastos: [g({ dia: "2026-12-01", categoria: "ia", valor: 6 })] }), "2026-12")).toMatchObject({ iaConta: false, total: [{ moeda: "USD", valor: 6 }] });
  });
  it("anúncio automático entra, e avisa quando também há anúncio à mão", () => {
    const r = gastosDoMes(f({ anuncios: [{ mes: "2026-12", moeda: "USD", conta: "123456", valor: 63 }], gastos: [g({ dia: "2026-12-02", categoria: "anuncio", moeda: "BRL", valor: 100 })] }), "2026-12");
    expect(r.total).toEqual([{ moeda: "BRL", valor: 100 }, { moeda: "USD", valor: 63 }]);
    expect(r.anuncioDobrado).toBe(true);
  });
});

describe("entradas e gráfico", () => {
  it("reembolso desconta do mês em que aconteceu", () => {
    const meses = [{ mes: "2026-11", moeda: "BRL", recebido: 100, devolvido: 0, qtd: 1 }, { mes: "2026-12", moeda: "BRL", recebido: 50, devolvido: 100, qtd: 1 }];
    expect(entradasDoMes(meses, "2026-11").entrou).toEqual([{ moeda: "BRL", valor: 100 }]);
    expect(entradasDoMes(meses, "2026-12").entrou).toEqual([{ moeda: "BRL", valor: -50 }]);
  });
  it("10 meses, de junho a março, e o que é antes do histórico fica marcado", () => {
    const c = colunas([{ mes: "2026-12", moeda: "BRL", recebido: 50, devolvido: 0, qtd: 1 }], preverCobrancas([p(), p({ email: "b@x.com", ultima_forma: "pix" })], [], HOJE, "2027-03"), HOJE, "2026-11-20T12:00:00Z", (l) => emReais(l, null) ?? 0);
    expect(c.map((x) => x.mes)).toEqual(["2026-06", "2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12", "2027-01", "2027-02", "2027-03"]);
    expect(c[7]).toMatchObject({ recebido: 0, sozinho: 19.9, depende: 19.9 });
    expect(c.map((x) => x.semHistorico)).toEqual([true, true, true, true, true, false, false, false, false, false]);
  });
  it("meses e eixo", () => {
    expect([somarMesesAoMes("2026-12", 1), somarMesesAoMes("2027-01", -1), somarMeses("2026-01-31", 1), somarMeses("2028-01-31", 1)]).toEqual(["2027-01", "2026-12", "2026-02-28", "2028-02-29"]);
    expect([topoRedondo(0), topoRedondo(4870), topoRedondo(1001), topoRedondo(230)]).toEqual([1, 5000, 2000, 250]);
  });
});
