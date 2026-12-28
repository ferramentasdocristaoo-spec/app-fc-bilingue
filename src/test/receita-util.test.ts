import { describe, expect, it } from "vitest";
import {
  csvDasFaturas, dataBr, diasDesde, dinheiro, ehInadimplente, faixaDeUso, fraseDoDia, linkParaPagar, linkWhatsapp, nomePlano, porMoeda,
  quantoDeve, textoCobranca, textoPorMoeda, type Assinante, type Cobranca, type Resumo,
} from "@/components/admin/receita/receita-util";

const pessoa = (o: Partial<Assinante> = {}): Assinante => ({
  email: "maria@exemplo.com", plano: "br_mensal", sku: "KS10594", expires_at: "2026-12-20T03:00:00Z", bloqueado: false, assinatura_status: "atrasada",
  desde: null, idiomas_liberados: false, idiomas_extras: [], teste: false, origem_acesso: "pago", situacao: "atrasado", nome: "Maria Exemplo",
  telefone: "5511900000000", ultimo_valor: 19.9, ultima_moeda: "BRL", ultimo_periodo: 1, ultima_forma: "card", ultima_paga_em: null, pagas: 3,
  pend_valor: null, pend_moeda: null, pend_vence: null, pend_link: null, pend_situacao: null, dias_atraso: 7, primeira_paga_em: "2026-10-01T12:00:00Z",
  ultimo_uso: "2026-12-26T12:00:00Z", usos_30d: 12, dias_ativos_30d: 5, usou_depois_da_compra: true, ...o,
});

describe("dinheiro: cada moeda no seu lugar", () => {
  it("formata no jeito brasileiro com o símbolo certo", () => {
    expect(dinheiro(1234.5, "BRL")).toBe("R$ 1.234,50");
    expect(dinheiro(12, "USD")).toBe("US$ 12,00");
    expect(dinheiro(9.9, "EUR")).toBe("€ 9,90");
    expect(dinheiro(9.9, "GBP")).toBe("£ 9,90");
    expect(dinheiro(null, "BRL")).toBe("—");
    expect(dinheiro(5, null)).toBe("5,00 (moeda?)");
  });

  it("nunca soma moedas: lista separada, real primeiro, zeros fora", () => {
    const l = porMoeda([{ moeda: "USD", v: 10 }, { moeda: "BRL", v: 100 }, { moeda: "EUR", v: 0 }], (x) => x.v);
    expect(l).toEqual([{ moeda: "BRL", valor: 100 }, { moeda: "USD", valor: 10 }]);
    expect(textoPorMoeda(l)).toBe("R$ 100,00 · US$ 10,00");
    expect(textoPorMoeda(porMoeda([{ moeda: "BRL", v: 0 }], (x) => x.v))).toBe("R$ 0,00");
  });
});

describe("datas no dia de Brasília", () => {
  it("23h de Brasília continua no mesmo dia (não vira o dia seguinte do UTC)", () => {
    expect(dataBr("2026-12-28T02:30:00Z")).toBe("27/12/2026");
    expect(dataBr("2026-12-20")).toBe("20/12/2026");
    expect(diasDesde("2026-12-20", new Date("2026-12-27T15:00:00Z"))).toBe(7);
    expect(diasDesde("2026-12-28T02:30:00Z", new Date("2026-12-27T15:00:00Z"))).toBe(0);
  });
});

describe("nomes em português simples", () => {
  it("planos e idiomas", () => {
    expect(nomePlano("br_mensal")).toBe("Brasil · mensal");
    expect(nomePlano("intl_12m")).toBe("Internacional · 12 meses");
    expect(nomePlano("idioma_en")).toBe("Idioma: Inglês");
    expect(nomePlano(null, 3)).toBe("Plano de 3 meses");
  });
});

describe("Está tudo em dia?", () => {
  const resumo = (o: Partial<Resumo["assinantes"]> = {}, atraso = 0): Resumo => ({
    hoje: "2026-12-27", tem_dados: true, historico_desde: null, ultimo_aviso: new Date().toISOString(),
    moedas: [{ moeda: "BRL", hoje: 0, mes: 0, mes_passado: 0, mes_passado_ate_hoje: 0, devolvido_mes: 0, mrr: 0, previsto_7: 0, previsto_30: 0, atraso_valor: atraso, atraso_qtd: 0, serie: [] }],
    assinantes: { ativos: 10, em_dia: 10, vence_logo: 0, atrasados: 0, suspensos: 0, vencidos: 0, cancelados: 0, sem_registro: 0, vitalicios: 0, teste: 0, ...o },
    mes: { novas: 0, renovacoes: 0, pacotes: 0, canceladas: 0, reembolsos: 0, recusadas: 0 }, por_plano: [], por_forma: [], por_produto: [], teste_cobrancas: 0,
  });
  it("sem dados: diz que não há dados (nada de zero enganoso)", () => {
    expect(fraseDoDia(null).tom).toBe("vazio");
    expect(fraseDoDia({ ...resumo(), tem_dados: false }).titulo).toMatch(/Ainda não há dados/);
  });
  it("webhook parado não parece 'tudo em dia'", () => {
    const f = fraseDoDia({ ...resumo(), ultimo_aviso: new Date(Date.now() - 5 * 86_400_000).toISOString() });
    expect(f.tom).toBe("warn");
    expect(f.texto).toMatch(/não manda aviso há 5 dias/);
  });
  it("tudo em dia / atrasados com o valor", () => {
    expect(fraseDoDia(resumo()).titulo).toBe("Sim, está tudo em dia.");
    const f = fraseDoDia(resumo({ atrasados: 2, suspensos: 1 }, 59.7));
    expect(f.titulo).toBe("Quase: 3 pessoas estão com pagamento atrasado.");
    expect(f.texto).toContain("R$ 59,70");
  });
});

describe("inadimplentes", () => {
  it("quem entra na lista", () => {
    expect(ehInadimplente(pessoa())).toBe(true);
    expect(ehInadimplente(pessoa({ situacao: "suspenso" }))).toBe(true);
    expect(ehInadimplente(pessoa({ situacao: "vencido" }))).toBe(true);
    expect(ehInadimplente(pessoa({ situacao: "vencido", origem_acesso: "sem_registro" }))).toBe(false);
    expect(ehInadimplente(pessoa({ situacao: "em_dia" }))).toBe(false);
  });
  it("fatura aberta primeiro; sem ela, o checkout de renovação do plano (nunca inventa valor)", () => {
    expect(linkParaPagar(pessoa({ pend_link: "https://www.asaas.com/i/abc" }))).toEqual({ url: "https://www.asaas.com/i/abc", tipo: "fatura" });
    expect(linkParaPagar(pessoa()).url).toBe("https://app.kawaipay.com/checkout/10609?price=c9346b4c-05d2-4de4-bf26-16863c42d1d9");
    expect(quantoDeve(pessoa({ pend_valor: 49.9, pend_moeda: "BRL" }))).toEqual({ valor: 49.9, moeda: "BRL", estimado: false });
    expect(quantoDeve(pessoa())).toEqual({ valor: 19.9, moeda: "BRL", estimado: true });
  });
  it("texto pronto e link do WhatsApp (nada é enviado sozinho)", () => {
    const t = textoCobranca(pessoa({ pend_link: "https://www.asaas.com/i/abc", pend_valor: 19.9, pend_moeda: "BRL" }), "whatsapp");
    expect(t).toContain("Olá, Maria!");
    expect(t).toContain("R$ 19,90");
    expect(t).toContain("https://www.asaas.com/i/abc");
    expect(linkWhatsapp("(11) 90000-0000", "oi")).toBe("https://wa.me/5511900000000?text=oi");
    expect(linkWhatsapp("", "oi")).toBeNull();
    // Estrangeiro: nunca ganha 55; sem código do país, não abre.
    expect(linkWhatsapp("2025550123", "oi", false)).toBeNull();
    expect(linkWhatsapp("12025550123", "oi", false)).toBe("https://wa.me/12025550123?text=oi");
    expect(textoCobranca(pessoa({ nome: null }), "email")).toMatch(/^Olá!/);
  });
});

describe("uso", () => {
  const agora = new Date("2026-12-27T15:00:00Z");
  it("faixas de risco", () => {
    expect(faixaDeUso(pessoa(), agora)).toBe("usa");
    expect(faixaDeUso(pessoa({ ultimo_uso: "2026-12-18T12:00:00Z" }), agora)).toBe("sumiu_7");
    expect(faixaDeUso(pessoa({ ultimo_uso: "2026-12-10T12:00:00Z" }), agora)).toBe("sumiu_14");
    expect(faixaDeUso(pessoa({ ultimo_uso: "2026-11-01T12:00:00Z" }), agora)).toBe("sumiu_30");
    expect(faixaDeUso(pessoa({ ultimo_uso: null }), agora)).toBe("nunca");
    expect(faixaDeUso(pessoa({ usou_depois_da_compra: false }), agora)).toBe("nunca");
  });
});

describe("CSV", () => {
  it("ponto e vírgula, vírgula decimal, BOM e proteção contra fórmula", () => {
    const c: Cobranca = {
      id: 1, pedido: "KP1", email: "a@exemplo.com", nome: "=HYPERLINK(\"x\")", telefone: null, produto_nome: null, produto_sku: null, plano: "br_mensal",
      periodo_meses: 1, tipo: "primeira", status: "paga", situacao_assinatura: null, valor: 19.9, moeda: "BRL", forma: "pix", adquirente: null, parcelas: null,
      criada_em: "2026-12-27T15:00:00Z", vence_em: null, paga_em: "2026-12-27T15:00:00Z", devolvida_em: null, proxima_cobranca: null, motivo_recusa: null,
      link_pagamento: null, itens: [], utm: { source: "FB" }, origem: "webhook",
    };
    const csv = csvDasFaturas([c]);
    expect(csv.startsWith("﻿")).toBe(true);
    const linha = csv.split("\r\n")[1];
    expect(linha).toContain(";19,90;");
    expect(linha).toContain("Pix");
    expect(linha).toContain(`"'=HYPERLINK(""x"")"`);
  });
});
