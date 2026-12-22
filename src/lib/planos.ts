/**
 * Endereços de venda do FC (placeholders, 14/11/2026 — confirmar com o dono).
 * O app só aponta para eles: renovar o plano e ativar o adicional de idiomas são compras no checkout.
 */
export const RENEW_URL = "https://ferramentasdocristao.com/br";
export const UPGRADE_IDIOMAS_URL = "https://ferramentasdocristao.com/br#idiomas";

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
