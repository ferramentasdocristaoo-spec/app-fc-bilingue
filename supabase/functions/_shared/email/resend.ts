// Cliente do Resend (23/12/2026, Noé): só envio e consulta de status. Sem Deno: o fetch é injetável
// para os testes. A chave vem do secret RESEND_API_KEY e nunca vai para log.
// Docs (conferidas em 23/12/2026): POST https://api.resend.com/emails (from, to, subject, html, text,
// reply_to, tags; header Idempotency-Key, válido 24 h); GET /emails/{id} → last_event.
// Cota do plano Free: 100/dia (dia UTC) e 3.000/mês; erros daily_quota_exceeded / monthly_quota_exceeded.

export const RESEND_API = "https://api.resend.com";

export interface PedidoEnvio {
  de: string;
  para: string;
  responderPara?: string | null;
  assunto: string;
  html: string;
  texto: string;
  tags?: Record<string, string>;
  /** Mesmo valor = o Resend não manda duas vezes (vale 24 h). */
  chave?: string | null;
}

export type ResultadoEnvio =
  | { ok: true; id: string }
  | { ok: false; erro: string; temporario: boolean; status: number; limite?: "dia" | "mes" };

type Fetch = typeof fetch;

/** Tempo limite do pedido (no Deno sempre existe; em ambientes sem AbortSignal.timeout, sem limite). */
const limiteTempo = (ms: number): AbortSignal | undefined =>
  typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function" ? AbortSignal.timeout(ms) : undefined;

/** Tag do Resend só aceita letras ASCII, números, _ e - (até 256). */
export function tagSegura(v: string): string {
  return v.normalize("NFD").replace(/[^A-Za-z0-9_-]/g, "_").slice(0, 256) || "x";
}

export function classificarErro(status: number, corpo: unknown): Omit<Extract<ResultadoEnvio, { ok: false }>, "ok"> {
  const c = (corpo && typeof corpo === "object" ? corpo : {}) as Record<string, unknown>;
  const nome = String(c.name ?? c.type ?? "").toLowerCase();
  const msg = String(c.message ?? "").toLowerCase();
  if (nome.includes("daily_quota") || msg.includes("daily")) return { erro: "limite_diario", temporario: true, status, limite: "dia" };
  if (nome.includes("monthly_quota") || msg.includes("monthly")) return { erro: "limite_mensal", temporario: true, status, limite: "mes" };
  if (status === 429) return { erro: "muitos_pedidos", temporario: true, status };
  if (status >= 500 || status === 0) return { erro: "resend_fora", temporario: true, status };
  if (status === 401 || status === 403) {
    // 403 com domínio não verificado: o remetente @ferramentadocristao.com ainda não foi aprovado no Resend.
    if (msg.includes("domain") || nome.includes("domain")) return { erro: "dominio_nao_verificado", temporario: false, status };
    return { erro: "chave_recusada", temporario: false, status };
  }
  if (status === 422 || status === 400) {
    const emailRuim = nome.includes("invalid_to") || (msg.includes("invalid") && (msg.includes("`to`") || msg.includes("email address")));
    return { erro: emailRuim ? "email_invalido" : "pedido_invalido", temporario: false, status };
  }
  return { erro: "erro_resend", temporario: false, status };
}

export async function enviarResend(apiKey: string, p: PedidoEnvio, f: Fetch = fetch): Promise<ResultadoEnvio> {
  const corpo: Record<string, unknown> = {
    from: p.de, to: [p.para], subject: p.assunto, html: p.html, text: p.texto,
  };
  if (p.responderPara) corpo.reply_to = p.responderPara;
  if (p.tags) corpo.tags = Object.entries(p.tags).map(([name, value]) => ({ name: tagSegura(name), value: tagSegura(value) }));
  const headers: Record<string, string> = { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" };
  if (p.chave) headers["Idempotency-Key"] = p.chave.slice(0, 256);
  let resp: Response;
  try {
    resp = await f(`${RESEND_API}/emails`, { method: "POST", headers, body: JSON.stringify(corpo), signal: limiteTempo(15_000) });
  } catch {
    return { ok: false, erro: "resend_sem_resposta", temporario: true, status: 0 };
  }
  const json = await resp.json().catch(() => null) as Record<string, unknown> | null;
  if (resp.ok && json && typeof json.id === "string") return { ok: true, id: json.id };
  return { ok: false, ...classificarErro(resp.status, json) };
}

/** last_event do Resend (ou null se não deu para consultar). */
export async function consultarResend(apiKey: string, id: string, f: Fetch = fetch): Promise<string | null> {
  try {
    const resp = await f(`${RESEND_API}/emails/${encodeURIComponent(id)}`, {
      headers: { Authorization: `Bearer ${apiKey}` }, signal: limiteTempo(10_000),
    });
    if (!resp.ok) return null;
    const j = await resp.json().catch(() => null) as Record<string, unknown> | null;
    return typeof j?.last_event === "string" ? j.last_event : null;
  } catch {
    return null;
  }
}
