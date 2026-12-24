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

/**
 * Modelos automáticos + "livre" (mensagem escrita na hora no Admin).
 * - Venda (aviso da KawaiPay): boas_vindas, renovacao, cancelamento, suspensa, reativada, atrasada.
 * - Avisos antes da exclusão de quem não renovou (24/12/2026): aviso_exclusao_15 / _7 / _1, mandados pelo
 *   agendador diário (limpeza_config.avisos_ligados), não pelo liga/desliga da venda.
 */
export const MODELOS = [
  "boas_vindas", "renovacao", "cancelamento", "suspensa", "reativada", "atrasada",
  "aviso_exclusao_15", "aviso_exclusao_7", "aviso_exclusao_1",
] as const;
export type ModeloAuto = (typeof MODELOS)[number];
export type Modelo = ModeloAuto | "livre";

/** Modelos ligados a eventos da venda (têm o liga/desliga em email_automaticos). */
export const MODELOS_VENDA = ["boas_vindas", "renovacao", "cancelamento", "suspensa", "reativada", "atrasada"] as const;
export type ModeloVenda = (typeof MODELOS_VENDA)[number];
/** Avisos antes da exclusão: dias que faltam → modelo. */
export const AVISOS_EXCLUSAO = { 15: "aviso_exclusao_15", 7: "aviso_exclusao_7", 1: "aviso_exclusao_1" } as const;
export type ModeloAviso = (typeof AVISOS_EXCLUSAO)[keyof typeof AVISOS_EXCLUSAO];
export function ehModeloAviso(v: unknown): v is ModeloAviso {
  return v === "aviso_exclusao_15" || v === "aviso_exclusao_7" || v === "aviso_exclusao_1";
}

export const NOME_MODELO: Record<Modelo, string> = {
  boas_vindas: "Acesso (boas-vindas)", renovacao: "Renovação", cancelamento: "Cancelamento",
  suspensa: "Assinatura suspensa", reativada: "Assinatura reativada", atrasada: "Pagamento atrasado",
  aviso_exclusao_15: "Aviso: exclusão em 15 dias", aviso_exclusao_7: "Aviso: exclusão em 7 dias", aviso_exclusao_1: "Aviso: exclusão amanhã",
  livre: "Mensagem livre",
};

/** Quando cada modelo sai (texto do Admin). */
export const QUANDO_MODELO: Record<ModeloAuto, string> = {
  boas_vindas: "compra aprovada", renovacao: "assinatura renovada", cancelamento: "assinatura cancelada",
  suspensa: "assinatura suspensa", reativada: "assinatura reativada", atrasada: "assinatura atrasada",
  aviso_exclusao_15: "15 dias antes da exclusão", aviso_exclusao_7: "7 dias antes da exclusão", aviso_exclusao_1: "1 dia antes da exclusão",
};

/**
 * Envio automático ligado por padrão (o Admin pode desligar cada um). Suspensa e reativada são transacionais
 * (ligadas); atrasada fica desligada (a cobrança da KawaiPay já avisa). Os avisos de exclusão não usam esta
 * chave: obedecem a limpeza_config.avisos_ligados (começa desligado).
 */
export const AUTOMATICO_PADRAO: Record<ModeloAuto, boolean> = {
  boas_vindas: true, renovacao: true, cancelamento: false, suspensa: true, reativada: true, atrasada: false,
  aviso_exclusao_15: false, aviso_exclusao_7: false, aviso_exclusao_1: false,
};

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

// Renovação (24/12/2026): o quadro com plano, valor pago, data do pagamento e validade vem logo abaixo do texto.
const RENOVACAO: Record<IdiomaEmail, TextoModelo> = {
  "pt-BR": { assunto: "Sua assinatura foi renovada", titulo: "Assinatura renovada", texto: "{saudacao}\n\nRecebemos o pagamento da renovação da sua assinatura. Seu acesso continua liberado com o e-mail {email}.\n\nOs dados do pagamento estão abaixo. Obrigado por seguir com a gente.", botao: "Abrir o app" },
  "pt-PT": { assunto: "A sua assinatura foi renovada", titulo: "Assinatura renovada", texto: "{saudacao}\n\nRecebemos o pagamento da renovação da sua assinatura. O seu acesso continua ativo com o e-mail {email}.\n\nOs dados do pagamento estão abaixo. Obrigado por continuar connosco.", botao: "Abrir a aplicação" },
  en: { assunto: "Your subscription has been renewed", titulo: "Subscription renewed", texto: "{saudacao}\n\nWe received the payment for your subscription renewal. Your access stays active with the email {email}.\n\nThe payment details are below. Thank you for staying with us.", botao: "Open the app" },
  es: { assunto: "Tu suscripción fue renovada", titulo: "Suscripción renovada", texto: "{saudacao}\n\nRecibimos el pago de la renovación de tu suscripción. Tu acceso sigue activo con el correo {email}.\n\nLos datos del pago están abajo. Gracias por seguir con nosotros.", botao: "Abrir la app" },
  fr: { assunto: "Votre abonnement a été renouvelé", titulo: "Abonnement renouvelé", texto: "{saudacao}\n\nNous avons bien reçu le paiement du renouvellement de votre abonnement. Votre accès reste actif avec l'e-mail {email}.\n\nLe détail du paiement figure ci-dessous. Merci de votre fidélité.", botao: "Ouvrir l'application" },
  de: { assunto: "Ihr Abonnement wurde verlängert", titulo: "Abonnement verlängert", texto: "{saudacao}\n\nWir haben die Zahlung für die Verlängerung Ihres Abonnements erhalten. Ihr Zugang bleibt mit der E-Mail-Adresse {email} aktiv.\n\nDie Zahlungsdaten finden Sie unten. Danke, dass Sie dabeibleiben.", botao: "App öffnen" },
  it: { assunto: "Il tuo abbonamento è stato rinnovato", titulo: "Abbonamento rinnovato", texto: "{saudacao}\n\nAbbiamo ricevuto il pagamento del rinnovo del tuo abbonamento. Il tuo accesso resta attivo con l'e-mail {email}.\n\nTrovi i dati del pagamento qui sotto. Grazie per essere ancora con noi.", botao: "Apri l'app" },
};

// Assinatura suspensa (Pix/boleto da renovação vencido): acesso pausado, nada apagado. Botão leva ao pagamento.
const SUSPENSA: Record<IdiomaEmail, TextoModelo> = {
  "pt-BR": { assunto: "Seu acesso está pausado: falta o pagamento da renovação", titulo: "Seu acesso está pausado", texto: "{saudacao}\n\nNão identificamos o pagamento da renovação da sua assinatura, por isso o seu acesso ao {marca} está pausado.\n\nFique tranquilo: nada foi apagado. Assim que o pagamento for feito, o acesso volta com tudo como estava.\n\nPara voltar a usar, faça o pagamento pelo botão abaixo com o mesmo e-mail ({email}).", botao: "Pagar e voltar a usar" },
  "pt-PT": { assunto: "O seu acesso está em pausa: falta o pagamento da renovação", titulo: "O seu acesso está em pausa", texto: "{saudacao}\n\nNão identificámos o pagamento da renovação da sua assinatura, por isso o seu acesso às {marca} está em pausa.\n\nFique descansado: nada foi apagado. Assim que o pagamento for feito, o acesso volta com tudo como estava.\n\nPara voltar a usar, faça o pagamento no botão abaixo com o mesmo e-mail ({email}).", botao: "Pagar e voltar a usar" },
  en: { assunto: "Your access is paused: renewal payment missing", titulo: "Your access is paused", texto: "{saudacao}\n\nWe could not find the payment for your subscription renewal, so your {marca} access is paused.\n\nDon't worry: nothing has been deleted. As soon as the payment is made, your access comes back with everything as it was.\n\nTo use the app again, make the payment with the button below using the same email ({email}).", botao: "Pay and continue" },
  es: { assunto: "Tu acceso está en pausa: falta el pago de la renovación", titulo: "Tu acceso está en pausa", texto: "{saudacao}\n\nNo identificamos el pago de la renovación de tu suscripción, por eso tu acceso a {marca} está en pausa.\n\nTranquilo: no se borró nada. En cuanto se haga el pago, el acceso vuelve con todo como estaba.\n\nPara volver a usarla, haz el pago con el botón de abajo y el mismo correo ({email}).", botao: "Pagar y volver a usar" },
  fr: { assunto: "Votre accès est suspendu : paiement du renouvellement manquant", titulo: "Votre accès est suspendu", texto: "{saudacao}\n\nNous n'avons pas trouvé le paiement du renouvellement de votre abonnement : votre accès à {marca} est donc suspendu.\n\nRassurez-vous : rien n'a été supprimé. Dès que le paiement est effectué, l'accès revient avec tout ce que vous aviez.\n\nPour continuer, effectuez le paiement avec le bouton ci-dessous et le même e-mail ({email}).", botao: "Payer et continuer" },
  de: { assunto: "Ihr Zugang ist pausiert: Zahlung der Verlängerung fehlt", titulo: "Ihr Zugang ist pausiert", texto: "{saudacao}\n\nWir konnten die Zahlung für die Verlängerung Ihres Abonnements nicht feststellen. Ihr Zugang zu {marca} ist deshalb pausiert.\n\nKeine Sorge: Es wurde nichts gelöscht. Sobald die Zahlung eingeht, ist Ihr Zugang wieder da, mit allem wie zuvor.\n\nUm die App wieder zu nutzen, zahlen Sie über die Schaltfläche unten mit derselben E-Mail-Adresse ({email}).", botao: "Bezahlen und weitermachen" },
  it: { assunto: "Il tuo accesso è in pausa: manca il pagamento del rinnovo", titulo: "Il tuo accesso è in pausa", texto: "{saudacao}\n\nNon abbiamo trovato il pagamento del rinnovo del tuo abbonamento, quindi il tuo accesso a {marca} è in pausa.\n\nStai tranquillo: non è stato cancellato nulla. Appena il pagamento sarà fatto, l'accesso torna con tutto com'era.\n\nPer tornare a usare l'app, paga con il pulsante qui sotto usando la stessa e-mail ({email}).", botao: "Paga e continua" },
};

// Assinatura reativada (pagou depois da suspensão): o quadro mostra a validade nova.
const REATIVADA: Record<IdiomaEmail, TextoModelo> = {
  "pt-BR": { assunto: "Pagamento recebido: seu acesso voltou", titulo: "Seu acesso voltou", texto: "{saudacao}\n\nRecebemos o seu pagamento e o seu acesso ao {marca} já está liberado de novo, com tudo como estava.\n\nÉ só abrir o app com o e-mail {email}.", botao: "Abrir o app" },
  "pt-PT": { assunto: "Pagamento recebido: o seu acesso voltou", titulo: "O seu acesso voltou", texto: "{saudacao}\n\nRecebemos o seu pagamento e o seu acesso às {marca} já está ativo de novo, com tudo como estava.\n\nBasta abrir a aplicação com o e-mail {email}.", botao: "Abrir a aplicação" },
  en: { assunto: "Payment received: your access is back", titulo: "Your access is back", texto: "{saudacao}\n\nWe received your payment and your {marca} access is active again, with everything as it was.\n\nJust open the app with the email {email}.", botao: "Open the app" },
  es: { assunto: "Pago recibido: tu acceso volvió", titulo: "Tu acceso volvió", texto: "{saudacao}\n\nRecibimos tu pago y tu acceso a {marca} ya está activo de nuevo, con todo como estaba.\n\nSolo abre la app con el correo {email}.", botao: "Abrir la app" },
  fr: { assunto: "Paiement reçu : votre accès est rétabli", titulo: "Votre accès est rétabli", texto: "{saudacao}\n\nNous avons bien reçu votre paiement et votre accès à {marca} est de nouveau actif, avec tout ce que vous aviez.\n\nIl suffit d'ouvrir l'application avec l'e-mail {email}.", botao: "Ouvrir l'application" },
  de: { assunto: "Zahlung erhalten: Ihr Zugang ist wieder aktiv", titulo: "Ihr Zugang ist wieder aktiv", texto: "{saudacao}\n\nWir haben Ihre Zahlung erhalten. Ihr Zugang zu {marca} ist wieder aktiv, mit allem wie zuvor.\n\nÖffnen Sie einfach die App mit der E-Mail-Adresse {email}.", botao: "App öffnen" },
  it: { assunto: "Pagamento ricevuto: il tuo accesso è tornato", titulo: "Il tuo accesso è tornato", texto: "{saudacao}\n\nAbbiamo ricevuto il tuo pagamento e il tuo accesso a {marca} è di nuovo attivo, con tutto com'era.\n\nBasta aprire l'app con l'e-mail {email}.", botao: "Apri l'app" },
};

// Pagamento atrasado: modelo pronto, envio automático DESLIGADO (a cobrança da KawaiPay já avisa).
const ATRASADA: Record<IdiomaEmail, TextoModelo> = {
  "pt-BR": { assunto: "Não conseguimos concluir o pagamento da renovação", titulo: "Pagamento pendente", texto: "{saudacao}\n\nNão conseguimos concluir o pagamento da renovação da sua assinatura. Por enquanto, o seu acesso continua liberado.\n\nSe quiser resolver agora, é só pagar pelo botão abaixo com o mesmo e-mail ({email}).", botao: "Pagar agora" },
  "pt-PT": { assunto: "Não conseguimos concluir o pagamento da renovação", titulo: "Pagamento pendente", texto: "{saudacao}\n\nNão conseguimos concluir o pagamento da renovação da sua assinatura. Por agora, o seu acesso continua ativo.\n\nSe quiser resolver já, basta pagar no botão abaixo com o mesmo e-mail ({email}).", botao: "Pagar agora" },
  en: { assunto: "We couldn't complete your renewal payment", titulo: "Payment pending", texto: "{saudacao}\n\nWe couldn't complete the payment for your subscription renewal. For now, your access stays active.\n\nIf you'd like to sort it out now, just pay with the button below using the same email ({email}).", botao: "Pay now" },
  es: { assunto: "No pudimos completar el pago de la renovación", titulo: "Pago pendiente", texto: "{saudacao}\n\nNo pudimos completar el pago de la renovación de tu suscripción. Por ahora, tu acceso sigue activo.\n\nSi quieres resolverlo ya, solo paga con el botón de abajo y el mismo correo ({email}).", botao: "Pagar ahora" },
  fr: { assunto: "Le paiement de votre renouvellement n'a pas abouti", titulo: "Paiement en attente", texto: "{saudacao}\n\nLe paiement du renouvellement de votre abonnement n'a pas pu être effectué. Pour l'instant, votre accès reste actif.\n\nSi vous souhaitez régler cela maintenant, il suffit de payer avec le bouton ci-dessous et le même e-mail ({email}).", botao: "Payer maintenant" },
  de: { assunto: "Die Zahlung Ihrer Verlängerung ist nicht durchgegangen", titulo: "Zahlung ausstehend", texto: "{saudacao}\n\nDie Zahlung für die Verlängerung Ihres Abonnements konnte nicht abgeschlossen werden. Vorerst bleibt Ihr Zugang aktiv.\n\nWenn Sie es gleich erledigen möchten, zahlen Sie einfach über die Schaltfläche unten mit derselben E-Mail-Adresse ({email}).", botao: "Jetzt bezahlen" },
  it: { assunto: "Non siamo riusciti a completare il pagamento del rinnovo", titulo: "Pagamento in sospeso", texto: "{saudacao}\n\nNon siamo riusciti a completare il pagamento del rinnovo del tuo abbonamento. Per ora il tuo accesso resta attivo.\n\nSe vuoi sistemare subito, basta pagare con il pulsante qui sotto usando la stessa e-mail ({email}).", botao: "Paga ora" },
};

// Avisos antes da exclusão (24/12/2026, regra do dono): 15, 7 e 1 dia antes. Texto neutro, sem pressão.
// {valido_ate} = quando o acesso terminou · {data_exclusao} = dia em que a conta será apagada.
function avisoDias(n: 15 | 7): Record<IdiomaEmail, TextoModelo> {
  return {
    "pt-BR": { assunto: `Seu acesso ao {marca} será excluído em ${n} dias`, titulo: `Seu acesso será excluído em ${n} dias`, texto: `{saudacao}\n\nO seu acesso ao {marca} terminou em {valido_ate} e ainda não foi renovado.\n\nEm ${n} dias, no dia {data_exclusao}, o seu acesso será excluído e você perderá todos os seus dados no aplicativo.\n\nSe quiser continuar, é só renovar pelo botão abaixo com o mesmo e-mail ({email}). Renovando antes dessa data, nada se perde.\n\nSe não quiser renovar, não precisa fazer nada. Obrigado por ter usado o {marca}.`, botao: "Renovar agora" },
    "pt-PT": { assunto: `O seu acesso às {marca} será eliminado dentro de ${n} dias`, titulo: `O seu acesso será eliminado dentro de ${n} dias`, texto: `{saudacao}\n\nO seu acesso às {marca} terminou a {valido_ate} e ainda não foi renovado.\n\nDentro de ${n} dias, a {data_exclusao}, o seu acesso será eliminado e perderá todos os seus dados na aplicação.\n\nSe quiser continuar, basta renovar no botão abaixo com o mesmo e-mail ({email}). Renovando antes dessa data, não perde nada.\n\nSe não quiser renovar, não precisa de fazer nada. Obrigado por ter usado as {marca}.`, botao: "Renovar agora" },
    en: { assunto: `Your {marca} access will be deleted in ${n} days`, titulo: `Your access will be deleted in ${n} days`, texto: `{saudacao}\n\nYour {marca} access ended on {valido_ate} and has not been renewed yet.\n\nIn ${n} days, on {data_exclusao}, your access will be deleted and you will lose all your data in the app.\n\nIf you'd like to continue, just renew with the button below using the same email ({email}). If you renew before that date, nothing is lost.\n\nIf you don't want to renew, you don't need to do anything. Thank you for using {marca}.`, botao: "Renew now" },
    es: { assunto: `Tu acceso a {marca} se eliminará en ${n} días`, titulo: `Tu acceso se eliminará en ${n} días`, texto: `{saudacao}\n\nTu acceso a {marca} terminó el {valido_ate} y todavía no se renovó.\n\nEn ${n} días, el {data_exclusao}, tu acceso será eliminado y perderás todos tus datos en la aplicación.\n\nSi quieres continuar, solo renueva con el botón de abajo y el mismo correo ({email}). Si renuevas antes de esa fecha, no se pierde nada.\n\nSi no quieres renovar, no tienes que hacer nada. Gracias por usar {marca}.`, botao: "Renovar ahora" },
    fr: { assunto: `Votre accès à {marca} sera supprimé dans ${n} jours`, titulo: `Votre accès sera supprimé dans ${n} jours`, texto: `{saudacao}\n\nVotre accès à {marca} a pris fin le {valido_ate} et n'a pas encore été renouvelé.\n\nDans ${n} jours, le {data_exclusao}, votre accès sera supprimé et vous perdrez toutes vos données dans l'application.\n\nPour continuer, il suffit de renouveler avec le bouton ci-dessous et le même e-mail ({email}). En renouvelant avant cette date, vous ne perdez rien.\n\nSi vous ne souhaitez pas renouveler, vous n'avez rien à faire. Merci d'avoir utilisé {marca}.`, botao: "Renouveler maintenant" },
    de: { assunto: `Ihr Zugang zu {marca} wird in ${n} Tagen gelöscht`, titulo: `Ihr Zugang wird in ${n} Tagen gelöscht`, texto: `{saudacao}\n\nIhr Zugang zu {marca} ist am {valido_ate} abgelaufen und wurde noch nicht verlängert.\n\nIn ${n} Tagen, am {data_exclusao}, wird Ihr Zugang gelöscht und Sie verlieren alle Ihre Daten in der App.\n\nWenn Sie weitermachen möchten, verlängern Sie einfach über die Schaltfläche unten mit derselben E-Mail-Adresse ({email}). Wenn Sie vor diesem Datum verlängern, geht nichts verloren.\n\nWenn Sie nicht verlängern möchten, müssen Sie nichts tun. Danke, dass Sie {marca} genutzt haben.`, botao: "Jetzt verlängern" },
    it: { assunto: `Il tuo accesso a {marca} sarà eliminato tra ${n} giorni`, titulo: `Il tuo accesso sarà eliminato tra ${n} giorni`, texto: `{saudacao}\n\nIl tuo accesso a {marca} è terminato il {valido_ate} e non è ancora stato rinnovato.\n\nTra ${n} giorni, il {data_exclusao}, il tuo accesso sarà eliminato e perderai tutti i tuoi dati nell'app.\n\nSe vuoi continuare, basta rinnovare con il pulsante qui sotto usando la stessa e-mail ({email}). Rinnovando prima di quella data, non perdi nulla.\n\nSe non vuoi rinnovare, non devi fare nulla. Grazie per aver usato {marca}.`, botao: "Rinnova ora" },
  };
}

const AVISO_1: Record<IdiomaEmail, TextoModelo> = {
  "pt-BR": { assunto: "Amanhã a sua conta no {marca} será excluída", titulo: "Amanhã a sua conta será excluída", texto: "{saudacao}\n\nAmanhã a sua conta será completamente excluída e você perderá tudo o que deixou salvo no aplicativo.\n\nO seu acesso terminou em {valido_ate}. Se quiser continuar, ainda dá tempo: renove hoje pelo botão abaixo com o mesmo e-mail ({email}).\n\nSe preferir não renovar, agradecemos por ter caminhado com a gente até aqui.", botao: "Renovar agora" },
  "pt-PT": { assunto: "Amanhã a sua conta nas {marca} será eliminada", titulo: "Amanhã a sua conta será eliminada", texto: "{saudacao}\n\nAmanhã a sua conta será completamente eliminada e perderá tudo o que deixou guardado na aplicação.\n\nO seu acesso terminou a {valido_ate}. Se quiser continuar, ainda vai a tempo: renove hoje no botão abaixo com o mesmo e-mail ({email}).\n\nSe preferir não renovar, agradecemos por ter caminhado connosco até aqui.", botao: "Renovar agora" },
  en: { assunto: "Tomorrow your {marca} account will be deleted", titulo: "Tomorrow your account will be deleted", texto: "{saudacao}\n\nTomorrow your account will be completely deleted and you will lose everything you saved in the app.\n\nYour access ended on {valido_ate}. If you'd like to continue, there is still time: renew today with the button below using the same email ({email}).\n\nIf you prefer not to renew, thank you for walking with us this far.", botao: "Renew now" },
  es: { assunto: "Mañana tu cuenta en {marca} será eliminada", titulo: "Mañana tu cuenta será eliminada", texto: "{saudacao}\n\nMañana tu cuenta será eliminada por completo y perderás todo lo que guardaste en la aplicación.\n\nTu acceso terminó el {valido_ate}. Si quieres continuar, todavía hay tiempo: renueva hoy con el botón de abajo y el mismo correo ({email}).\n\nSi prefieres no renovar, gracias por haber caminado con nosotros hasta aquí.", botao: "Renovar ahora" },
  fr: { assunto: "Demain, votre compte {marca} sera supprimé", titulo: "Demain, votre compte sera supprimé", texto: "{saudacao}\n\nDemain, votre compte sera entièrement supprimé et vous perdrez tout ce que vous avez enregistré dans l'application.\n\nVotre accès a pris fin le {valido_ate}. Pour continuer, il est encore temps : renouvelez aujourd'hui avec le bouton ci-dessous et le même e-mail ({email}).\n\nSi vous préférez ne pas renouveler, merci d'avoir cheminé avec nous jusqu'ici.", botao: "Renouveler maintenant" },
  de: { assunto: "Morgen wird Ihr Konto bei {marca} gelöscht", titulo: "Morgen wird Ihr Konto gelöscht", texto: "{saudacao}\n\nMorgen wird Ihr Konto vollständig gelöscht und Sie verlieren alles, was Sie in der App gespeichert haben.\n\nIhr Zugang ist am {valido_ate} abgelaufen. Wenn Sie weitermachen möchten, ist noch Zeit: Verlängern Sie heute über die Schaltfläche unten mit derselben E-Mail-Adresse ({email}).\n\nWenn Sie nicht verlängern möchten, danken wir Ihnen, dass Sie diesen Weg mit uns gegangen sind.", botao: "Jetzt verlängern" },
  it: { assunto: "Domani il tuo account su {marca} sarà eliminato", titulo: "Domani il tuo account sarà eliminato", texto: "{saudacao}\n\nDomani il tuo account sarà eliminato completamente e perderai tutto ciò che hai salvato nell'app.\n\nIl tuo accesso è terminato il {valido_ate}. Se vuoi continuare, sei ancora in tempo: rinnova oggi con il pulsante qui sotto usando la stessa e-mail ({email}).\n\nSe preferisci non rinnovare, grazie per aver camminato con noi fin qui.", botao: "Rinnova ora" },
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
  suspensa: SUSPENSA, reativada: REATIVADA, atrasada: ATRASADA,
  aviso_exclusao_15: avisoDias(15), aviso_exclusao_7: avisoDias(7), aviso_exclusao_1: AVISO_1,
};

/**
 * O que vai na fila além do texto do modelo (24/12/2026): o link do botão da pessoa (ex.: checkout do plano
 * dela), os valores dos marcadores de assinatura e o quadro de dados (plano, valor, data, validade).
 */
export interface ConteudoEnvio extends TextoModelo {
  link?: string;
  dados?: Partial<Record<MarcadorDados, string>>;
  resumo?: [string, string][];
}
/** Marcadores preenchidos com dados da pessoa (não editáveis no Admin): datas já no formato do idioma. */
export const MARCADORES_DADOS = ["valido_ate", "data_exclusao", "plano", "valor", "data_pagamento"] as const;
export type MarcadorDados = (typeof MARCADORES_DADOS)[number];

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
  /** Valores de {valido_ate}, {data_exclusao}, {plano}, {valor}, {data_pagamento}. */
  dados?: Partial<Record<MarcadorDados, string>>;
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

function preencher(texto: string, idioma: IdiomaEmail, v: Required<Omit<Variaveis, "nome" | "manual" | "dados">> & { nome: string; dados?: Variaveis["dados"] }): string {
  const [comNome, semNome] = SAUDACAO[idioma];
  const saudacao = (v.nome ? comNome : semNome).replace("{nome}", v.nome);
  const mapa: Record<string, string> = {
    saudacao, nome: v.nome, email: v.email, link: v.link, whatsapp: v.whatsapp, suporte_email: v.suporteEmail, marca: MARCA[idioma],
  };
  for (const k of MARCADORES_DADOS) mapa[k] = String(v.dados?.[k] ?? "").replace(/[{}]/g, "");
  return texto.replace(/\{(saudacao|nome|email|link|whatsapp|suporte_email|marca|valido_ate|data_exclusao|plano|valor|data_pagamento)\}/g, (_, k: string) => mapa[k] ?? "");
}

/** Quadro de dados (plano, valor pago, data, validade) em tabela, no mesmo visual do e-mail. */
function quadroResumo(linhas: [string, string][] | undefined): string {
  const validas = (linhas ?? []).filter((l) => Array.isArray(l) && l[0] && l[1]).slice(0, 8);
  if (!validas.length) return "";
  const tr = validas.map(([k, v]) => `<tr><td style="padding:6px 0;font-size:16px;line-height:1.4;color:#4a5263">${escaparHtml(String(k))}</td><td align="right" style="padding:6px 0 6px 12px;font-size:16px;line-height:1.4;color:#0d1a2e;font-weight:bold">${escaparHtml(String(v))}</td></tr>`).join("\n");
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;background:#f6f0e3;border:1px solid #e2d6bf;border-radius:10px"><tr><td style="padding:14px 18px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0">
${tr}
</table>
</td></tr></table>`;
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
export function montarEmail(conteudo: TextoModelo | ConteudoEnvio, idioma: IdiomaEmail, vars: Variaveis): EmailPronto {
  const extra = conteudo as ConteudoEnvio;
  // Link próprio do envio (ex.: checkout do plano da pessoa) só se for https.
  const linkProprio = typeof extra.link === "string" && /^https:\/\/[^\s"'<>]+$/.test(extra.link) ? extra.link : "";
  const v = {
    nome: primeiroNome(vars.nome),
    email: String(vars.email ?? "").trim(),
    link: linkProprio || vars.link || APP_URL_PADRAO,
    dados: { ...(extra.dados ?? {}), ...(vars.dados ?? {}) },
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
${quadroResumo(extra.resumo)}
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
    (extra.resumo ?? []).filter((l) => Array.isArray(l) && l[0] && l[1]).map(([k, val]) => `${k}: ${val}`).join("\n"),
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
