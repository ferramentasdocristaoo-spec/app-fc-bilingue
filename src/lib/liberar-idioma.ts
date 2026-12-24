import { useSyncExternalStore } from "react";
import type { AppLanguage } from "@/i18n/geo-language";

/**
 * Janela "Liberar este idioma" (idiomas avulsos do Brasil, 24/12/2026): qualquer seletor de idioma (bandeiras do
 * topo, lista do Dock) pede para abrir com o idioma tocado; a janela fica montada uma vez só no App.
 */

/** Quando o checkout de um idioma foi aberto: ao voltar para o app, o login confere o plano de novo (use-auth). */
export const CHECKOUT_IDIOMA_ABERTO_KEY = "fc-checkout-idioma-aberto";

let pedido: AppLanguage | null = null;
const ouvintes = new Set<() => void>();
const avisar = () => ouvintes.forEach((fn) => fn());

export function abrirLiberarIdioma(code: AppLanguage) {
  pedido = code;
  avisar();
}

export function fecharLiberarIdioma() {
  if (pedido === null) return;
  pedido = null;
  avisar();
}

export function useLiberarIdioma(): AppLanguage | null {
  return useSyncExternalStore(
    (fn) => { ouvintes.add(fn); return () => { ouvintes.delete(fn); }; },
    () => pedido,
    () => pedido,
  );
}

export function marcarCheckoutIdiomaAberto(agora = Date.now()) {
  try { localStorage.setItem(CHECKOUT_IDIOMA_ABERTO_KEY, String(agora)); } catch { /* modo privado */ }
}

/**
 * Nome do idioma escrito no idioma da tela ("inglês" no pt-BR, "English" no en, "Englisch" no de).
 * `maiuscula` para início de frase/título ("Liberar Inglês"); no meio da frase fica como o idioma escreve.
 */
export function nomeDoIdioma(code: string, telaEm: string, maiuscula = false): string {
  let nome = code;
  try { nome = new Intl.DisplayNames([telaEm], { type: "language" }).of(code) ?? code; } catch { /* navegador antigo */ }
  return maiuscula ? nome.charAt(0).toLocaleUpperCase(telaEm) + nome.slice(1) : nome;
}
