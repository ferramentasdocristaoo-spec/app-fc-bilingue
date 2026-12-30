/**
 * Página de venda do Brasil, nos planos. Até 30/12/2026 apontava para ferramentasdocristao.com/br, que dá erro 404.
 * (Os idiomas são oferecidos dentro do checkout; a página não tem uma parte só deles.)
 */
export const RENEW_URL = "https://br.ferramentadocristao.com/#planos";
export const UPGRADE_IDIOMAS_URL = RENEW_URL;

/**
 * Checkout internacional por idioma do app (produtos KawaiPay de 22/12/2026, um produto com os 4 planos).
 * Inglês sai em dólar; espanhol, também em dólar (o de euro, 10853, fica para quem chega pelo anúncio da Espanha).
 */
export const CHECKOUT_INTL: Record<string, string> = {
  en: "https://app.kawaipay.com/checkout/10849",
  es: "https://app.kawaipay.com/checkout/10852",
  "pt-PT": "https://app.kawaipay.com/checkout/10854",
  de: "https://app.kawaipay.com/checkout/10855",
  fr: "https://app.kawaipay.com/checkout/10856",
  it: "https://app.kawaipay.com/checkout/10857",
};

/** Onde renovar: plano intl_* vai ao checkout internacional do idioma em uso (inglês se não houver); o resto, à página do Brasil. */
export function renewUrl(plan: string | null | undefined, language: string | null | undefined): string {
  if (!plan || !plan.startsWith("intl_")) return RENEW_URL;
  const lang = String(language || "");
  return CHECKOUT_INTL[lang] ?? CHECKOUT_INTL[lang.split("-")[0]] ?? (lang.startsWith("pt") ? CHECKOUT_INTL["pt-PT"] : CHECKOUT_INTL.en);
}

/**
 * Idiomas avulsos do Brasil (order bump de pagamento único, produtos KawaiPay de 24/12/2026, pasta "FC- Assinaturas BR").
 * O pt-BR já vem no plano; cada idioma extra é um produto (R$ 29,90) e há o "Todos os 6 idiomas" (R$ 99,90).
 */
export const CHECKOUT_IDIOMA: Record<string, string> = {
  en: "https://app.kawaipay.com/checkout/10891",
  es: "https://app.kawaipay.com/checkout/10892",
  fr: "https://app.kawaipay.com/checkout/10893",
  de: "https://app.kawaipay.com/checkout/10894",
  it: "https://app.kawaipay.com/checkout/10895",
  "pt-PT": "https://app.kawaipay.com/checkout/10896",
};
export const CHECKOUT_TODOS_IDIOMAS = "https://app.kawaipay.com/checkout/10890";
export const PRECO_IDIOMA = "R$ 29,90";
export const PRECO_TODOS_IDIOMAS = "R$ 99,90";

/** Link do checkout com o e-mail da conta já preenchido (a compra cai no mesmo cadastro). */
export function comEmail(url: string, email: string | null | undefined): string {
  const e = String(email || "").trim();
  if (!e) return url;
  const u = new URL(url);
  u.searchParams.set("email", e);
  return u.toString();
}

/** Checkout do idioma avulso (ou null se o idioma não é vendido à parte, ex.: pt-BR). */
export function checkoutIdiomaUrl(code: string, email?: string | null): string | null {
  const base = CHECKOUT_IDIOMA[code];
  return base ? comEmail(base, email) : null;
}
