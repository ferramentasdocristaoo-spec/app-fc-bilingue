// Textos do aviso "Foi você?" (01/01/2027, Jafé): e-mail e notificação nos 7 idiomas. Sem Deno.
// O link só abre a página /foi-voce: quem responde é o toque da pessoa lá (leitor de e-mail que abre link não muda nada).
import { montarEmail, type IdiomaEmail, type TextoModelo } from "../_shared/email/modelos.ts";
import type { ConfigEmail } from "../_shared/email/fila.ts";

export interface Aparelho { tipo: string; sistema: string; navegador: string; instalado: boolean }
const SISTEMA: Record<string, string> = { iphone: "iPhone", ipad: "iPad", android: "Android", windows: "Windows", mac: "Mac", linux: "Linux" };
const NAVEGADOR: Record<string, string> = { safari: "Safari", chrome: "Chrome", edge: "Edge", firefox: "Firefox", samsung: "Samsung Internet", opera: "Opera", instagram: "Instagram", facebook: "Facebook" };
const OUTRO: Record<IdiomaEmail, [celular: string, computador: string, instalado: string]> = {
  "pt-BR": ["Celular", "Computador", "aplicativo instalado"], "pt-PT": ["Telemóvel", "Computador", "aplicação instalada"], en: ["Phone", "Computer", "installed app"],
  es: ["Móvil", "Computadora", "aplicación instalada"], fr: ["Téléphone", "Ordinateur", "application installée"], de: ["Handy", "Computer", "installierte App"], it: ["Telefono", "Computer", "app installata"],
};
export function nomeDoAparelho(a: Aparelho, idioma: IdiomaEmail): string {
  const o = OUTRO[idioma];
  return [SISTEMA[a.sistema] ?? o[a.tipo === "computador" ? 1 : 0], a.instalado ? o[2] : NAVEGADOR[a.navegador]].filter(Boolean).join(", ");
}

export const TEXTO_PUSH: Record<IdiomaEmail, { titulo: string; texto: string }> = {
  "pt-BR": { titulo: "Foi você que entrou?", texto: "Novo dispositivo na sua conta: {aparelho}. Toque para responder." },
  "pt-PT": { titulo: "Foi você que entrou?", texto: "Novo dispositivo na sua conta: {aparelho}. Toque para responder." },
  en: { titulo: "Was this you?", texto: "New device on your account: {aparelho}. Tap to answer." },
  es: { titulo: "¿Fuiste tú?", texto: "Nuevo dispositivo en tu cuenta: {aparelho}. Toca para responder." },
  fr: { titulo: "Était-ce vous ?", texto: "Nouvel appareil sur votre compte : {aparelho}. Touchez pour répondre." },
  de: { titulo: "Waren Sie das?", texto: "Neues Gerät in Ihrem Konto: {aparelho}. Zum Antworten tippen." },
  it: { titulo: "Sei stato tu?", texto: "Nuovo dispositivo nel tuo account: {aparelho}. Tocca per rispondere." },
};
const TEXTO_EMAIL: Record<IdiomaEmail, TextoModelo> = {
  "pt-BR": { assunto: "Foi você que entrou no aplicativo?", titulo: "Foi você que entrou?", texto: "Um dispositivo novo acabou de entrar na sua conta: {aparelho}.\n\nFoi você? Então está tudo certo.\n\nNão foi você? Toque no botão e escolha \"Não fui eu\". Aquele dispositivo perde o acesso na hora.", botao: "Ver e responder" },
  "pt-PT": { assunto: "Foi você que entrou na aplicação?", titulo: "Foi você que entrou?", texto: "Um dispositivo novo acabou de entrar na sua conta: {aparelho}.\n\nFoi você? Então está tudo certo.\n\nNão foi você? Toque no botão e escolha \"Não fui eu\". Esse dispositivo perde logo o acesso.", botao: "Ver e responder" },
  en: { assunto: "Did you just sign in to the app?", titulo: "Was this you?", texto: "A new device just signed in to your account: {aparelho}.\n\nWas it you? Then all is well.\n\nNot you? Tap the button and choose \"It wasn't me\". That device loses access right away.", botao: "See and answer" },
  es: { assunto: "¿Entraste tú en la aplicación?", titulo: "¿Fuiste tú?", texto: "Un dispositivo nuevo acaba de entrar en tu cuenta: {aparelho}.\n\n¿Fuiste tú? Entonces todo está bien.\n\n¿No fuiste tú? Toca el botón y elige \"No fui yo\". Ese dispositivo pierde el acceso al instante.", botao: "Ver y responder" },
  fr: { assunto: "Est-ce vous qui venez d'ouvrir l'application ?", titulo: "Était-ce vous ?", texto: "Un nouvel appareil vient de se connecter à votre compte : {aparelho}.\n\nC'était vous ? Alors tout va bien.\n\nCe n'était pas vous ? Touchez le bouton et choisissez « Ce n'était pas moi ». Cet appareil perd l'accès immédiatement.", botao: "Voir et répondre" },
  de: { assunto: "Haben Sie sich gerade in der App angemeldet?", titulo: "Waren Sie das?", texto: "Ein neues Gerät hat sich gerade in Ihrem Konto angemeldet: {aparelho}.\n\nWaren Sie das? Dann ist alles in Ordnung.\n\nWaren Sie es nicht? Tippen Sie auf die Schaltfläche und wählen Sie „Das war ich nicht“. Dieses Gerät verliert sofort den Zugang.", botao: "Ansehen und antworten" },
  it: { assunto: "Sei stato tu a entrare nell'app?", titulo: "Sei stato tu?", texto: "Un nuovo dispositivo è appena entrato nel tuo account: {aparelho}.\n\nEri tu? Allora è tutto a posto.\n\nNon eri tu? Tocca il pulsante e scegli \"Non ero io\". Quel dispositivo perde subito l'accesso.", botao: "Vedi e rispondi" },
};
export function emailDoAviso(aparelho: string, idioma: IdiomaEmail, para: string, link: string, cfg: Pick<ConfigEmail, "whatsapp" | "responderPara">) {
  const t = TEXTO_EMAIL[idioma];
  return montarEmail({ ...t, texto: t.texto.replace("{aparelho}", aparelho) }, idioma, { nome: null, email: para, link, whatsapp: cfg.whatsapp, suporteEmail: cfg.responderPara });
}
