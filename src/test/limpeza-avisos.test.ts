import { describe, expect, it } from "vitest";
import { IDIOMAS_EMAIL, MODELOS, MARCA, montarEmail, padrao, AUTOMATICO_PADRAO } from "../../supabase/functions/_shared/email/modelos";
import { formatarData, formatarValor, linkRenovar, mesesDoPlano, moedaDe, resumoPagamento } from "../../supabase/functions/_shared/email/renovar";
import { chaveDoAviso, etapaDoAviso, extrasDoAviso, idiomaDoCliente, mandarAvisosExclusao } from "../../supabase/functions/_shared/email/avisos";
import { pagamentoDoAviso } from "../../supabase/functions/_shared/email/idioma";
import { chaveDoEmail, extrasDaVenda, modeloDaVenda } from "../../supabase/functions/purchase-webhook/email-venda";
import { cancelarAvisosPendentes, processarFila, type ConfigEmail } from "../../supabase/functions/_shared/email/fila";
import { exemploDados } from "../components/admin/email-exemplo";

const DIA = 86_400_000;

describe("link de renovar (checkout certo por plano/idioma/moeda)", () => {
  it("BR: um produto por plano (10889 mensal, 10609 trimestral, 10897 semestral, 10898 anual)", () => {
    expect(linkRenovar("KS10874", "br_mensal", "pt-BR")).toBe("https://app.kawaipay.com/checkout/10889?price=0bc546b8-a182-48ba-a674-35124405f880");
    expect(linkRenovar("KS10594", "br_3m", "pt-BR")).toBe("https://app.kawaipay.com/checkout/10609?price=41d9bf29-42ec-40ec-8a51-4585110fbe81");
    expect(linkRenovar("KS10594", "br_6m", "pt-BR")).toBe("https://app.kawaipay.com/checkout/10897?price=ef111984-e9de-45a2-99d5-7a39b191afeb");
    expect(linkRenovar("KS10597", "br_12m", "pt-BR")).toBe("https://app.kawaipay.com/checkout/10898?price=57557ea9-7306-4d4c-847e-8bd232f81688");
    // SKU do produto antigo de 1 mês com plano mensal → produto mensal novo
    expect(linkRenovar("KS10594", "br_mensal", "pt-BR")).toContain("/10889?");
  });
  it("gringa: produto do SKU (moeda da pessoa), senão o do idioma", () => {
    expect(linkRenovar("KS10835", "intl_3m", "en")).toBe("https://app.kawaipay.com/checkout/10850?price=b6d6bdac-7c48-40d3-8654-670cdd69e45d");
    expect(linkRenovar("KS10841", "intl_12m", "fr")).toContain("/10856?price=f96171ef");
    expect(linkRenovar(null, "intl_mensal", "de")).toContain("/10855?price=a7e31f93");
    expect(linkRenovar(null, "intl_6m", "es")).toContain("/10852?");
    expect(linkRenovar("KS10838", "intl_6m", "es")).toContain("/10853?");
    expect(linkRenovar(null, "desconhecido", "it")).toBe("https://app.kawaipay.com/checkout/10857");
  });
  it("moeda e meses", () => {
    expect(moedaDe("KS10835", "intl_mensal", "en")).toBe("GBP");
    expect(moedaDe("KS10834", "intl_mensal", "en")).toBe("USD");
    expect(moedaDe(null, "intl_mensal", "it")).toBe("EUR");
    expect(moedaDe(null, "br_3m", "pt-BR")).toBe("BRL");
    expect([mesesDoPlano("br_mensal"), mesesDoPlano("intl_3m"), mesesDoPlano("6 Meses"), mesesDoPlano("Anual"), mesesDoPlano("intl_12m"), mesesDoPlano("manual")]).toEqual([1, 3, 6, 12, 12, null]);
  });
});

describe("formatos por idioma", () => {
  it("datas no formato do idioma, no dia de Brasília", () => {
    expect(formatarData("2027-12-12", "pt-BR")).toBe("12 de dezembro de 2027");
    expect(formatarData("2027-12-12", "en")).toBe("December 12, 2027");
    expect(formatarData("2027-12-12", "de")).toBe("12. Dezember 2027");
    expect(formatarData("2027-12-12", "fr")).toBe("12 décembre 2027");
    // 02:00 UTC do dia 13 ainda é dia 12 em Brasília
    expect(formatarData("2027-12-13T02:00:00Z", "pt-BR")).toBe("12 de dezembro de 2027");
    expect(formatarData(null, "pt-BR")).toBe("");
  });
  it("valores com moeda", () => {
    expect(formatarValor(159.9, "BRL", "pt-BR").replace(/\s/g, " ")).toBe("R$ 159,90");
    expect(formatarValor(12, "USD", "en")).toBe("$12.00");
    expect(formatarValor(108, "EUR", "de").replace(/\s/g, " ")).toBe("108,00 €");
    expect(formatarValor(0, "EUR", "de")).toBe("");
    expect(formatarValor(undefined, "EUR", "de")).toBe("");
  });
  it("quadro do pagamento só com as linhas que têm dado", () => {
    expect(resumoPagamento({ meses: 3, valor: 49.9, moeda: "BRL", pagoEm: "2026-12-24T15:00:00Z", validoAte: "2027-03-24" }, "pt-BR").map((l) => l[0]))
      .toEqual(["Plano", "Valor pago", "Data do pagamento", "Acesso válido até"]);
    expect(resumoPagamento({ meses: null, valor: null, validoAte: "2027-03-24" }, "it")).toEqual([["Accesso valido fino al", "24 marzo 2027"]]);
  });
});

describe("modelos novos nos 7 idiomas", () => {
  it("todos os modelos têm texto em todos os idiomas, com a marca e sem o número do WhatsApp escrito", () => {
    for (const m of MODELOS) for (const l of IDIOMAS_EMAIL) {
      const t = padrao(m, l);
      expect(t.assunto && t.texto && t.botao, `${m} ${l}`).toBeTruthy();
      const e = montarEmail({ ...t, ...exemploDados(m, l) }, l, { nome: "Ana", email: "ana@exemplo.com" });
      expect(e.html).toContain(MARCA[l]);
      expect(e.html).toContain("https://wa.me/5521988763326");
      expect(e.texto.replace("https://wa.me/5521988763326", "")).not.toMatch(/5521988763326|98876-?3326/);
      expect(e.html).not.toMatch(/\{(valido_ate|data_exclusao|plano|valor|data_pagamento|marca|email|saudacao)\}/);
      expect(e.assunto).not.toContain("{");
    }
  });
  it("avisos de exclusão: botão Renovar leva ao checkout da pessoa e mostram as datas", () => {
    const p = { email: "ana@exemplo.com", plan: "intl_12m", sku: "KS10841", expires_at: "2027-12-12T15:00:00Z", prazo: "2028-01-11T15:00:00Z", idioma: "fr" };
    const e = montarEmail({ ...padrao("aviso_exclusao_15", "fr"), ...extrasDoAviso(p, "fr") }, "fr", { email: p.email });
    expect(e.html).toContain('href="https://app.kawaipay.com/checkout/10856?price=f96171ef-cbb3-46f6-b339-bf694f584319"');
    expect(e.texto).toContain("12 décembre 2027");
    expect(e.texto).toContain("11 janvier 2028");
    expect(e.assunto).toBe("Votre accès à Outils du Chrétien sera supprimé dans 15 jours");
    const um = montarEmail({ ...padrao("aviso_exclusao_1", "pt-BR"), ...extrasDoAviso({ ...p, sku: "KS10874", plan: "br_mensal" }, "pt-BR") }, "pt-BR", { email: p.email });
    expect(um.texto).toContain("Amanhã a sua conta será completamente excluída e você perderá tudo o que deixou salvo no aplicativo.");
    expect(um.html).toContain("checkout/10889?price=");
  });
  it("link próprio só https (nada de javascript:)", () => {
    const e = montarEmail({ ...padrao("suspensa", "en"), link: "javascript:alert(1)" }, "en", { email: "a@b.com" });
    expect(e.html).not.toContain("javascript:");
    expect(e.html).toContain("https://app.ferramentadocristao.com");
  });
  it("padrões: suspensa e reativada ligadas, atrasada e avisos desligados", () => {
    expect(AUTOMATICO_PADRAO.suspensa).toBe(true);
    expect(AUTOMATICO_PADRAO.reativada).toBe(true);
    expect(AUTOMATICO_PADRAO.atrasada).toBe(false);
    expect(AUTOMATICO_PADRAO.aviso_exclusao_15).toBe(false);
  });
});

describe("qual aviso sai em cada dia", () => {
  const prazo = new Date("2028-01-12T12:00:00Z");
  const dia = (n: number) => new Date(prazo.getTime() - n * DIA);
  it("15 dias antes (dia 15 após vencer), 7 (dia 23) e 1 (dia 29)", () => {
    expect(etapaDoAviso(prazo, dia(15))).toBe(15);
    expect(etapaDoAviso(prazo, dia(10))).toBe(15);
    expect(etapaDoAviso(prazo, dia(7))).toBe(7);
    expect(etapaDoAviso(prazo, dia(2))).toBe(7);
    expect(etapaDoAviso(prazo, dia(1))).toBe(1);
    expect(etapaDoAviso(prazo, dia(0.2))).toBe(1);
    expect(etapaDoAviso(prazo, dia(16))).toBeNull();
    // prazo passou sem o aviso final ter saído: sai o de 1 dia (a exclusão espera)
    expect(etapaDoAviso(prazo, dia(-1))).toBe(1);
  });
  it("chave única por etapa e por vencimento; idioma do cliente", () => {
    expect(chaveDoAviso(15, { email: "Ana@X.com", expires_at: "2027-12-12T15:00:00Z" })).toBe("exclusao:15:ana@x.com:2027-12-12");
    expect(idiomaDoCliente({ idioma: "de", plan: "intl_mensal" })).toBe("de");
    expect(idiomaDoCliente({ idioma: "pt_BR", plan: null })).toBe("pt-BR");
    expect(idiomaDoCliente({ idioma: null, plan: "br_3m" })).toBe("pt-BR");
    expect(idiomaDoCliente({ idioma: null, plan: "intl_3m" })).toBe("en");
  });
});

// Banco falso mínimo: fila, eventos, cadastro e a RPC da lista de avisos.
type Linha = Record<string, unknown>;
function banco(pendentes: Linha[], acessos: Linha[], ligada = true) {
  const t: Record<string, Linha[]> = {
    email_envios: [], email_eventos: [], email_modelos: [], email_automaticos: [], approved_emails: acessos,
    limpeza_config: [{ id: 1, apagar_ligado: ligada, avisos_ligados: ligada, dias: 30 }],
  };
  let seq = 1;
  const q = (tab: string) => {
    const f: ((l: Linha) => boolean)[] = [];
    let op = "select"; let val: Linha | null = null; let contar = false;
    const o = {
      select(_c?: string, opt?: { count?: string }) { if (op === "select") contar = !!opt?.count; return o; },
      insert(v: Linha) { op = "insert"; val = v; return o; },
      update(v: Linha) { op = "update"; val = v; return o; },
      eq(k: string, v: unknown) { f.push((l) => l[k] === v); return o; },
      in(k: string, vs: unknown[]) { f.push((l) => vs.includes(l[k])); return o; },
      gte(k: string, v: string) { f.push((l) => typeof l[k] === "string" && (l[k] as string) >= v); return o; },
      order() { return o; }, limit() { return o; },
      async maybeSingle() { const r = await o.exec(); return { data: (r.data as Linha[])?.[0] ?? null, error: r.error }; },
      async single() { const r = await o.exec(); return { data: (r.data as Linha[])?.[0] ?? null, error: r.error }; },
      then(res: (v: unknown) => void, rej: (e: unknown) => void) { return o.exec().then(res, rej); },
      async exec(): Promise<{ data: unknown; error: { code: string } | null; count?: number }> {
        const rows = t[tab];
        if (op === "insert") {
          if (tab === "email_envios" && val!.chave && rows.some((l) => l.chave === val!.chave)) return { data: null, error: { code: "23505" } };
          const n = { id: seq++, tentativas: 0, criado_em: new Date().toISOString(), ...val }; rows.push(n); return { data: [n], error: null };
        }
        const a = rows.filter((l) => f.every((x) => x(l)));
        if (op === "update") { a.forEach((l) => Object.assign(l, val)); return { data: a, error: null }; }
        return { data: a, error: null, count: contar ? a.length : undefined };
      },
    };
    return o;
  };
  return {
    t, from: q,
    async rpc(nome: string, args: { _ids: number[] | null }) {
      if (nome === "limpeza_avisos_pendentes") return { data: pendentes, error: null };
      const l = t.email_envios.filter((e) => e.status === "na_fila" && (!args._ids || args._ids.includes(e.id as number)));
      l.forEach((e) => { e.status = "enviando"; e.tentativas = (e.tentativas as number) + 1; });
      return { data: l, error: null };
    },
  };
}
const cfg: ConfigEmail = { apiKey: "re_teste", de: "FC <noreply@x.com>", responderPara: "s@x.com", appUrl: "https://app.ferramentadocristao.com", whatsapp: "https://wa.me/5521988763326" };
const okResend = (async () => new Response(JSON.stringify({ id: "re-1" }), { status: 200 })) as unknown as typeof fetch;

describe("envio dos avisos (agendador)", () => {
  // Relativo a agora: a fila grava criado_em com a hora real (aviso velho na fila é cancelado).
  const agora = new Date();
  const iso = (dias: number) => new Date(agora.getTime() + dias * DIA).toISOString();
  const p = { email: "ana@x.com", plan: "intl_12m", sku: "KS10841", expires_at: iso(-15.5), prazo: iso(14.5), idioma: "fr" };
  it("põe o aviso de 15 dias uma vez só (rodar de novo não repete)", async () => {
    const sb = banco([p], [{ email: "ana@x.com", expires_at: p.expires_at }]);
    const r1 = await mandarAvisosExclusao(sb, { ...cfg, apiKey: null }, agora);
    const r2 = await mandarAvisosExclusao(sb, { ...cfg, apiKey: null }, agora);
    expect(r1.enfileirados).toBe(1);
    expect(r2).toMatchObject({ enfileirados: 0, repetidos: 1 });
    const e = sb.t.email_envios[0];
    expect(e).toMatchObject({ tipo: "aviso_exclusao_15", origem: "automatico", idioma: "fr", chave: chaveDoAviso(15, p) });
    expect((e.conteudo as { link: string }).link).toContain("10856?price=");
  });
  it("quem renovou sai da fila: na hora do envio o aviso é cancelado", async () => {
    const sb = banco([p], [{ email: "ana@x.com", expires_at: p.expires_at }]);
    await mandarAvisosExclusao(sb, { ...cfg, apiKey: null }, agora);
    (sb.t.approved_emails[0] as Linha).expires_at = iso(365); // renovou
    const r = await processarFila(sb, cfg, { f: okResend, agora });
    expect(r).toMatchObject({ enviados: 0, cancelados: 1 });
    expect(sb.t.email_envios[0].status).toBe("cancelado");
    expect(sb.t.email_eventos.some((v) => v.tipo === "cancelado")).toBe(true);
  });
  it("sem renovar, o aviso sai", async () => {
    const sb = banco([p], [{ email: "ana@x.com", expires_at: p.expires_at }]);
    const r = await mandarAvisosExclusao(sb, cfg, agora, okResend);
    expect(r.enviados).toBe(1);
  });
  it("limpeza desligada ou aviso velho na fila (mais de 3 dias): não sai", async () => {
    const sb = banco([p], [{ email: "ana@x.com", expires_at: p.expires_at }], false);
    await mandarAvisosExclusao(sb, { ...cfg, apiKey: null }, agora);
    expect((await processarFila(sb, cfg, { f: okResend, agora })).cancelados).toBe(1);
    const sb2 = banco([p], [{ email: "ana@x.com", expires_at: p.expires_at }]);
    await mandarAvisosExclusao(sb2, { ...cfg, apiKey: null }, agora);
    sb2.t.email_envios[0].criado_em = new Date(agora.getTime() - 4 * DIA).toISOString();
    expect((await processarFila(sb2, cfg, { f: okResend, agora })).cancelados).toBe(1);
  });
  it("pagamento cancela os avisos que estavam na fila", async () => {
    const sb = banco([p], [{ email: "ana@x.com", expires_at: p.expires_at }]);
    await mandarAvisosExclusao(sb, { ...cfg, apiKey: null }, agora);
    expect(await cancelarAvisosPendentes(sb, "Ana@x.com")).toBe(1);
    expect(sb.t.email_envios[0].status).toBe("cancelado");
  });
});

describe("e-mails da assinatura (webhook)", () => {
  const planos = [{ sku: "KS10594", plan_name: "br_3m", months: 3, principal: true }] as never;
  it("escolhe suspensa, reativada, atrasada", () => {
    expect(modeloDaVenda({ acao: "suspender", evento: "assinatura_suspensa" }, planos, { mudouAcesso: true })).toBe("suspensa");
    expect(modeloDaVenda({ acao: "suspender", evento: "assinatura_suspensa" }, planos, { mudouAcesso: false })).toBeNull();
    expect(modeloDaVenda({ acao: "reativar", evento: "assinatura_reativada" }, planos, { mudouAcesso: true })).toBe("reativada");
    expect(modeloDaVenda({ acao: "reativar", evento: "assinatura_reativada" }, planos, {})).toBeNull();
    expect(modeloDaVenda({ acao: "liberar", evento: "assinatura_renovada" }, planos, { statusAntes: "suspensa" })).toBe("reativada");
    expect(modeloDaVenda({ acao: "liberar", evento: "assinatura_renovada" }, planos, { statusAntes: "ativa" })).toBe("renovacao");
    expect(modeloDaVenda({ acao: "manter", evento: "assinatura_atrasada" }, planos)).toBe("atrasada");
  });
  it("reativada e a renovação que chega junto têm a mesma chave (um e-mail só)", () => {
    const periodo = { meses: 3, validoAte: null, assinaturaId: "sub-1", renovacaoNumero: 2, pedidoId: "p1" };
    const hoje = new Date("2026-12-24T15:00:00Z");
    expect(chaveDoEmail("reativada", { evento: "assinatura_reativada", periodo, email: "a@b.com" }, hoje))
      .toBe(chaveDoEmail("reativada", { evento: "assinatura_renovada", periodo: { ...periodo, pedidoId: "p2" }, email: "a@b.com" }, hoje));
  });
  it("renovação leva plano, valor pago, data e validade; suspensa leva o link de pagamento", () => {
    const raw = { events: [{ event_key: "assinatura_renovada", data: { amount: 49.9, event_time: "2026-12-24T15:00:00.000Z" } }] };
    expect(pagamentoDoAviso(raw)).toEqual({ valor: 49.9, pagoEm: "2026-12-24T15:00:00.000Z" });
    const periodo = { meses: 3, validoAte: "2027-03-24", assinaturaId: "s", renovacaoNumero: 1, pedidoId: "p" };
    const ex = extrasDaVenda("renovacao", { periodo }, raw, planos, { expiresAt: "2027-03-25T02:59:59Z" }, "pt-BR", new Date("2026-12-24T16:00:00Z"));
    expect(ex.resumo).toEqual([
      ["Plano", "Trimestral (3 meses)"], ["Valor pago", "R$ 49,90"], ["Data do pagamento", "24 de dezembro de 2026"], ["Acesso válido até", "24 de março de 2027"],
    ]);
    const html = montarEmail({ ...padrao("renovacao", "pt-BR"), ...ex }, "pt-BR", { email: "a@b.com" }).html;
    expect(html).toContain("Valor pago");
    expect(html).toContain("24 de março de 2027");
  });
  it("suspensa/atrasada: botão na fatura aberta (payment_url); sem ela, WhatsApp; nunca o checkout", () => {
    const periodo = { meses: 3, validoAte: "2026-12-21", assinaturaId: "s", renovacaoNumero: 1, pedidoId: "p" };
    const aviso = (evento: string, payment_url: string) => ({ events: [{ event_key: evento, data: { payment_url, due_date: "2026-12-21", pix_qr_code: "" } }] });
    for (const m of ["suspensa", "atrasada"] as const) {
      const ev = `assinatura_${m}`;
      expect(extrasDaVenda(m, { periodo }, aviso(ev, "https://www.asaas.com/i/abc123"), planos, {}, "pt-BR").link).toBe("https://www.asaas.com/i/abc123");
      expect(extrasDaVenda(m, { periodo }, aviso(ev, ""), planos, {}, "pt-BR", new Date(), "https://wa.me/5500000000000").link).toBe("https://wa.me/5500000000000");
      expect(extrasDaVenda(m, { periodo }, aviso(ev, ""), planos, {}, "en").link).toMatch(/^https:\/\/wa\.me\//);
      // Link que não é https não vai no botão.
      expect(extrasDaVenda(m, { periodo }, aviso(ev, "javascript:alert(1)"), planos, {}, "pt-BR").link).toMatch(/^https:\/\/wa\.me\//);
      expect(extrasDaVenda(m, { periodo }, aviso(ev, ""), planos, {}, "pt-BR").link).not.toContain("kawaipay.com/checkout");
      expect(exemploDados(m, "pt-BR").link).not.toContain("kawaipay.com/checkout");
    }
  });
  it("renovação do Asaas (compra_aprovada do pedido da renovação) é renovação, não boas-vindas", () => {
    const renov = { acao: "liberar" as const, evento: "compra_aprovada", periodo: { renovacao: true } };
    expect(modeloDaVenda(renov, planos, { statusAntes: "ativa", existia: true })).toBe("renovacao");
    expect(modeloDaVenda(renov, planos, { statusAntes: "suspensa", existia: true })).toBe("reativada");
    // Sem cadastro aqui: boas-vindas.
    expect(modeloDaVenda(renov, planos, { statusAntes: null, existia: false })).toBe("boas_vindas");
    // 1ª compra continua boas-vindas.
    expect(modeloDaVenda({ acao: "liberar", evento: "compra_aprovada", periodo: { renovacao: false } }, planos, { existia: true })).toBe("boas_vindas");
  });
  it("validade já passada não aparece como 'válido até'", () => {
    const periodo = { meses: 1, validoAte: "2026-12-01", assinaturaId: "s", renovacaoNumero: 1, pedidoId: "p" };
    const ex = extrasDaVenda("reativada", { periodo }, {}, planos, { expiresAt: "2026-12-01T03:00:00Z" }, "en", new Date("2026-12-24T16:00:00Z"));
    expect(ex.resumo?.some(([k]) => k === "Access valid until")).toBe(false);
  });
});
