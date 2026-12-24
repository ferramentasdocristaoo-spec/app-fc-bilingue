// Tiques no estilo WhatsApp para o status de cada e-mail (23/12/2026, Noé). Lógica pura, testada no vitest.
//   ✓ cinza = enviado (o Resend aceitou) · ✓✓ cinza = entregue · ✓✓ azul = aberto ou clicado
//   relógio = na fila / enviando · alerta vermelho = não entregue, falhou ou marcado como spam.

export type Tique =
  | { tipo: "fila"; rotulo: string }
  | { tipo: "tique"; n: 1 | 2; azul: boolean; rotulo: string }
  | { tipo: "alerta"; grave: boolean; rotulo: string };

export function tiqueDoStatus(status: string | null | undefined): Tique {
  switch (status) {
    case "na_fila": return { tipo: "fila", rotulo: "Na fila" };
    case "enviando": return { tipo: "fila", rotulo: "Enviando" };
    case "enviado": return { tipo: "tique", n: 1, azul: false, rotulo: "Enviado" };
    case "atrasado": return { tipo: "tique", n: 1, azul: false, rotulo: "Enviado (entrega atrasada)" };
    case "entregue": return { tipo: "tique", n: 2, azul: false, rotulo: "Entregue" };
    case "aberto": return { tipo: "tique", n: 2, azul: true, rotulo: "Aberto" };
    case "clicado": return { tipo: "tique", n: 2, azul: true, rotulo: "Aberto e clicou no link" };
    case "devolvido": return { tipo: "alerta", grave: false, rotulo: "Não entregue" };
    case "spam": return { tipo: "alerta", grave: true, rotulo: "Marcado como spam" };
    case "falhou": return { tipo: "alerta", grave: false, rotulo: "Falhou" };
    case "cancelado": return { tipo: "fila", rotulo: "Cancelado (não precisou sair: a pessoa renovou)" };
    default: return { tipo: "fila", rotulo: String(status ?? "—") };
  }
}

/** Nome de cada linha do registro de prova (email_eventos.tipo). */
export const NOME_EVENTO: Record<string, string> = {
  criado: "Entrou na fila", aceito: "Aceito pelo Resend (saiu do FC)", adiado: "Adiado pelo limite do Resend",
  falha_envio: "Falha ao enviar", sent: "Enviado pelo Resend", delivered: "Entregue na caixa do destinatário",
  delivery_delayed: "Entrega atrasada", opened: "Aberto", clicked: "Clicou no link", bounced: "Não entregue (devolvido)",
  complained: "Marcado como spam pelo destinatário", failed: "Falhou no Resend", suppressed: "Bloqueado pelo Resend (endereço suprimido)",
  canceled: "Cancelado", scheduled: "Agendado", cancelado: "Cancelado antes de sair (a pessoa renovou ou o aviso foi desligado)",
  consulta_entregue: "Entregue (visto na consulta ao Resend)", consulta_aberto: "Aberto (visto na consulta ao Resend)",
  consulta_clicado: "Clicou (visto na consulta ao Resend)", consulta_devolvido: "Não entregue (visto na consulta ao Resend)",
  consulta_spam: "Spam (visto na consulta ao Resend)", consulta_falhou: "Falhou (visto na consulta ao Resend)",
  consulta_atrasado: "Entrega atrasada (vista na consulta ao Resend)", consulta_enviado: "Enviado (visto na consulta ao Resend)",
};
export const nomeEvento = (t: string) => NOME_EVENTO[t] ?? t;

export const ORIGEM_ROTULO: Record<string, string> = { venda: "Venda", admin: "Manual", reenvio: "Reenvio", automatico: "Automático (aviso de exclusão)" };

/** Motivo do erro em português claro. */
export const ERRO_ENVIO: Record<string, string> = {
  limite_diario: "Limite do dia no Resend (100). Sai amanhã sozinho.",
  limite_mensal: "Limite do mês no Resend (3.000). Sai no mês que vem.",
  muitos_pedidos: "Resend ocupado. Tenta de novo sozinho.",
  resend_fora: "Resend fora do ar. Tenta de novo sozinho.",
  resend_sem_resposta: "Resend não respondeu. Tenta de novo sozinho.",
  dominio_nao_verificado: "O domínio ferramentadocristao.com ainda não foi verificado no Resend.",
  chave_recusada: "O Resend recusou a chave (RESEND_API_KEY).",
  email_invalido: "Endereço de e-mail inválido.",
  pedido_invalido: "O Resend recusou o pedido.",
  erro_resend: "Erro no Resend.",
  bounced: "O servidor do destinatário devolveu o e-mail.",
  complained: "O destinatário marcou como spam.",
  failed: "O Resend não conseguiu enviar.",
  suppressed: "O Resend bloqueou: este endereço já devolveu ou marcou spam antes.",
};
