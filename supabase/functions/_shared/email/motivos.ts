// Motivos dos envios manuais (23/12/2026, Noé). Registro de prova: todo e-mail escrito no Admin guarda
// quem mandou e por quê. Só mensagens de atendimento a quem comprou ou pediu (nada de marketing).

export const MOTIVOS_MANUAIS = [
  { id: "acesso", rotulo: "Ajuda com o acesso ao app" },
  { id: "pedido_cliente", rotulo: "Resposta a um pedido do cliente" },
  { id: "compra", rotulo: "Informação sobre a compra ou a assinatura" },
  { id: "aviso_servico", rotulo: "Aviso de serviço (manutenção, mudança no acesso)" },
  { id: "outro", rotulo: "Outro atendimento (descreva)" },
] as const;
export type MotivoManual = (typeof MOTIVOS_MANUAIS)[number]["id"];

/** "Envio manual por admin@x: Ajuda com o acesso ao app — obs". Null se o motivo não vale. */
export function motivoManual(id: unknown, obs: unknown, admin: string): string | null {
  const m = MOTIVOS_MANUAIS.find((x) => x.id === id);
  if (!m) return null;
  const nota = typeof obs === "string" ? obs.replace(/\s+/g, " ").trim().slice(0, 200) : "";
  if (m.id === "outro" && nota.length < 5) return null;
  return `Envio manual por ${admin}: ${m.rotulo}${nota ? ` — ${nota}` : ""}`;
}
