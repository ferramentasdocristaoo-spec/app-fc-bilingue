import { describe, expect, it } from "vitest";
import {
  custoIa, diasSeguidos, duracao, horarioPreferido, idiomaDoCliente, intensidade, linhaDoTempo, linkDePagamento, mensagemPronta, nomeAparelho,
  nomeCapitulo, saudeDoCliente, type Consumo,
} from "@/components/admin/receita/receita-consumo";
import type { Assinante, Cobranca } from "@/components/admin/receita/receita-util";

// Pessoas e números fictícios (exemplo).
const AGORA = new Date("2026-12-28T15:00:00-03:00");
const iso = (dias: number) => new Date(AGORA.getTime() - dias * 86_400_000).toISOString();

const base: Assinante = {
  email: "ana.exemplo@exemplo.com", plano: "br_mensal", sku: "KS10594", expires_at: iso(-20), bloqueado: false, assinatura_status: null,
  desde: iso(40), idiomas_liberados: false, idiomas_extras: [], teste: false, origem_acesso: "pago", situacao: "em_dia", nome: "Ana Exemplo",
  telefone: "11 98888-7777", ultimo_valor: 19.9, ultima_moeda: "BRL", ultimo_periodo: 1, ultima_forma: "card", ultima_paga_em: iso(10),
  pagas: 2, pend_valor: null, pend_moeda: null, pend_vence: null, pend_link: null, pend_situacao: null, dias_atraso: null,
  primeira_paga_em: iso(40), ultimo_uso: iso(1), usos_30d: 12, dias_ativos_30d: 6, usou_depois_da_compra: true,
};
const cob = (x: Partial<Cobranca>): Cobranca => ({
  id: 1, pedido: "KP1", email: base.email, nome: "Ana Exemplo", telefone: null, produto_nome: "FC", produto_sku: "KS10594", plano: "br_mensal",
  periodo_meses: 1, tipo: "primeira", status: "paga", situacao_assinatura: null, valor: 19.9, moeda: "BRL", forma: "card", adquirente: null,
  parcelas: null, criada_em: iso(40), vence_em: null, paga_em: iso(40), devolvida_em: null, proxima_cobranca: null, motivo_recusa: null,
  link_pagamento: null, itens: [], utm: {}, origem: "webhook", ...x,
});

describe("saúde do cliente (uma frase)", () => {
  it("em dia e usando", () => expect(saudeDoCliente(base, [], AGORA).tipo).toBe("usando"));
  it("em dia mas parou (7+ dias sem entrar)", () => {
    const s = saudeDoCliente({ ...base, ultimo_uso: iso(9) }, [], AGORA);
    expect(s.tipo).toBe("parou");
    expect(s.titulo).toContain("9 dias");
  });
  it("pagou e nunca entrou", () => {
    expect(saudeDoCliente({ ...base, ultimo_uso: null }, [], AGORA).tipo).toBe("nunca_entrou");
    expect(saudeDoCliente({ ...base, usou_depois_da_compra: false }, [], AGORA).tipo).toBe("nunca_entrou");
  });
  it("atrasado mostra quanto falta", () => {
    const s = saudeDoCliente({ ...base, situacao: "atrasado", pend_valor: 19.9, pend_moeda: "BRL", dias_atraso: 3 }, [], AGORA);
    expect(s.tipo).toBe("atrasado");
    expect(s.titulo).toBe("Atrasado há 3 dias.");
    expect(s.texto).toContain("R$ 19,90");
  });
  it("sem acesso mas tentou pagar = não concluiu", () => {
    expect(saudeDoCliente(null, [cob({ status: "recusada", paga_em: null })], AGORA).tipo).toBe("nao_pagou");
  });
});

describe("consumo", () => {
  it("dias seguidos: atual termina hoje ou ontem; recorde", () => {
    expect(diasSeguidos(["2026-12-20", "2026-12-21", "2026-12-22", "2026-12-26", "2026-12-27"], "2026-12-28")).toEqual({ atual: 2, melhor: 3 });
    expect(diasSeguidos(["2026-12-20"], "2026-12-28")).toEqual({ atual: 0, melhor: 1 });
    expect(diasSeguidos([], "2026-12-28")).toEqual({ atual: 0, melhor: 0 });
    // Virada de mês.
    expect(diasSeguidos(["2026-11-30", "2026-12-01"], "2026-12-01")).toEqual({ atual: 2, melhor: 2 });
  });
  it("horário preferido: faixa com mais uso e o pico; pouco dado = null", () => {
    expect(horarioPreferido([{ h: 21, n: 5 }, { h: 22, n: 2 }, { h: 8, n: 3 }])).toBe("Noite, perto das 21h");
    expect(horarioPreferido([{ h: 8, n: 2 }])).toBeNull();
    expect(horarioPreferido([{ h: 2, n: 4 }])).toBe("Madrugada, perto das 2h");
  });
  it("duração aproximada", () => {
    expect(duracao(0)).toBe("0 min");
    expect(duracao(20)).toBe("menos de 1 min");
    expect(duracao(720)).toBe("12 min");
    expect(duracao(7800)).toBe("2h10");
    expect(duracao(3600)).toBe("1h");
  });
  it("intensidade do calendário", () => {
    expect(intensidade(0, 10)).toBe(0);
    expect(intensidade(1, 10)).toBe(1);
    expect(intensidade(5, 10)).toBe(2);
    expect(intensidade(10, 10)).toBe(3);
    expect(intensidade(1, 1)).toBe(1);
  });
  it("capítulo da Jornada em português", () => {
    expect(nomeCapitulo("genesis:5")).toBe("Gênesis 5");
    expect(nomeCapitulo("1-chronicles:12")).toBe("1 Crônicas 12");
    expect(nomeCapitulo("livro-novo:3")).toBe("Livro novo 3");
    expect(nomeCapitulo("qualquer coisa")).toBe("—");
  });
  it("custo de IA só conta o que foi gerado (cache não custa), em dólar", () => {
    const feitos = [
      { acao: "esboco_montado", total: 5, d30: 3, ia_geradas: 4, ia_geradas_30: 2, primeira: iso(30), ultima: iso(1) },
      { acao: "versiculo_analisado", total: 2, d30: 2, ia_geradas: 1, ia_geradas_30: 1, primeira: iso(10), ultima: iso(2) },
      { acao: "pdf_gerado", total: 9, d30: 9, ia_geradas: 0, ia_geradas_30: 0, primeira: iso(10), ultima: iso(2) },
    ];
    expect(custoIa(feitos, "30").geracoes).toBe(3);
    expect(custoIa(feitos, "30").usd).toBeCloseTo(2 * 0.0042 + 0.0018, 6);
    expect(custoIa(feitos, "tudo").geracoes).toBe(5);
  });
  it("aparelho em português", () => {
    expect(nomeAparelho({ aparelho: "celular", sistema: "android", instalado: true })).toBe("Celular · Android · app instalado");
    expect(nomeAparelho({ aparelho: "computador", sistema: "windows", instalado: false })).toBe("Computador · Windows · pelo navegador");
  });
});

describe("ações da ficha", () => {
  it("WhatsApp: texto pela saúde, abre wa.me (nada é enviado sozinho)", () => {
    const m = mensagemPronta({ ...base, ultimo_uso: null }, "nunca_entrou", "Ana Exemplo", "11 98888-7777");
    expect(m.texto).toContain("Olá, Ana!");
    expect(m.texto).toContain("ainda não entrou");
    expect(m.link).toMatch(/^https:\/\/wa\.me\/5511988887777\?text=/);
    expect(mensagemPronta(base, "usando", null, null).link).toBeNull();
    // Sem assinatura e sem moeda (pode ser estrangeiro): não põe 55, fica só o "copiar".
    expect(mensagemPronta(null, "nao_pagou", "Joe", "2125551234").link).toBeNull();
    expect(mensagemPronta(null, "nao_pagou", "Joe", "2125551234", [{ moeda: "USD" }]).link).toBeNull();
    expect(mensagemPronta(null, "nao_pagou", "Ana", "11988887777", [{ moeda: "BRL" }]).link).toMatch(/wa\.me\/5511/);
  });
  it("link de pagamento só quando há fatura aberta ou atraso", () => {
    expect(linkDePagamento(base)).toBeNull();
    expect(linkDePagamento({ ...base, pend_link: "https://www.asaas.com/i/abc" })).toBe("https://www.asaas.com/i/abc");
    expect(linkDePagamento({ ...base, situacao: "atrasado" })).toMatch(/^https:\/\//);
    expect(linkDePagamento(null)).toBeNull();
  });
  it("bandeira e idioma", () => {
    expect(idiomaDoCliente(base)).toEqual({ bandeira: "🇧🇷", nome: "Português (Brasil)" });
    expect(idiomaDoCliente({ plano: "intl_mensal", sku: "KS10841", ultima_moeda: "EUR" })).toEqual({ bandeira: "🇫🇷", nome: "Francês" });
  });
});

describe("linha do tempo", () => {
  const consumo: Consumo = {
    email: base.email, hoje: "2026-12-28", contando_desde: iso(5), aberturas_desde: iso(300), primeiro_acesso: iso(39),
    ferramentas: { "30": [], "90": [], tudo: [] },
    feitos: [{ acao: "pdf_gerado", total: 1, d30: 1, ia_geradas: 0, ia_geradas_30: 0, primeira: iso(3), ultima: iso(3) }],
    ultimo_capitulo: { capitulo: "genesis:5", em: iso(2) }, dias: [], dias_ativos: [], horas: [], sessoes: { d30: 0, seg_30: 0, total: 0 }, aparelhos: [],
  };
  it("compra, e-mail entregue, primeiro acesso, marcos e próxima cobrança (a futura em cima)", () => {
    const t = linhaDoTempo({ assinante: base, cobrancas: [cob({})], emails: [{ criado_em: iso(40), tipo: "boas_vindas", status: "aberto" }] }, consumo, AGORA);
    expect(t[0]).toMatchObject({ titulo: "Próxima cobrança", futuro: true });
    const titulos = t.map((i) => i.titulo);
    expect(titulos).toEqual(expect.arrayContaining(["Comprou o plano", "E-mail de acesso", "Entrou no app pela primeira vez", "Gerou o primeiro PDF", "Concluiu Gênesis 5"]));
    expect(titulos.indexOf("Concluiu Gênesis 5")).toBeLessThan(titulos.indexOf("Comprou o plano"));
  });
  it("recusa e reembolso aparecem em vermelho", () => {
    const t = linhaDoTempo({ assinante: null, cobrancas: [cob({ status: "recusada", paga_em: null }), cob({ id: 2, status: "reembolsada", devolvida_em: iso(1) })], emails: [] }, null, AGORA);
    expect(t.filter((i) => i.tom === "bad").map((i) => i.titulo)).toEqual(expect.arrayContaining(["Cartão recusado", "Pediu reembolso"]));
  });
});
