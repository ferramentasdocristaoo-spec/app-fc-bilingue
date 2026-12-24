// Idioma do e-mail de uma venda (23/12/2026, Noé). Lógica pura, testada no vitest.
// Ordem: idioma que vier no próprio aviso (checkout_language, language, locale…) → plano Brasil (br_*) = pt-BR
// → país do comprador → moeda → inglês. O aviso da KawaiPay hoje não manda o idioma do checkout; manda
// o país quando o checkout pede. O produto internacional é um só para os 6 idiomas, por isso o país.
import type { IdiomaEmail } from "./modelos.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown) => (v === null || v === undefined ? "" : String(v).trim());

/** "pt_BR", "pt-br", "fr-CA", "de" → idioma do e-mail; null se não reconhecer. */
export function normalizarIdioma(v: unknown): IdiomaEmail | null {
  const s = str(v).toLowerCase().replace("_", "-");
  if (!s) return null;
  if (s === "pt-br" || s === "br" || s === "pt-brasil") return "pt-BR";
  if (s === "pt-pt" || s === "pt") return "pt-PT";
  const base = s.split("-")[0];
  if (base === "en" || base === "es" || base === "fr" || base === "de" || base === "it") return base;
  if (base === "pt") return "pt-PT";
  return null;
}

const PAIS_IDIOMA: Record<string, IdiomaEmail> = {
  BR: "pt-BR",
  PT: "pt-PT", AO: "pt-PT", MZ: "pt-PT", CV: "pt-PT", GW: "pt-PT", ST: "pt-PT", TL: "pt-PT",
  ES: "es", MX: "es", AR: "es", CO: "es", CL: "es", PE: "es", VE: "es", EC: "es", GT: "es", CU: "es", BO: "es",
  DO: "es", HN: "es", PY: "es", SV: "es", NI: "es", CR: "es", PA: "es", UY: "es", PR: "es", GQ: "es",
  FR: "fr", BE: "fr", LU: "fr", MC: "fr", SN: "fr", CI: "fr", CM: "fr", CD: "fr", HT: "fr", MG: "fr", BJ: "fr", TG: "fr",
  BF: "fr", ML: "fr", NE: "fr", GA: "fr", CG: "fr", RE: "fr", GP: "fr", MQ: "fr", GF: "fr", NC: "fr", PF: "fr",
  DE: "de", AT: "de", CH: "de", LI: "de",
  IT: "it", SM: "it", VA: "it",
};

/** Nomes de país por extenso que aparecem em checkouts (sem acento, minúsculos). */
const NOME_PAIS: Record<string, string> = {
  brasil: "BR", brazil: "BR", portugal: "PT", espana: "ES", spain: "ES", mexico: "MX", argentina: "AR", colombia: "CO",
  chile: "CL", peru: "PE", france: "FR", franca: "FR", belgique: "BE", belgium: "BE", deutschland: "DE", germany: "DE",
  alemanha: "DE", osterreich: "AT", austria: "AT", schweiz: "CH", switzerland: "CH", suica: "CH", italia: "IT", italy: "IT",
};

export function codigoPais(v: unknown): string | null {
  const s = str(v);
  if (!s) return null;
  if (/^[A-Za-z]{2}$/.test(s)) return s.toUpperCase();
  const chave = s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  return NOME_PAIS[chave] ?? null;
}

const CAMPOS_IDIOMA = ["checkout_language", "language", "lang", "locale", "idioma", "customer_language", "buyer_language"];
const CAMPOS_PAIS = ["country", "customer_country", "country_code", "pais", "billing_country"];

/** Dados do evento (data do 1º evento da KawaiPay, ou o corpo nos formatos antigos). */
export function dadosDoAviso(raw: unknown): Obj {
  let body: unknown = raw;
  if (Array.isArray(body)) body = body[0];
  if (isObj(body) && isObj(body.body)) body = body.body;
  if (!isObj(body)) return {};
  const ev = Array.isArray(body.events) ? body.events.find(isObj) : null;
  if (ev) return isObj(ev.data) ? ev.data : ev;
  return body;
}

function procurar(data: Obj, campos: string[]): unknown {
  for (const c of campos) { const v = data[c]; if (str(v)) return v; }
  for (const sub of ["customer", "buyer", "address", "billing_address"]) {
    const o = data[sub];
    if (!isObj(o)) continue;
    for (const c of campos) { const v = o[c]; if (str(v)) return v; }
  }
  return null;
}

/** Nome do comprador, se veio (só para a saudação do e-mail). */
export function nomeDoAviso(raw: unknown): string | null {
  const d = dadosDoAviso(raw);
  const v = str(d.customer_name) || str(d.name) || (isObj(d.customer) ? str(d.customer.name) : "") || (isObj(d.buyer) ? str(d.buyer.name) : "");
  return v || null;
}

export function idiomaDaVenda(raw: unknown, planName: string | null | undefined): IdiomaEmail {
  const d = dadosDoAviso(raw);
  const explicito = normalizarIdioma(procurar(d, CAMPOS_IDIOMA));
  if (explicito) return explicito;
  if (String(planName ?? "").startsWith("br_")) return "pt-BR";
  const pais = codigoPais(procurar(d, CAMPOS_PAIS));
  // O e-mail é só a entrega: quem compra do Brasil recebe em pt-BR, mesmo no plano internacional.
  if (pais) return PAIS_IDIOMA[pais] ?? "en";
  const moeda = str(d.currency).toUpperCase();
  if (moeda === "BRL") return "pt-BR";
  return "en";
}

/**
 * Valor e data do pagamento que vieram no aviso (24/12/2026): amount (na moeda do produto; a KawaiPay não manda
 * a moeda, ela vem do SKU) e event_time (ISO). Valor ausente ou zero = null (o e-mail não mostra a linha).
 */
export function pagamentoDoAviso(raw: unknown): { valor: number | null; pagoEm: string | null } {
  const d = dadosDoAviso(raw);
  const n = Number(d.amount ?? d.valor ?? d.total);
  const valor = Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
  const t = str(d.event_time) || str(d.paid_at) || str(d.approved_at);
  const pagoEm = t && !Number.isNaN(Date.parse(t)) ? new Date(t).toISOString() : null;
  return { valor, pagoEm };
}

/**
 * Cobrança em aberto que a KawaiPay manda em assinatura_atrasada / assinatura_suspensa (24/12/2026): payment_url é a
 * fatura que JÁ existe na adquirente (pagar ali não abre assinatura nova). Vazio quando não há cobrança aberta.
 * Só aceita https (o link vai no botão do e-mail).
 */
export function cobrancaDoAviso(raw: unknown): { paymentUrl: string | null; dueDate: string | null } {
  const d = dadosDoAviso(raw);
  const url = str(d.payment_url);
  const due = str(d.due_date);
  return {
    paymentUrl: /^https:\/\/[^\s"'<>]+$/.test(url) ? url : null,
    dueDate: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null,
  };
}
