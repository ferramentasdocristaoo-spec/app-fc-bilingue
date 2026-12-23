// Eventos do Resend → status do envio + registro de prova (23/12/2026, Noé). Sem Deno: o cliente do
// Supabase chega por parâmetro e o vitest testa com um banco falso. Nunca escreve e-mail de cliente no log.
import { registrarEvento, type Supa } from "./fila.ts";
import { avancar, statusDoEvento } from "./status.ts";

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);

/** Só o que serve de prova em cada evento (link clicado, motivo do bounce/falha). */
export function detalheDoEvento(data: unknown): Obj | null {
  if (!isObj(data)) return null;
  const d: Obj = {};
  if (isObj(data.bounce)) d.bounce = { tipo: data.bounce.type ?? null, subtipo: data.bounce.subType ?? null, mensagem: data.bounce.message ?? null, diagnostico: data.bounce.diagnosticCode ?? null };
  if (isObj(data.click)) d.clique = { link: data.click.link ?? null, quando: data.click.timestamp ?? null, navegador: data.click.userAgent ?? null, ip: data.click.ipAddress ?? null };
  if (isObj(data.open)) d.abertura = { quando: data.open.timestamp ?? null, navegador: data.open.userAgent ?? null, ip: data.open.ipAddress ?? null };
  if (isObj(data.failed)) d.falha = { motivo: data.failed.reason ?? null };
  if (isObj(data.suppressed)) d.suprimido = { motivo: data.suppressed.message ?? data.suppressed.type ?? null };
  return Object.keys(d).length ? d : null;
}

export type ResultadoEvento =
  | { ok: true; envio: number; status: string; repetido: boolean }
  | { ok: false; motivo: "ignorado" | "desconhecido" | "banco" };

/** Aplica um evento do webhook (já com a assinatura conferida). */
export async function aplicarEventoResend(sb: Supa, ev: unknown, avisoId: string | null): Promise<ResultadoEvento> {
  if (!isObj(ev)) return { ok: false, motivo: "ignorado" };
  const tipo = String(ev.type ?? "");
  const novo = statusDoEvento(tipo);
  const data = isObj(ev.data) ? ev.data : {};
  const resendId = typeof data.email_id === "string" ? data.email_id : null;
  if (!novo || !resendId) return { ok: false, motivo: "ignorado" };

  const { data: linha, error } = await sb.from("email_envios").select("id, status").eq("resend_id", resendId).maybeSingle();
  if (error) return { ok: false, motivo: "banco" };
  // E-mail que não saiu por aqui (outro sistema na mesma conta do Resend): só confirma.
  if (!linha) return { ok: false, motivo: "desconhecido" };

  const quando = typeof ev.created_at === "string" && !Number.isNaN(Date.parse(ev.created_at)) ? new Date(ev.created_at).toISOString() : new Date().toISOString();
  const reg = await registrarEvento(sb, linha.id, tipo.replace(/^email\./, ""), detalheDoEvento(data), { origem: "resend", ocorreuEm: quando, avisoId });
  if (reg === "repetido") return { ok: true, envio: linha.id, status: linha.status, repetido: true };

  const final = avancar(linha.status, novo);
  const agora = new Date().toISOString();
  const { error: upErr } = await sb.from("email_envios").update({
    evento_em: quando, ...(final !== linha.status ? { status: final, atualizado_em: agora } : {}),
    ...(novo === "devolvido" || novo === "spam" || novo === "falhou" ? { erro: tipo.replace(/^email\./, "") } : {}),
  }).eq("id", linha.id);
  if (upErr) return { ok: false, motivo: "banco" };
  return { ok: true, envio: linha.id, status: final, repetido: false };
}
