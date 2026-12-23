// Modelos de e-mail do FC (23/12/2026, Noé). Lógica pura (sem Deno nem Supabase): usada pelas funções
// email-send e purchase-webhook e pela aba "E-mail" do Admin (prévia), e testada no vitest.
//
// Cada modelo tem assunto, título, texto (parágrafos separados por linha em branco) e botão, nos 7 idiomas.
// O Admin pode sobrescrever qualquer um (tabela email_modelos); sem sobrescrita, vale o padrão daqui.
// Marcadores aceitos no texto: {saudacao} {nome} {email} {link} {whatsapp} {suporte_email} {marca}.

export const IDIOMAS_EMAIL = ["pt-BR", "en", "es", "fr", "de", "it", "pt-PT"] as const;
export type IdiomaEmail = (typeof IDIOMAS_EMAIL)[number];

export const NOME_IDIOMA_EMAIL: Record<IdiomaEmail, string> = {
  "pt-BR": "Português (Brasil)", en: "Inglês", es: "Espanhol", fr: "Francês", de: "Alemão", it: "Italiano", "pt-PT": "Português (Portugal)",
};

/** Modelos automáticos (venda) + "livre" (mensagem escrita na hora no Admin). */
export const MODELOS = ["boas_vindas", "renovacao", "cancelamento"] as const;
export type ModeloAuto = (typeof MODELOS)[number];
export type Modelo = ModeloAuto | "livre";

export const NOME_MODELO: Record<Modelo, string> = {
  boas_vindas: "Acesso (boas-vindas)", renovacao: "Renovação", cancelamento: "Cancelamento", livre: "Mensagem livre",
};

/** Envio automático ligado por padrão (o Admin pode desligar cada um). */
export const AUTOMATICO_PADRAO: Record<ModeloAuto, boolean> = { boas_vindas: true, renovacao: true, cancelamento: false };

export const APP_URL_PADRAO = "https://app.ferramentadocristao.com";
export const WHATSAPP_PADRAO = "https://wa.me/5521988763326";
export const SUPORTE_EMAIL_PADRAO = "ferramentasdocristaoo@gmail.com";
export const REMETENTE_PADRAO = "Ferramentas do Cristão <noreply@ferramentadocristao.com>";

export const LIMITES_MODELO = { assunto: 150, titulo: 120, texto: 6000, botao: 40 } as const;

export interface TextoModelo { assunto: string; titulo: string; texto: string; botao: string }

export const MARCA: Record<IdiomaEmail, string> = {
  "pt-BR": "Ferramentas do Cristão", "pt-PT": "Ferramentas do Cristão", en: "Christian Tools", es: "Herramientas del Cristiano",
  fr: "Outils du Chrétien", de: "Werkzeuge des Christen", it: "Strumenti del Cristiano",
};

/** Saudação com e sem nome. */
const SAUDACAO: Record<IdiomaEmail, [string, string]> = {
  "pt-BR": ["Olá, {nome}!", "Olá!"], "pt-PT": ["Olá, {nome}!", "Olá!"], en: ["Hello, {nome}!", "Hello!"],
  es: ["¡Hola, {nome}!", "¡Hola!"], fr: ["Bonjour {nome},", "Bonjour,"], de: ["Hallo {nome},", "Hallo,"], it: ["Ciao {nome}!", "Ciao!"],
};

/** Rodapé fixo (não editável): suporte pelo WhatsApp e resposta por e-mail. */
/** Rodapé dos envios manuais (23/12, pedido do dono): deixa claro que não é marketing. */
export const AVISO_ATENDIMENTO: Record<IdiomaEmail, string> = {
  "pt-BR": "Esta é uma mensagem de atendimento sobre o seu acesso ao {marca}. Não é propaganda.",
  "pt-PT": "Esta é uma mensagem de apoio sobre o seu acesso às {marca}. Não é publicidade.",
  en: "This is a service message about your {marca} access. It is not marketing.",
  es: "Este es un mensaje de atención sobre tu acceso a {marca}. No es publicidad.",
  fr: "Ceci est un message de service concernant votre accès à {marca}. Ce n'est pas de la publicité.",
  de: "Dies ist eine Service-Nachricht zu Ihrem Zugang zu {marca}. Es handelt sich nicht um Werbung.",
  it: "Questo è un messaggio di assistenza sul tuo accesso a {marca}. Non è pubblicità.",
};

export const RODAPE: Record<IdiomaEmail, { ajuda: string; whatsapp: string; responder: string; aviso: string }> = {
  "pt-BR": { ajuda: "Precisa de ajuda?", whatsapp: "Falar no WhatsApp", responder: "Ou responda este e-mail que a nossa equipe atende.", aviso: "Você recebeu esta mensagem porque tem um cadastro no {marca}." },
  "pt-PT": { ajuda: "Precisa de ajuda?", whatsapp: "Falar no WhatsApp", responder: "Ou responda a este e-mail e a nossa equipa responde.", aviso: "Recebeu esta mensagem porque tem um registo no {marca}." },
  en: { ajuda: "Need help?", whatsapp: "Chat on WhatsApp", responder: "Or just reply to this email and our team will answer.", aviso: "You are receiving this message because you have an account with {marca}." },
  es: { ajuda: "¿Necesitas ayuda?", whatsapp: "Hablar por WhatsApp", responder: "O responde a este correo y nuestro equipo te atiende.", aviso: "Recibes este mensaje porque tienes una cuenta en {marca}." },
  fr: { ajuda: "Besoin d'aide ?", whatsapp: "Écrire sur WhatsApp", responder: "Ou répondez simplement à cet e-mail : notre équipe vous répondra.", aviso: "Vous recevez ce message parce que vous avez un compte {marca}." },
  de: { ajuda: "Brauchen Sie Hilfe?", whatsapp: "Per WhatsApp schreiben", responder: "Oder antworten Sie einfach auf diese E-Mail, unser Team hilft Ihnen.", aviso: "Sie erhalten diese Nachricht, weil Sie ein Konto bei {marca} haben." },
  it: { ajuda: "Hai bisogno di aiuto?", whatsapp: "Scrivici su WhatsApp", responder: "Oppure rispondi a questa e-mail: il nostro team ti risponderà.", aviso: "Ricevi questo messaggio perché hai un account su {marca}." },
};

const BOAS_VINDAS: Record<IdiomaEmail, TextoModelo> = {
  "pt-BR": {
    assunto: "Seu acesso ao Ferramentas do Cristão está liberado",
    titulo: "Bem-vindo ao Ferramentas do Cristão",
    texto: "{saudacao}\n\nSua compra foi aprovada e o seu acesso já está liberado.\n\nPara entrar, abra o app pelo botão abaixo e entre com o e-mail da compra: {email}\n\nDica: no celular, adicione o app à tela inicial para abrir com um toque.",
    botao: "Abrir o app",
  },
  "pt-PT": {
    assunto: "O seu acesso às Ferramentas do Cristão está ativo",
    titulo: "Bem-vindo às Ferramentas do Cristão",
    texto: "{saudacao}\n\nA sua compra foi aprovada e o seu acesso já está ativo.\n\nPara entrar, abra a aplicação no botão abaixo e entre com o e-mail da compra: {email}\n\nDica: no telemóvel, adicione a aplicação ao ecrã principal para abrir com um toque.",
    botao: "Abrir a aplicação",
  },
  en: {
    assunto: "Your Christian Tools access is ready",
    titulo: "Welcome to Christian Tools",
    texto: "{saudacao}\n\nYour purchase was approved and your access is now active.\n\nTo get started, open the app with the button below and sign in with the email you used to purchase: {email}\n\nTip: on your phone, add the app to your home screen to open it with one tap.",
    botao: "Open the app",
  },
  es: {
    assunto: "Tu acceso a Herramientas del Cristiano está listo",
    titulo: "Bienvenido a Herramientas del Cristiano",
    texto: "{saudacao}\n\nTu compra fue aprobada y tu acceso ya está activo.\n\nPara entrar, abre la app con el botón de abajo e ingresa con el correo de la compra: {email}\n\nConsejo: en el celular, agrega la app a la pantalla de inicio para abrirla con un toque.",
    botao: "Abrir la app",
  },
  fr: {
    assunto: "Votre accès à Outils du Chrétien est prêt",
    titulo: "Bienvenue dans Outils du Chrétien",
    texto: "{saudacao}\n\nVotre achat a été validé et votre accès est maintenant actif.\n\nPour commencer, ouvrez l'application avec le bouton ci-dessous et connectez-vous avec l'e-mail utilisé pour l'achat : {email}\n\nAstuce : sur votre téléphone, ajoutez l'application à l'écran d'accueil pour l'ouvrir d'un seul geste.",
    botao: "Ouvrir l'application",
  },
  de: {
    assunto: "Ihr Zugang zu Werkzeuge des Christen ist bereit",
    titulo: "Willkommen bei Werkzeuge des Christen",
    texto: "{saudacao}\n\nIhr Kauf wurde bestätigt und Ihr Zugang ist jetzt aktiv.\n\nÖffnen Sie die App über die Schaltfläche unten und melden Sie sich mit der E-Mail-Adresse des Kaufs an: {email}\n\nTipp: Fügen Sie die App auf dem Handy zum Startbildschirm hinzu, dann öffnet sie sich mit einem Fingertipp.",
    botao: "App öffnen",
  },
  it: {
    assunto: "Il tuo accesso a Strumenti del Cristiano è pronto",
    titulo: "Benvenuto in Strumenti del Cristiano",
    texto: "{saudacao}\n\nIl tuo acquisto è stato approvato e il tuo accesso è già attivo.\n\nPer iniziare, apri l'app con il pulsante qui sotto ed entra con l'e-mail usata per l'acquisto: {email}\n\nSuggerimento: sul telefono, aggiungi l'app alla schermata Home per aprirla con un tocco.",
    botao: "Apri l'app",
  },
};

const RENOVACAO: Record<IdiomaEmail, TextoModelo> = {
  "pt-BR": { assunto: "Sua assinatura foi renovada", titulo: "Assinatura renovada", texto: "{saudacao}\n\nRecebemos a renovação da sua assinatura. Seu acesso continua liberado com o e-mail {email}.\n\nObrigado por seguir com a gente.", botao: "Abrir o app" },
  "pt-PT": { assunto: "A sua assinatura foi renovada", titulo: "Assinatura renovada", texto: "{saudacao}\n\nRecebemos a renovação da sua assinatura. O seu acesso continua ativo com o e-mail {email}.\n\nObrigado por continuar connosco.", botao: "Abrir a aplicação" },
  en: { assunto: "Your subscription has been renewed", titulo: "Subscription renewed", texto: "{saudacao}\n\nYour subscription has been renewed. Your access stays active with the email {email}.\n\nThank you for staying with us.", botao: "Open the app" },
  es: { assunto: "Tu suscripción fue renovada", titulo: "Suscripción renovada", texto: "{saudacao}\n\nRecibimos la renovación de tu suscripción. Tu acceso sigue activo con el correo {email}.\n\nGracias por seguir con nosotros.", botao: "Abrir la app" },
  fr: { assunto: "Votre abonnement a été renouvelé", titulo: "Abonnement renouvelé", texto: "{saudacao}\n\nVotre abonnement a bien été renouvelé. Votre accès reste actif avec l'e-mail {email}.\n\nMerci de votre fidélité.", botao: "Ouvrir l'application" },
  de: { assunto: "Ihr Abonnement wurde verlängert", titulo: "Abonnement verlängert", texto: "{saudacao}\n\nIhr Abonnement wurde verlängert. Ihr Zugang bleibt mit der E-Mail-Adresse {email} aktiv.\n\nDanke, dass Sie dabeibleiben.", botao: "App öffnen" },
  it: { assunto: "Il tuo abbonamento è stato rinnovato", titulo: "Abbonamento rinnovato", texto: "{saudacao}\n\nAbbiamo ricevuto il rinnovo del tuo abbonamento. Il tuo accesso resta attivo con l'e-mail {email}.\n\nGrazie per essere ancora con noi.", botao: "Apri l'app" },
};

const CANCELAMENTO: Record<IdiomaEmail, TextoModelo> = {
  "pt-BR": { assunto: "Sua assinatura foi cancelada", titulo: "Assinatura cancelada", texto: "{saudacao}\n\nConfirmamos o cancelamento da sua assinatura. Seu acesso continua até o fim do período já pago.\n\nSe quiser voltar, é só assinar de novo com o mesmo e-mail ({email}). Se cancelou sem querer, fale com a gente.", botao: "Abrir o app" },
  "pt-PT": { assunto: "A sua assinatura foi cancelada", titulo: "Assinatura cancelada", texto: "{saudacao}\n\nConfirmamos o cancelamento da sua assinatura. O seu acesso continua até ao fim do período já pago.\n\nSe quiser voltar, basta assinar de novo com o mesmo e-mail ({email}). Se cancelou por engano, fale connosco.", botao: "Abrir a aplicação" },
  en: { assunto: "Your subscription has been canceled", titulo: "Subscription canceled", texto: "{saudacao}\n\nWe confirm that your subscription has been canceled. You keep access until the end of the period already paid.\n\nIf you want to come back, just subscribe again with the same email ({email}). If this was a mistake, talk to us.", botao: "Open the app" },
  es: { assunto: "Tu suscripción fue cancelada", titulo: "Suscripción cancelada", texto: "{saudacao}\n\nConfirmamos la cancelación de tu suscripción. Tu acceso sigue hasta el final del período ya pagado.\n\nSi quieres volver, basta con suscribirte de nuevo con el mismo correo ({email}). Si cancelaste por error, escríbenos.", botao: "Abrir la app" },
  fr: { assunto: "Votre abonnement a été annulé", titulo: "Abonnement annulé", texto: "{saudacao}\n\nNous confirmons l'annulation de votre abonnement. Votre accès reste ouvert jusqu'à la fin de la période déjà payée.\n\nPour revenir, il suffit de vous réabonner avec le même e-mail ({email}). Si c'était une erreur, écrivez-nous.", botao: "Ouvrir l'application" },
  de: { assunto: "Ihr Abonnement wurde gekündigt", titulo: "Abonnement gekündigt", texto: "{saudacao}\n\nWir bestätigen die Kündigung Ihres Abonnements. Ihr Zugang bleibt bis zum Ende des bereits bezahlten Zeitraums bestehen.\n\nWenn Sie zurückkommen möchten, abonnieren Sie einfach erneut mit derselben E-Mail-Adresse ({email}). War es ein Versehen, schreiben Sie uns.", botao: "App öffnen" },
  it: { assunto: "Il tuo abbonamento è stato annullato", titulo: "Abbonamento annullato", texto: "{saudacao}\n\nConfermiamo l'annullamento del tuo abbonamento. Il tuo accesso resta attivo fino alla fine del periodo già pagato.\n\nSe vuoi tornare, basta abbonarti di nuovo con la stessa e-mail ({email}). Se hai annullato per errore, scrivici.", botao: "Apri l'app" },
};

export const PADROES: Record<ModeloAuto, Record<IdiomaEmail, TextoModelo>> = {
  boas_vindas: BOAS_VINDAS, renovacao: RENOVACAO, cancelamento: CANCELAMENTO,
};

export function ehIdioma(v: unknown): v is IdiomaEmail {
  return typeof v === "string" && (IDIOMAS_EMAIL as readonly string[]).includes(v);
}
export function ehModeloAuto(v: unknown): v is ModeloAuto {
  return typeof v === "string" && (MODELOS as readonly string[]).includes(v);
}

export function padrao(modelo: ModeloAuto, idioma: IdiomaEmail): TextoModelo {
  return { ...PADROES[modelo][idioma] };
}

/** Confere um modelo editado no Admin. */
export function validarModelo(m: Partial<TextoModelo> | null | undefined): { ok: true; modelo: TextoModelo } | { ok: false; erro: string } {
  const assunto = String(m?.assunto ?? "").trim();
  const titulo = String(m?.titulo ?? "").trim();
  const texto = String(m?.texto ?? "").replace(/\r\n/g, "\n").trim();
  const botao = String(m?.botao ?? "").trim();
  if (!assunto) return { ok: false, erro: "assunto_vazio" };
  if (!texto) return { ok: false, erro: "texto_vazio" };
  if (assunto.length > LIMITES_MODELO.assunto) return { ok: false, erro: "assunto_longo" };
  if (titulo.length > LIMITES_MODELO.titulo) return { ok: false, erro: "titulo_longo" };
  if (texto.length > LIMITES_MODELO.texto) return { ok: false, erro: "texto_longo" };
  if (botao.length > LIMITES_MODELO.botao) return { ok: false, erro: "botao_longo" };
  return { ok: true, modelo: { assunto, titulo, texto, botao } };
}

export interface Variaveis {
  nome?: string | null;
  email: string;
  link?: string;
  whatsapp?: string;
  suporteEmail?: string;
  /** Envio manual do Admin: o rodapé diz que é atendimento, não propaganda. */
  manual?: boolean;
}

export function escaparHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

/** Só o primeiro nome, sem nada estranho (o nome vem do checkout). */
export function primeiroNome(nome: string | null | undefined): string {
  const p = String(nome ?? "").trim().split(/\s+/)[0] ?? "";
  const limpo = p.replace(/[<>{}"\\/@]/g, "").slice(0, 40);
  if (!limpo || /\d/.test(limpo)) return "";
  return limpo.charAt(0).toLocaleUpperCase() + limpo.slice(1).toLocaleLowerCase();
}

function preencher(texto: string, idioma: IdiomaEmail, v: Required<Omit<Variaveis, "nome" | "manual">> & { nome: string }): string {
  const [comNome, semNome] = SAUDACAO[idioma];
  const saudacao = (v.nome ? comNome : semNome).replace("{nome}", v.nome);
  const mapa: Record<string, string> = {
    saudacao, nome: v.nome, email: v.email, link: v.link, whatsapp: v.whatsapp, suporte_email: v.suporteEmail, marca: MARCA[idioma],
  };
  return texto.replace(/\{(saudacao|nome|email|link|whatsapp|suporte_email|marca)\}/g, (_, k: string) => mapa[k] ?? "");
}

/** Transforma texto em parágrafos HTML; endereços http(s) viram link. */
function paragrafos(texto: string): string {
  return texto
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const html = escaparHtml(p)
        .replace(/(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g, '<a href="$1" style="color:#7a5a1c;text-decoration:underline">$1</a>')
        .replace(/\n/g, "<br>");
      return `<p style="margin:0 0 18px;font-size:18px;line-height:1.6;color:#1d2433">${html}</p>`;
    })
    .join("\n");
}

export interface EmailPronto { assunto: string; html: string; texto: string }

/**
 * Monta o e-mail final (HTML + texto puro). Layout em tabela com estilo inline, para abrir bem no
 * Gmail, Outlook e celular: letra 18 px, botão de 52 px, contraste alto (tinta escura no papel creme).
 */
export function montarEmail(conteudo: TextoModelo, idioma: IdiomaEmail, vars: Variaveis): EmailPronto {
  const v = {
    nome: primeiroNome(vars.nome),
    email: String(vars.email ?? "").trim(),
    link: vars.link || APP_URL_PADRAO,
    whatsapp: vars.whatsapp || WHATSAPP_PADRAO,
    suporteEmail: vars.suporteEmail || SUPORTE_EMAIL_PADRAO,
  };
  const assunto = preencher(conteudo.assunto, idioma, v).replace(/\s+/g, " ").trim();
  const titulo = preencher(conteudo.titulo, idioma, v).trim();
  const corpo = preencher(conteudo.texto, idioma, v).trim();
  const botao = preencher(conteudo.botao, idioma, v).trim();
  const r = RODAPE[idioma];
  const marca = MARCA[idioma];
  const aviso = (vars.manual ? `${AVISO_ATENDIMENTO[idioma]} ${r.aviso}` : r.aviso).split("{marca}").join(marca);
  const logo = `${APP_URL_PADRAO}/logo-fc-claro-192.png`;

  const html = `<!doctype html>
<html lang="${idioma}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="light"><title>${escaparHtml(assunto)}</title></head>
<body style="margin:0;padding:0;background:#f3ecdf;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escaparHtml(titulo || assunto)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f3ecdf">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#fffdf8;border:1px solid #e2d6bf;border-radius:14px">
<tr><td style="background:#0d1a2e;border-radius:14px 14px 0 0;padding:22px 28px" align="left">
<table role="presentation" cellpadding="0" cellspacing="0"><tr>
<td style="padding-right:12px"><img src="${logo}" width="44" height="44" alt="" style="display:block;border:0;border-radius:10px"></td>
<td style="font-family:Georgia,'Times New Roman',serif;font-size:20px;line-height:1.3;color:#f3e6c8;font-weight:bold">${escaparHtml(marca)}</td>
</tr></table>
</td></tr>
<tr><td style="padding:32px 28px 8px;font-family:Arial,Helvetica,sans-serif">
${titulo ? `<h1 style="margin:0 0 20px;font-family:Georgia,'Times New Roman',serif;font-size:26px;line-height:1.3;color:#0d1a2e;font-weight:bold">${escaparHtml(titulo)}</h1>` : ""}
${paragrafos(corpo)}
${botao ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 26px"><tr><td style="background:#0d1a2e;border-radius:10px">
<a href="${escaparHtml(v.link)}" style="display:inline-block;padding:16px 30px;font-family:Arial,Helvetica,sans-serif;font-size:18px;line-height:20px;font-weight:bold;color:#f3e6c8;text-decoration:none;border-radius:10px">${escaparHtml(botao)}</a>
</td></tr></table>
<p style="margin:0 0 24px;font-size:15px;line-height:1.5;color:#4a5263;word-break:break-all">${escaparHtml(v.link)}</p>` : ""}
</td></tr>
<tr><td style="padding:0 28px 28px;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f6f0e3;border-radius:10px"><tr><td style="padding:18px 20px">
<p style="margin:0 0 10px;font-size:17px;line-height:1.5;color:#1d2433;font-weight:bold">${escaparHtml(r.ajuda)}</p>
<p style="margin:0 0 10px;font-size:17px;line-height:1.5"><a href="${escaparHtml(v.whatsapp)}" style="color:#0f6b3a;font-weight:bold;text-decoration:underline">${escaparHtml(r.whatsapp)}</a></p>
<p style="margin:0;font-size:16px;line-height:1.5;color:#3a4252">${escaparHtml(r.responder)}</p>
</td></tr></table>
<p style="margin:20px 0 0;font-size:14px;line-height:1.5;color:#4a5263">${escaparHtml(aviso)}</p>
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  const texto = [
    titulo,
    corpo,
    botao ? `${botao}: ${v.link}` : "",
    `${r.ajuda} ${r.whatsapp}: ${v.whatsapp}`,
    r.responder,
    aviso,
  ].filter(Boolean).join("\n\n");

  return { assunto, html, texto };
}

/** Mensagem livre do Admin: o assunto vira o título; sem botão, a não ser que peça. */
export function conteudoLivre(assunto: string, texto: string, comBotao = false, idioma: IdiomaEmail = "pt-BR"): TextoModelo {
  return { assunto, titulo: assunto, texto, botao: comBotao ? BOAS_VINDAS[idioma].botao : "" };
}
