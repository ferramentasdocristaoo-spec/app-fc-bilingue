// @vitest-environment node
/**
 * Troca de plano: o acesso no app nunca pode acabar ANTES da próxima cobrança. A conta da KawaiPay (dias pelo VALOR, copiada de
 * supabase/functions/_shared/troca-plano.ts, commits 9ab2638b e be5a133f) contra a do app (dias corridos, com o piso do aviso).
 */
import { describe, expect, it } from "vitest";
import { aplicarPlanos, calcularValidade, fimDoDiaBrasilia } from "../../supabase/functions/purchase-webhook/parse";

const DIA = 86_400_000;
const CICLO: Record<number, number> = { 1: 30, 3: 90, 6: 180, 12: 365 };
const FORA: Record<number, number> = { 1: 12, 3: 33, 6: 60, 12: 108 }, BR: Record<number, number> = { 1: 19.9, 3: 49.9, 6: 89.9, 12: 159.9 };
/** Dias a mais da KawaiPay: o valor que sobrou do antigo dividido pelo preço por dia do novo (limite: 730 com o ciclo). */
function creditoKawaiPay(de: number, para: number, sobram: number, v: Record<number, number>) {
  const sobra = Math.round(v[de] * Math.min(1, sobram / CICLO[de]) * 100) / 100;
  return Math.max(0, Math.min(Math.floor(sobra / (v[para] / CICLO[para])), 730 - CICLO[para]));
}
const diaBr = (ms: number) => new Date(ms - 3 * 3_600_000).toISOString().slice(0, 10);
function trocar(de: number, para: number, sobram: number, stripe: boolean, agora: Date, comData = true) {
  const v = stripe ? FORA : BR;
  const credito = stripe ? creditoKawaiPay(de, para, sobram, v) : 0;
  const cobra = agora.getTime() + (CICLO[para] + credito) * DIA, antes = new Date(agora.getTime() + sobram * DIA).toISOString();
  const r = aplicarPlanos({ plan: "x", expires_at: antes, idiomas_liberados: false },
    [{ sku: "S", plan_name: "intl_x", months: para, unlocks_languages: false, principal: true, ...(comData ? { valido_ate: diaBr(cobra) } : {}) }], agora)!;
  return { credito, cobra, fim: Date.parse(r.expires_at!), antes, corridos: Date.parse(calcularValidade(antes, para, agora)) };
}

describe("dias da troca de plano", () => {
  it("caso que dava errado só com dias corridos: mensal com 20 dias + anual, fora do Brasil", () => {
    const agora = new Date("2027-01-01T15:00:00Z"), c = trocar(1, 12, 20, true, agora);
    expect(c.credito).toBe(27); // US$ 8,00 que sobraram ÷ US$ 0,2959 por dia
    expect(new Date(c.corridos).toISOString().slice(0, 10)).toBe("2028-01-21"); // só dias corridos
    expect(new Date(c.cobra).toISOString().slice(0, 10)).toBe("2028-01-28"); // próxima cobrança: 7 dias depois
    expect(new Date(c.fim).toISOString()).toBe(fimDoDiaBrasilia("2028-01-28")!.replace("Z", "Z")); // vale a maior
  });
  it("todas as trocas, para cima e para baixo, em qualquer dia: o acesso cobre a próxima cobrança e ninguém encurta", () => {
    const agoras = ["2027-01-01T15:00:00Z", "2027-01-31T23:30:00Z", "2027-02-01T02:59:00Z", "2028-02-29T12:00:00Z", "2027-08-31T10:00:00Z"].map((x) => new Date(x));
    let n = 0;
    for (const stripe of [true, false]) for (const de of [1, 3, 6, 12]) for (const para of [1, 3, 6, 12]) if (de !== para) {
      for (const sobram of [0, 1, 7, 15, 29, 60, 89, 170, 200, 364]) if (sobram <= CICLO[de]) for (const agora of agoras) {
        const c = trocar(de, para, sobram, stripe, agora), nome = `${stripe ? "fora" : "Brasil"} ${de}→${para}, sobram ${sobram}, ${agora.toISOString()}`;
        expect(c.fim, nome).toBeGreaterThanOrEqual(c.cobra);
        expect(c.fim, nome).toBeGreaterThanOrEqual(c.corridos);
        expect(c.fim, nome).toBeGreaterThan(Date.parse(c.antes));
        n++;
      }
    }
    expect(n).toBeGreaterThan(600);
  });
  it("do anual para o mensal: os dias corridos já passam da próxima cobrança", () => {
    const c = trocar(12, 1, 200, true, new Date("2027-01-01T15:00:00Z"));
    expect(c.credito).toBe(147); expect(c.fim).toBe(c.corridos); expect(c.fim).toBeGreaterThan(c.cobra);
  });
  it("sem a data no aviso, continua como era (dias corridos)", () => {
    const c = trocar(1, 12, 20, true, new Date("2027-01-01T15:00:00Z"), false);
    expect(c.fim).toBe(c.corridos);
  });
});
