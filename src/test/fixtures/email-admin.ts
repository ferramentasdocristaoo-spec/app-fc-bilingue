// Dados de exemplo da aba "E-mail" (testes e prints). Endereços fictícios.
const h = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
export const ENVIOS_EXEMPLO = [
  { id: 41, criado_em: h(4), tipo: "boas_vindas", origem: "venda", idioma: "pt-BR", para: "joana.almeida@exemplo.com", nome: "Joana", assunto: "Seu acesso ao Ferramentas do Cristão está liberado", status: "aberto", erro: null, tentativas: 1, enviado_em: h(4), evento_em: h(2), criado_por: "venda", reenvio_de: null, noResend: true, motivo: "Compra aprovada na KawaiPay — pedido 8f2c · plano br_anual" },
  { id: 40, criado_em: h(35), tipo: "boas_vindas", origem: "venda", idioma: "es", para: "carlos.mendez@exemplo.com", nome: "Carlos", assunto: "Tu acceso a Herramientas del Cristiano está listo", status: "entregue", erro: null, tentativas: 1, enviado_em: h(35), evento_em: h(34), criado_por: "venda", reenvio_de: null, noResend: true, motivo: "Compra aprovada na KawaiPay — pedido 77a1 · plano intl_mensal" },
  { id: 39, criado_em: h(90), tipo: "livre", origem: "admin", idioma: "pt-BR", para: "pr.marcos@exemplo.com", nome: "Marcos", assunto: "Seu acesso ao app", status: "enviado", erro: null, tentativas: 1, enviado_em: h(90), evento_em: h(90), criado_por: "dono@exemplo.com", reenvio_de: null, noResend: true, motivo: "Envio manual por dono@exemplo.com: Ajuda com o acesso ao app" },
  { id: 38, criado_em: h(60 * 26), tipo: "renovacao", origem: "venda", idioma: "en", para: "john.doe@exemplo.com", nome: null, assunto: "Your Christian Tools subscription was renewed", status: "devolvido", erro: "bounced", tentativas: 1, enviado_em: h(60 * 26), evento_em: h(60 * 26), criado_por: "venda", reenvio_de: null, noResend: true, motivo: "Renovação da assinatura na KawaiPay — assinatura s-12 (renovação 2)" },
  { id: 37, criado_em: h(60 * 50), tipo: "boas_vindas", origem: "venda", idioma: "fr", para: "marie.dubois@exemplo.com", nome: "Marie", assunto: "Votre accès à Outils du Chrétien est prêt", status: "spam", erro: "complained", tentativas: 1, enviado_em: h(60 * 50), evento_em: h(60 * 49), criado_por: "venda", reenvio_de: null, noResend: true, motivo: "Compra aprovada na KawaiPay — pedido 5d0e · plano intl_anual" },
];
export const STATUS_EXEMPLO = {
  ok: true, configurado: true, webhook: true, remetente: "Ferramentas do Cristão <noreply@ferramentadocristao.com>",
  responderPara: "ferramentasdocristaoo@gmail.com", appUrl: "https://app.ferramentadocristao.com",
  cota: { dia: 83, mes: 412, limiteDia: 100, limiteMes: 3000 }, fila: 0, falhas7d: 1,
  automaticos: { boas_vindas: true, renovacao: true, cancelamento: false },
};
export const DETALHE_EXEMPLO = {
  ok: true,
  envio: { ...ENVIOS_EXEMPLO[0], referencia: "pedido 8f2c", remetente: STATUS_EXEMPLO.remetente, responder_para: STATUS_EXEMPLO.responderPara, assunto_enviado: ENVIOS_EXEMPLO[0].assunto, confirmou_spam: false, resendId: "4ef9a417-02e9-4d39-ad75-9611e0fcc33c" },
  eventos: [
    { id: 1, tipo: "criado", ocorreu_em: h(4.2), registrado_em: h(4.2), origem: "sistema", detalhe: { motivo: "Compra aprovada na KawaiPay — pedido 8f2c · plano br_anual", por: "venda" } },
    { id: 2, tipo: "aceito", ocorreu_em: h(4.1), registrado_em: h(4.1), origem: "sistema", detalhe: { resend_id: "4ef9a417-02e9-4d39-ad75-9611e0fcc33c" } },
    { id: 3, tipo: "sent", ocorreu_em: h(4), registrado_em: h(4), origem: "resend", detalhe: null },
    { id: 4, tipo: "delivered", ocorreu_em: h(3.9), registrado_em: h(3.9), origem: "resend", detalhe: null },
    { id: 5, tipo: "opened", ocorreu_em: h(2), registrado_em: h(2), origem: "resend", detalhe: null },
  ],
  endereco: { spam: false, spamEm: null, devolvido: false, devolvidoEm: null },
};
