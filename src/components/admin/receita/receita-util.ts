// Setor Receita do Admin (27/12/2026, Jafé): contas e textos puros (testados em src/test/receita-util.test.ts).
// Regras: nunca somar moedas diferentes; datas no dia de Brasília; valor = bruto (a KawaiPay não manda a taxa).
import { linkRenovar } from "../../../../supabase/functions/_shared/email/renovar";

export const FUSO = "America/Sao_Paulo";

export type Situacao = "em_dia" | "vence_logo" | "atrasado" | "suspenso" | "vencido" | "cancelado" | "bloqueado" | "vitalicio" | "teste";
export type StatusCobranca = "em_aberto" | "paga" | "vencida" | "expirada" | "recusada" | "reembolsada" | "contestada" | "regularizada" | "cancelada";

export interface Assinante {
  email: string; plano: string | null; sku: string | null; expires_at: string | null; bloqueado: boolean; assinatura_status: string | null;
  desde: string | null; idiomas_liberados: boolean; idiomas_extras: string[]; teste: boolean; origem_acesso: "pago" | "vitalicio" | "sem_registro";
  situacao: Situacao; nome: string | null; telefone: string | null; ultimo_valor: number | null; ultima_moeda: string | null;
  ultimo_periodo: number | null; ultima_forma: string | null; ultima_paga_em: string | null; pagas: number;
  pend_valor: number | null; pend_moeda: string | null; pend_vence: string | null; pend_link: string | null; pend_situacao: string | null;
  dias_atraso: number | null; primeira_paga_em: string | null; ultimo_uso: string | null; usos_30d: number; dias_ativos_30d: number;
  usou_depois_da_compra: boolean;
}

export interface Cobranca {
  id: number; pedido: string | null; email: string; nome: string | null; telefone: string | null; produto_nome: string | null; produto_sku: string | null;
  plano: string | null; periodo_meses: number | null; tipo: "primeira" | "renovacao" | "pacote" | "avulso" | "pendencia"; status: StatusCobranca;
  situacao_assinatura: string | null; valor: number | null; moeda: string | null; forma: string | null; adquirente: string | null; parcelas: number | null;
  criada_em: string; vence_em: string | null; paga_em: string | null; devolvida_em: string | null; proxima_cobranca: string | null;
  motivo_recusa: string | null; link_pagamento: string | null; itens: unknown[]; utm: Record<string, string>; origem: string; teste?: boolean;
}

export interface MoedaResumo {
  moeda: string | null; hoje: number; mes: number; mes_passado: number; mes_passado_ate_hoje: number; devolvido_mes: number; mrr: number;
  previsto_7: number; previsto_30: number; atraso_valor: number; atraso_qtd: number; serie: { dia: string; valor: number }[];
}
export interface Divisao { chave: string; moeda: string | null; qtd: number; valor: number }
export interface Resumo {
  hoje: string; tem_dados: boolean; historico_desde: string | null; ultimo_aviso: string | null; moedas: MoedaResumo[];
  assinantes: { ativos: number; em_dia: number; vence_logo: number; atrasados: number; suspensos: number; vencidos: number; cancelados: number; sem_registro: number; vitalicios: number; teste: number };
  mes: { novas: number; renovacoes: number; pacotes: number; canceladas: number; reembolsos: number; recusadas: number };
  por_plano: Divisao[]; por_forma: Divisao[]; por_produto: Divisao[]; teste_cobrancas: number;
}

// ---------- Dinheiro ----------
const SIMBOLO: Record<string, string> = { BRL: "R$", USD: "US$", EUR: "€", GBP: "£" };
export const NOME_MOEDA: Record<string, string> = { BRL: "reais", USD: "dólares", EUR: "euros", GBP: "libras" };

/** R$ 1.234,50 · US$ 12,00 · € 9,90 · £ 9,90 (sempre no jeito brasileiro de escrever números). */
export function dinheiro(valor: number | string | null | undefined, moeda: string | null | undefined): string {
  if (valor === null || valor === undefined || valor === "") return "—";
  const n = Number(valor);
  if (!Number.isFinite(n)) return "—";
  const num = n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (!moeda) return `${num} (moeda?)`;
  return `${SIMBOLO[moeda] ?? moeda} ${num}`;
}

/** Valores de várias moedas, cada um no seu lugar: real primeiro. Zeros saem (a não ser que tudo seja zero). */
export function porMoeda<T extends { moeda: string | null }>(lista: T[], campo: (x: T) => number): { moeda: string | null; valor: number }[] {
  const out = lista.map((x) => ({ moeda: x.moeda, valor: Number(campo(x)) || 0 }));
  const nz = out.filter((x) => x.valor !== 0);
  const base = nz.length ? nz : out.filter((x) => x.moeda === "BRL").slice(0, 1);
  return base.sort((a, b) => (a.moeda === "BRL" ? -1 : b.moeda === "BRL" ? 1 : String(a.moeda).localeCompare(String(b.moeda))));
}

export const textoPorMoeda = (l: { moeda: string | null; valor: number }[]) => (l.length ? l.map((x) => dinheiro(x.valor, x.moeda)).join(" · ") : "R$ 0,00");

// ---------- Datas (dia de Brasília) ----------
export function dataBr(d: string | null | undefined, comHora = false): string {
  if (!d) return "—";
  // "AAAA-MM-DD" sozinho é um dia, não um instante.
  const x = /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(`${d}T12:00:00-03:00`) : new Date(d);
  if (Number.isNaN(x.getTime())) return "—";
  return x.toLocaleString("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit", year: "numeric", ...(comHora ? { hour: "2-digit", minute: "2-digit" } : {}) });
}

export const diaBr = (d: Date = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: FUSO }).format(d);

/** Dias inteiros entre hoje (Brasília) e a data: positivo = no passado. */
export function diasDesde(d: string | null | undefined, agora: Date = new Date()): number | null {
  if (!d) return null;
  const alvo = /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : diaBr(new Date(d));
  return Math.round((Date.parse(`${diaBr(agora)}T12:00:00Z`) - Date.parse(`${alvo}T12:00:00Z`)) / 86_400_000);
}

export function haQuanto(d: string | null | undefined, agora: Date = new Date()): string {
  const n = diasDesde(d, agora);
  if (n === null) return "nunca";
  if (n <= 0) return "hoje";
  if (n === 1) return "ontem";
  return `há ${n} dias`;
}

// ---------- Rótulos em português simples ----------
export const ROTULO_STATUS: Record<StatusCobranca, string> = {
  paga: "Paga", em_aberto: "Em aberto", vencida: "Vencida", expirada: "Não paga (expirou)", recusada: "Recusada",
  reembolsada: "Reembolsada", contestada: "Contestada", regularizada: "Paga depois", cancelada: "Cancelada",
};
export const TOM_STATUS: Record<StatusCobranca, "ok" | "warn" | "bad" | ""> = {
  paga: "ok", regularizada: "ok", em_aberto: "warn", vencida: "bad", expirada: "", recusada: "bad", reembolsada: "warn", contestada: "bad", cancelada: "",
};
export const ROTULO_SITUACAO: Record<Situacao, string> = {
  em_dia: "Em dia", vence_logo: "Vence em breve", atrasado: "Atrasado", suspenso: "Suspenso", vencido: "Venceu e não renovou",
  cancelado: "Cancelado", bloqueado: "Bloqueado", vitalicio: "Sem validade", teste: "Conta de teste",
};
export const TOM_SITUACAO: Record<Situacao, "ok" | "warn" | "bad" | ""> = {
  em_dia: "ok", vence_logo: "warn", atrasado: "bad", suspenso: "bad", vencido: "warn", cancelado: "", bloqueado: "", vitalicio: "", teste: "",
};
export const ROTULO_TIPO: Record<Cobranca["tipo"], string> = {
  primeira: "1ª compra", renovacao: "Renovação", pacote: "Idioma / extra", avulso: "Outro produto", pendencia: "Mensalidade atrasada",
};

const IDIOMA: Record<string, string> = { en: "Inglês", es: "Espanhol", fr: "Francês", de: "Alemão", it: "Italiano", "pt-PT": "Português de Portugal" };

/** br_mensal → "Brasil · mensal"; intl_12m → "Internacional · 12 meses"; idioma_en → "Idioma: Inglês". */
export function nomePlano(plano: string | null | undefined, meses?: number | null): string {
  const p = String(plano ?? "");
  const periodo = (m: number | null | undefined) => (m === 1 ? "mensal" : m ? `${m} meses` : "");
  const m = p.match(/^(br|intl)_(mensal|(\d+)m)$/);
  if (m) return `${m[1] === "br" ? "Brasil" : "Internacional"} · ${periodo(m[2] === "mensal" ? 1 : Number(m[3]))}`;
  if (p === "idiomas_todos") return "Idiomas: todos os 6";
  if (p.startsWith("idioma_")) return `Idioma: ${IDIOMA[p.slice(7)] ?? p.slice(7)}`;
  if (p === "adicional_idiomas") return "Adicional de idiomas";
  if (!p) return meses ? `Plano de ${periodo(meses)}` : "Sem plano";
  if (p === "primeira" || p === "renovacao" || p === "pacote" || p === "avulso" || p === "pendencia") return ROTULO_TIPO[p as Cobranca["tipo"]];
  return p;
}

const FORMA: Record<string, string> = { card: "Cartão", credit_card: "Cartão", pix: "Pix", boleto: "Boleto", paypal: "PayPal", "?": "Não informada" };
export const nomeForma = (f: string | null | undefined) => FORMA[String(f ?? "?").toLowerCase()] ?? String(f);

/** Chave da divisão "por produto" (SKU) → nome que o dono entende. */
const PRODUTO: Record<string, string> = {
  KS10594: "Brasil (R$)", KS10595: "Brasil 3 meses (antigo)", KS10596: "Brasil 6 meses (antigo)", KS10597: "Brasil 12 meses (antigo)", KS10874: "Brasil mensal (antigo)",
  KS10834: "Inglês · dólar", KS10835: "Inglês · libra", KS10837: "Espanhol · dólar", KS10838: "Espanhol · euro", KS10839: "Português (Portugal) · euro",
  KS10840: "Alemão · euro", KS10841: "Francês · euro", KS10842: "Italiano · euro",
  KS10875: "Idiomas: todos os 6", KS10876: "Idioma: Inglês", KS10877: "Idioma: Espanhol", KS10878: "Idioma: Francês", KS10879: "Idioma: Alemão",
  KS10880: "Idioma: Italiano", KS10881: "Idioma: Português de Portugal",
};
export const nomeProduto = (k: string | null | undefined) => (k ? PRODUTO[k] ?? k : "Não informado");

// ---------- "Está tudo em dia?" ----------
export function fraseDoDia(r: Resumo | null, agora: Date = new Date()): { titulo: string; texto: string; tom: "ok" | "warn" | "bad" | "vazio" } {
  const f = fraseBase(r);
  // Webhook parado (SQL ou função com problema) não pode parecer "tudo em dia".
  const dias = r?.tem_dados ? diasDesde(r.ultimo_aviso, agora) : null;
  if (r?.tem_dados && (dias === null || dias >= 3)) {
    const aviso = dias === null ? "Nenhum aviso da KawaiPay chegou ainda pelo webhook novo." : `A KawaiPay não manda aviso há ${dias} dias: confira se o webhook está funcionando.`;
    return { tom: f.tom === "bad" ? "bad" : "warn", titulo: f.titulo, texto: `${f.texto} ${aviso}` };
  }
  return f;
}

function fraseBase(r: Resumo | null): { titulo: string; texto: string; tom: "ok" | "warn" | "bad" | "vazio" } {
  if (!r || !r.tem_dados) {
    return { tom: "vazio", titulo: "Ainda não há dados de pagamento", texto: "Os pagamentos aparecem aqui a partir da publicação do webhook novo (e da importação das vendas antigas). Nenhum número desta tela é inventado." };
  }
  const atrasados = r.assinantes.atrasados + r.assinantes.suspensos;
  const atraso = textoPorMoeda(porMoeda(r.moedas, (m) => m.atraso_valor));
  if (atrasados === 0) {
    const vencidos = r.assinantes.vencidos;
    return vencidos
      ? { tom: "ok", titulo: "Sim, ninguém está com pagamento atrasado.", texto: `${vencidos} ${vencidos === 1 ? "pessoa deixou" : "pessoas deixaram"} a assinatura vencer sem renovar (veja em Inadimplentes).` }
      : { tom: "ok", titulo: "Sim, está tudo em dia.", texto: "Ninguém com pagamento atrasado ou suspenso." };
  }
  const pessoas = `${atrasados} ${atrasados === 1 ? "pessoa está" : "pessoas estão"}`;
  return { tom: atrasados > 5 ? "bad" : "warn", titulo: `Quase: ${pessoas} com pagamento atrasado.`, texto: `Faltam ${atraso} para receber. Veja quem são em Inadimplentes.` };
}

// ---------- Inadimplentes ----------
export const ehInadimplente = (a: Assinante) =>
  a.situacao === "atrasado" || a.situacao === "suspenso" || (a.situacao === "vencido" && a.origem_acesso === "pago");

/** Quanto a pessoa deve: a fatura aberta; sem ela, o valor do último pagamento. */
export function quantoDeve(a: Assinante): { valor: number | null; moeda: string | null; estimado: boolean } {
  if (a.pend_valor != null) return { valor: Number(a.pend_valor), moeda: a.pend_moeda, estimado: false };
  return { valor: a.ultimo_valor != null ? Number(a.ultimo_valor) : null, moeda: a.ultima_moeda, estimado: true };
}

/** Link para a pessoa pagar: a fatura aberta (nunca abre 2ª assinatura); sem ela, o checkout de renovação do plano. */
export function linkParaPagar(a: Assinante): { url: string; tipo: "fatura" | "renovar" } {
  if (a.pend_link) return { url: a.pend_link, tipo: "fatura" };
  return { url: linkRenovar(a.sku, a.plano, a.plano?.startsWith("intl_") ? "en" : "pt-BR"), tipo: "renovar" };
}

const primeiroNome = (a: Assinante) => (a.nome ? a.nome.trim().split(/\s+/)[0] : "");

export function textoCobranca(a: Assinante, canal: "whatsapp" | "email"): string {
  const nome = primeiroNome(a);
  const deve = quantoDeve(a);
  const valor = deve.valor != null ? ` de ${dinheiro(deve.valor, deve.moeda)}` : "";
  const { url, tipo } = linkParaPagar(a);
  const ola = nome ? `Olá, ${nome}! ` : "Olá! ";
  const motivo = a.situacao === "vencido"
    ? `Sua assinatura do Ferramentas do Cristão venceu e ainda não foi renovada.`
    : `Notamos que a mensalidade${valor} do Ferramentas do Cristão ficou em aberto${a.situacao === "suspenso" ? " e o acesso foi pausado" : ""}.`;
  const acao = tipo === "fatura" ? `Para pagar, é só usar este link da sua fatura: ${url}` : `Para renovar, é só usar este link: ${url}`;
  if (canal === "whatsapp") return `${ola}${motivo} ${acao}\nSe já pagou, pode ignorar esta mensagem. Qualquer dúvida, é só responder aqui. Deus abençoe!`;
  return `${ola}\n\n${motivo}\n\n${acao}\n\nSe você já pagou, pode desconsiderar este e-mail. Qualquer dúvida, é só responder.\n\nDeus abençoe,\nEquipe Ferramentas do Cristão`;
}

/**
 * Link do WhatsApp com o texto pronto (abre a conversa; quem envia é o dono). Sem telefone = null.
 * Só põe o 55 em cliente do Brasil: número estrangeiro sem código do país vira null (não arrisca mandar o
 * nome e o valor para um número brasileiro qualquer — revisão de segurança 27/12).
 */
export function linkWhatsapp(telefone: string | null | undefined, texto: string, brasil = true): string | null {
  const t = String(telefone ?? "").replace(/\D/g, "");
  if (t.length < 10 || t.length > 15) return null;
  let numero: string;
  if (brasil) numero = t.length <= 11 ? `55${t}` : t;
  else if (t.length >= 11 && !t.startsWith("0")) numero = t;
  else return null;
  return `https://wa.me/${numero}?text=${encodeURIComponent(texto)}`;
}

/** Cliente do Brasil (plano br_ ou pago em real). */
export const ehBrasil = (a: Pick<Assinante, "plano" | "ultima_moeda" | "pend_moeda">) =>
  String(a.plano ?? "").startsWith("br_") || (a.pend_moeda ?? a.ultima_moeda) === "BRL";

// ---------- Uso ----------
export type FaixaUso = "usa" | "sumiu_7" | "sumiu_14" | "sumiu_30" | "nunca";
export function faixaDeUso(a: Assinante, agora: Date = new Date()): FaixaUso {
  if (!a.ultimo_uso || !a.usou_depois_da_compra) return "nunca";
  const d = diasDesde(a.ultimo_uso, agora) ?? 0;
  if (d >= 30) return "sumiu_30";
  if (d >= 14) return "sumiu_14";
  if (d >= 7) return "sumiu_7";
  return "usa";
}
export const ROTULO_FAIXA: Record<FaixaUso, string> = {
  usa: "Paga e usa", sumiu_7: "Não entra há 7 a 13 dias", sumiu_14: "Não entra há 14 a 29 dias", sumiu_30: "Não entra há 30 dias ou mais", nunca: "Nunca entrou depois de comprar",
};
export const pagaAgora = (a: Assinante) => a.origem_acesso === "pago" && (a.situacao === "em_dia" || a.situacao === "vence_logo" || a.situacao === "atrasado");

// ---------- CSV ----------
const celula = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  // Fórmula no Excel/Planilhas: prefixa (CSV injection).
  const seguro = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[";\n\r]/.test(seguro) ? `"${seguro.replace(/"/g, '""')}"` : seguro;
};

/** CSV com ponto e vírgula e vírgula decimal (abre certo no Excel em português). */
export function csvDasFaturas(linhas: Cobranca[]): string {
  const cab = ["Data (Brasília)", "Pedido", "Nome", "E-mail", "O quê", "Tipo", "Status", "Moeda", "Valor bruto", "Forma", "Adquirente", "Vence em", "Paga em", "Próxima cobrança", "Motivo da recusa", "Link de pagamento", "Origem (utm_source)", "Campanha (utm_campaign)", "Conta de teste"];
  const corpo = linhas.map((c) => [
    dataBr(c.paga_em ?? c.criada_em, true), c.pedido, c.nome, c.email, nomePlano(c.plano, c.periodo_meses) || c.produto_nome, ROTULO_TIPO[c.tipo] ?? c.tipo,
    ROTULO_STATUS[c.status] ?? c.status, c.moeda ?? "", c.valor == null ? "" : Number(c.valor).toFixed(2).replace(".", ","), nomeForma(c.forma), c.adquirente ?? "",
    c.vence_em ? dataBr(c.vence_em) : "", c.paga_em ? dataBr(c.paga_em, true) : "", c.proxima_cobranca ? dataBr(c.proxima_cobranca) : "", c.motivo_recusa ?? "",
    c.link_pagamento ?? "", c.utm?.source ?? "", c.utm?.campaign ?? "", c.teste ? "sim" : "",
  ].map(celula).join(";"));
  return "﻿" + [cab.map(celula).join(";"), ...corpo].join("\r\n");
}
