// Setor Receita (27/12/2026, Jafé): transforma o aviso da KawaiPay (e a venda exportada, na importação) num
// "lançamento" para public.receita_registrar. Lógica pura (sem Deno nem Supabase), testada no vitest
// (src/test/receita-webhook.test.ts). Nada aqui decide acesso: a liberação continua toda no index.ts.
//
// O que o aviso da KawaiPay manda de verdade (dispatch-webhooks + _shared/webhook-payload.ts, conferido em 27/12):
//   order_id (número KP…), order_uuid, product_id, product_sku, product_name, customer_first/last_name, customer_email,
//   customer_phone, amount (BRUTO), net_amount (quase sempre igual ao bruto), payment_method, status, utm_*,
//   event_time, billing_interval, subscription_id, sale_type, renovacao_numero, periodo_plano_meses,
//   acesso_valido_ate; payment_url e due_date SÓ em assinatura_atrasada / assinatura_suspensa; order_bumps[] (sem
//   número de pedido próprio). NÃO manda: moeda, adquirente, parcelas, motivo da recusa, taxa da adquirente.
// A moeda sai do produto (SKU → moeda, a mesma tabela dos e-mails de renovação).
import { moedaDoProduto } from "../_shared/email/renovar.ts";
import { ehTrocaDePlano } from "./parse.ts";

export type ClasseReceita =
  | "pago" | "reembolso" | "chargeback" | "recusa" | "aberto" | "expirado"
  | "atraso" | "suspensao" | "reativacao" | "cancelamento";

/** Evento da KawaiPay → o que ele significa para o dinheiro. Ausente = não é cobrança (ex.: carrinho abandonado). */
export const CLASSE_DO_EVENTO: Record<string, ClasseReceita> = {
  compra_aprovada: "pago",
  assinatura_renovada: "pago",
  reembolso: "reembolso",
  estorno: "reembolso",
  chargeback: "chargeback",
  compra_recusada: "recusa",
  pix_gerado: "aberto",
  boleto_gerado: "aberto",
  paypal_pendente: "aberto",
  pix_expirado: "expirado",
  paypal_expirado: "expirado",
  assinatura_atrasada: "atraso",
  assinatura_suspensa: "suspensao",
  // A reativação é a renovação paga atrasada: o dinheiro chega no assinatura_renovada; aqui só fecha a pendência.
  assinatura_reativada: "reativacao",
  assinatura_cancelada: "cancelamento",
};

export interface ItemLancamento { produto_id: string | null; sku: string | null; nome: string | null; valor: number | null; status: string | null }

export interface Lancamento {
  classe: ClasseReceita;
  evento: string;
  email: string;
  pedido: string | null;
  pedido_uuid: string | null;
  assinatura: string | null;
  renovacao_numero: number | null;
  renovacao: boolean;
  candidatos: string[];
  /** O produto é do FC (SKU conhecido). Sem isso e sem sku_plans, o SQL ignora (ex.: e-book da Livraria). */
  produto_fc: boolean;
  produto_id: string | null;
  produto_sku: string | null;
  produto_nome: string | null;
  nome: string | null;
  telefone: string | null;
  valor: number | null;
  valor_liquido: number | null;
  moeda: string | null;
  forma: string | null;
  adquirente: string | null;
  parcelas: number | null;
  periodo_meses: number | null;
  valido_ate: string | null;
  vence_em: string | null;
  link_pagamento: string | null;
  motivo_recusa: string | null;
  ocorreu_em: string | null;
  utm: Record<string, string>;
  itens: ItemLancamento[];
  origem: "webhook" | "importacao";
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());
const ou = (v: unknown): string | null => str(v) || null;

function valor(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

const MESES: Record<string, number> = { monthly: 1, mensal: 1, quarterly: 3, trimestral: 3, semiannual: 6, semestral: 6, yearly: 12, anual: 12, annual: 12 };

function mesesDo(d: Obj): number | null {
  const m = MESES[str(d.billing_interval).toLowerCase()] ?? MESES[str(d.periodo_plano).toLowerCase()];
  if (m) return m;
  const n = Number(d.periodo_plano_meses);
  return Number.isInteger(n) && n > 0 && n <= 36 ? n : null;
}

const dia = (v: unknown): string | null => (/^\d{4}-\d{2}-\d{2}/.test(str(v)) ? str(v).slice(0, 10) : null);
const quando = (v: unknown): string | null => { const s = str(v); return s && !Number.isNaN(Date.parse(s)) ? new Date(s).toISOString() : null; };
/**
 * Link da fatura aberta: só https e só das adquirentes que a KawaiPay usa (Asaas, Stripe, Pagar.me, Mercado Pago).
 * O dono manda esse link ao cliente; um aviso forjado não pode pôr um site qualquer ali (revisão de segurança 27/12).
 */
export const LINK_FATURA = /^https:\/\/([a-z0-9-]+\.)*(asaas\.com|stripe\.com|pagar\.me|mercadopago\.com|mercadopago\.com\.br|mercadopago\.com\.ar|kawaipay\.com)(\/[^\s"'<>]*)?$/;
const linkHttps = (v: unknown): string | null => (LINK_FATURA.test(str(v)) ? str(v) : null);

function utmDe(d: Obj): Record<string, string> {
  const utm: Record<string, string> = {};
  for (const k of ["source", "medium", "campaign", "term", "content"]) {
    const v = str(d[`utm_${k}`]) || (isObj(d.utm) ? str(d.utm[k]) : "");
    if (v) utm[k] = v.slice(0, 200);
  }
  return utm;
}

/** Os dados do 1º evento do aviso (mesmo desembrulho do parse.ts). */
function eventoDoAviso(raw: unknown): { ev: Obj; data: Obj; body: Obj } | null {
  let body: unknown = raw;
  if (Array.isArray(body)) body = body[0];
  if (isObj(body) && isObj(body.body) && Array.isArray(body.body.events)) body = body.body;
  if (!isObj(body) || !Array.isArray(body.events)) return null;
  const ev = body.events.find(isObj);
  if (!ev) return null;
  return { ev, data: isObj(ev.data) ? ev.data : ev, body };
}

function candidatos(d: Obj): string[] {
  return [...new Set([str(d.product_sku), str(d.sku), str(d.product_id)].filter(Boolean))];
}

/**
 * Aviso da KawaiPay → lançamento. null quando não é cobrança (carrinho abandonado, evento desconhecido,
 * formato antigo sem events[]) ou não tem e-mail.
 */
export function lancamentoDoAviso(raw: unknown): Lancamento | null {
  const e = eventoDoAviso(raw);
  if (!e) return null;
  const evento = (str(e.ev.event_key) || str(e.ev.event_name)).toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
  const classe = CLASSE_DO_EVENTO[evento];
  const d = e.data;
  const email = str(d.customer_email || d.email).toLowerCase();
  if (!classe || !email.includes("@")) return null;
  const cands = candidatos(d);
  const renov = Number(d.renovacao_numero);
  const nome = [str(d.customer_first_name), str(d.customer_last_name)].filter(Boolean).join(" ") || str(d.customer_name);
  const itens = (Array.isArray(e.body.order_bumps) ? e.body.order_bumps : []).filter(isObj).map((b) => ({
    produto_id: ou(b.product_id), sku: ou(b.product_sku), nome: ou(b.product_name), valor: valor(b.amount), status: ou(b.status),
  }));
  return {
    classe,
    // Troca de plano: o SQL 20261231010000 lê este nome e não conta como cancelamento.
    evento: ehTrocaDePlano(evento, d) ? "troca_de_plano" : evento,
    email,
    pedido: ou(d.order_id),
    pedido_uuid: ou(d.order_uuid),
    assinatura: ou(d.subscription_id),
    renovacao_numero: str(d.renovacao_numero) !== "" && Number.isInteger(renov) && renov >= 0 ? renov : null,
    renovacao: str(d.sale_type).toLowerCase() === "renewal" || evento === "assinatura_renovada" || (Number.isInteger(renov) && renov >= 1),
    candidatos: cands,
    produto_fc: moedaDoProduto(cands) !== null,
    produto_id: ou(d.product_id),
    produto_sku: ou(d.product_sku),
    produto_nome: ou(d.product_name),
    nome: nome || null,
    telefone: ou(d.customer_phone),
    valor: valor(d.amount),
    valor_liquido: valor(d.net_amount),
    // O aviso não traz moeda: sai do produto. Se um dia vier "currency", vale ela.
    moeda: /^[A-Za-z]{3}$/.test(str(d.currency)) ? str(d.currency).toUpperCase() : moedaDoProduto(cands),
    forma: ou(d.payment_method),
    adquirente: null,
    parcelas: null,
    periodo_meses: mesesDo(d),
    valido_ate: dia(d.acesso_valido_ate),
    vence_em: dia(d.due_date),
    link_pagamento: linkHttps(d.payment_url),
    motivo_recusa: null,
    // event_time é a hora em que a KawaiPay montou o aviso (≈ pagamento; numa retentativa, mais tarde). paid_at, se um dia vier, vale mais.
    ocorreu_em: quando(d.paid_at) ?? quando(d.event_time) ?? quando(e.body.timestamp),
    utm: utmDe(d),
    itens,
    origem: "webhook",
  };
}

// ---------- Importação (vendas antigas exportadas da KawaiPay) ----------
// Formato do kawaipay_listar_vendas (27/12/2026): { order_number, created_at, paid_at, status (paid | pending | refused |
// expired | refunded | chargeback), method, gateway, installments, currency, amount, total, product: { id, name },
// items: [{ product_id | id, name, sku, amount, status }], customer: { name, email, phone }, utm: {…}, refusal_reason }.
// Campos opcionais que ajudam se vierem: sale_type, subscription_id, renovacao_numero, billing_interval, refunded_at.

/** Número do produto (link /checkout/N) → SKU do sku_plans (as linhas do sku_plans usam SKU ou uuid). */
export const SKU_DO_NUMERO: Record<number, string> = {
  10609: "KS10594", 10610: "KS10595", 10611: "KS10596", 10612: "KS10597", 10889: "KS10874",
  10849: "KS10834", 10850: "KS10835", 10852: "KS10837", 10853: "KS10838", 10854: "KS10839",
  10855: "KS10840", 10856: "KS10841", 10857: "KS10842",
  10890: "KS10875", 10891: "KS10876", 10892: "KS10877", 10893: "KS10878", 10894: "KS10879", 10895: "KS10880", 10896: "KS10881",
};

/** Plano brasileiro pelo valor (um produto com 4 planos): só quando o export não traz o período. */
const MESES_BR_PELO_VALOR: Record<string, number> = { "19.90": 1, "49.90": 3, "89.90": 6, "159.90": 12 };

const CLASSE_DO_STATUS: Record<string, ClasseReceita> = {
  paid: "pago", pending: "aberto", refused: "recusa", expired: "expirado", refunded: "reembolso", chargeback: "chargeback",
};

/** Venda (ou item) exportada → lançamentos de UM pedido. Produto fora do FC → []. */
function lancamentosDoPedido(v: Obj, cliente: Obj, statusPai: string, pai: Obj | null): Lancamento[] {
  const email = str(cliente.email || v.customer_email).toLowerCase();
  const status = (str(v.status) || statusPai).toLowerCase();
  const classe = CLASSE_DO_STATUS[status];
  if (!classe || !email.includes("@")) return [];
  const produto = isObj(v.product) ? v.product : {};
  const numero = Number(produto.id ?? v.product_id);
  const sku = str(v.product_sku) || (Number.isInteger(numero) ? SKU_DO_NUMERO[numero] ?? "" : "");
  // Só produtos do FC (a loja vende outras coisas, como os e-books da Livraria).
  if (!sku || !moedaDoProduto([sku])) return [];
  const fonte = pai ?? v;
  const val = valor(v.amount);
  const moeda = /^[A-Za-z]{3}$/.test(str(fonte.currency)) ? str(fonte.currency).toUpperCase() : moedaDoProduto([sku]);
  const renov = Number(v.renovacao_numero);
  const brl = moeda === "BRL" && numero === 10609 && val !== null ? MESES_BR_PELO_VALOR[val.toFixed(2)] ?? null : null;
  const pagoOuDevolvido = classe === "pago" || classe === "reembolso" || classe === "chargeback";
  const base: Lancamento = {
    classe: classe === "reembolso" || classe === "chargeback" ? "pago" : classe,
    evento: `importacao_${status}`,
    email,
    pedido: ou(v.order_number ?? v.order_id),
    pedido_uuid: ou(v.order_uuid),
    assinatura: ou(v.subscription_id),
    renovacao_numero: Number.isInteger(renov) && renov >= 0 && str(v.renovacao_numero) !== "" ? renov : null,
    renovacao: str(v.sale_type).toLowerCase() === "renewal" || (Number.isInteger(renov) && renov >= 1),
    candidatos: [...new Set([sku, Number.isInteger(numero) ? String(numero) : ""].filter(Boolean))],
    produto_id: Number.isInteger(numero) ? String(numero) : null,
    produto_sku: sku,
    produto_nome: ou(produto.name ?? v.product_name),
    produto_fc: true,
    nome: ou(cliente.name),
    telefone: ou(cliente.phone),
    valor: val,
    valor_liquido: null,
    moeda,
    forma: ou(v.method ?? v.payment_method ?? fonte.method),
    adquirente: ou(v.gateway ?? fonte.gateway),
    parcelas: Number.isInteger(Number(fonte.installments)) && Number(fonte.installments) > 0 ? Number(fonte.installments) : null,
    periodo_meses: mesesDo(v) ?? brl,
    valido_ate: null,
    vence_em: null,
    link_pagamento: null,
    motivo_recusa: ou(v.refusal_reason ?? fonte.refusal_reason),
    ocorreu_em: quando(pagoOuDevolvido ? v.paid_at ?? fonte.paid_at ?? v.created_at ?? fonte.created_at : v.created_at ?? fonte.created_at),
    utm: utmDe(fonte),
    itens: [],
    origem: "importacao",
  };
  if (base.classe === "pago" && !base.ocorreu_em) return [];
  if (classe !== "reembolso" && classe !== "chargeback") return [base];
  // Devolvida: o pagamento entra no dia em que foi pago e a devolução no dia dela (ou, sem data, no do pagamento).
  const devolvido: Lancamento = { ...base, classe, ocorreu_em: quando(v.refunded_at ?? v.updated_at) ?? base.ocorreu_em };
  return base.ocorreu_em ? [base, devolvido] : [devolvido];
}

/**
 * Uma venda exportada → lançamentos (reembolsada/contestada vira "pago" + "reembolso"/"chargeback", para o
 * recebido e o devolvido ficarem nos dias certos). Cada item (bump) com número de pedido próprio vira lançamento
 * próprio (casa com o bump gravado pelo webhook). Sem e-mail, status desconhecido ou produto fora do FC → [].
 */
export function lancamentosDaVenda(v: unknown): Lancamento[] {
  if (!isObj(v)) return [];
  const cliente = isObj(v.customer) ? v.customer : {};
  const principal = lancamentosDoPedido(v, cliente, str(v.status), null);
  const itens = (Array.isArray(v.items) ? v.items : []).filter(isObj).flatMap((i) => lancamentosDoPedido(
    { ...i, order_number: i.order_number ?? (v.order_number ? `${v.order_number}:item:${str(isObj(i.product) ? i.product.id : i.product_id)}` : undefined) },
    cliente, str(v.status), v));
  return [...principal, ...itens];
}
