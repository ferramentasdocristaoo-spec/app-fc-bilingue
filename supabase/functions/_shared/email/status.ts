// Status dos envios, cota do Resend e assinatura do webhook (23/12/2026, Noé). Lógica pura, testada no vitest.

export const STATUS = ["na_fila", "enviando", "enviado", "atrasado", "entregue", "aberto", "clicado", "devolvido", "falhou", "spam", "cancelado"] as const;
export type StatusEnvio = (typeof STATUS)[number];

export const STATUS_ROTULO: Record<StatusEnvio, string> = {
  na_fila: "Na fila", enviando: "Enviando", enviado: "Enviado", atrasado: "Atrasado", entregue: "Entregue",
  aberto: "Aberto", clicado: "Clicado", devolvido: "Não entregue", falhou: "Falhou", spam: "Marcado como spam", cancelado: "Cancelado (não precisou sair)",
};

/** Ordem do avanço: um evento atrasado (ex.: "delivered" chegando depois de "opened") não faz o status voltar. */
const ORDEM: Record<StatusEnvio, number> = {
  na_fila: 0, enviando: 1, enviado: 2, atrasado: 3, entregue: 4, aberto: 5, clicado: 6, devolvido: 7, falhou: 7, spam: 8, cancelado: 9,
};

export function avancar(atual: string | null | undefined, novo: StatusEnvio): StatusEnvio {
  const a = (STATUS as readonly string[]).includes(String(atual)) ? (atual as StatusEnvio) : "na_fila";
  return ORDEM[novo] >= ORDEM[a] ? novo : a;
}

/** Evento do webhook (email.delivered…) ou last_event da API (delivered…) → status do painel. */
export function statusDoEvento(evento: string | null | undefined): StatusEnvio | null {
  const e = String(evento ?? "").replace(/^email\./, "");
  switch (e) {
    case "sent": case "queued": case "scheduled": return "enviado";
    case "delivery_delayed": return "atrasado";
    case "delivered": return "entregue";
    case "opened": return "aberto";
    case "clicked": return "clicado";
    case "bounced": case "suppressed": return "devolvido";
    case "failed": case "canceled": return "falhou";
    case "complained": return "spam";
    default: return null;
  }
}

/** Status que ainda podem mudar no Resend (vale consultar de novo). */
export const AINDA_MUDA: StatusEnvio[] = ["enviado", "atrasado", "entregue"];

export const COTA = { dia: 100, mes: 3000, aviso: 0.8 } as const;

/** Início do dia e do mês em UTC (o Resend conta a cota diária pelo dia UTC). */
export function iniciosUtc(agora: Date = new Date()) {
  const dia = new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), agora.getUTCDate()));
  const mes = new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth(), 1));
  const amanha = new Date(dia.getTime() + 86_400_000);
  return { dia: dia.toISOString(), mes: mes.toISOString(), amanha: amanha.toISOString() };
}

export type NivelCota = "ok" | "perto" | "esgotado";
export function nivelCota(usados: number, limite: number): NivelCota {
  if (usados >= limite) return "esgotado";
  if (usados >= Math.floor(limite * COTA.aviso)) return "perto";
  return "ok";
}

/** Espera até a próxima tentativa: 1, 5, 15, 60 min, 6 h. */
export function esperaTentativa(tentativas: number): number {
  const passos = [60_000, 5 * 60_000, 15 * 60_000, 60 * 60_000, 6 * 3_600_000];
  return passos[Math.min(Math.max(tentativas - 1, 0), passos.length - 1)];
}
export const MAX_TENTATIVAS = 6;

// ---------- Assinatura do webhook (Svix, usado pelo Resend) ----------
// Cabeçalhos svix-id, svix-timestamp, svix-signature ("v1,<base64> v1,<base64>…").
// Conteúdo assinado: "<id>.<timestamp>.<corpo cru>", HMAC-SHA256 com o segredo (base64 depois de "whsec_").

function b64ParaBytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesParaB64(b: ArrayBuffer): string {
  let s = "";
  for (const x of new Uint8Array(b)) s += String.fromCharCode(x);
  return btoa(s);
}
function iguais(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export async function assinarSvix(segredo: string, id: string, ts: string, corpo: string): Promise<string> {
  const chave = await crypto.subtle.importKey("raw", b64ParaBytes(segredo.replace(/^whsec_/, "")), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", chave, new TextEncoder().encode(`${id}.${ts}.${corpo}`));
  return bytesParaB64(sig);
}

export async function verificarSvix(
  segredo: string, cab: { id: string | null; ts: string | null; assinatura: string | null }, corpo: string, agora: number = Date.now(),
): Promise<boolean> {
  if (!segredo || !cab.id || !cab.ts || !cab.assinatura) return false;
  const ts = Number(cab.ts);
  if (!Number.isFinite(ts) || Math.abs(agora / 1000 - ts) > 300) return false; // 5 min de tolerância
  let esperado: string;
  try { esperado = await assinarSvix(segredo, cab.id, cab.ts, corpo); } catch { return false; }
  return cab.assinatura.split(" ").some((parte) => {
    const [versao, sig] = parte.split(",");
    return versao === "v1" && !!sig && iguais(sig, esperado);
  });
}

/** E-mail com cara de e-mail (o resto o Resend confere). */
export function emailValido(v: unknown): v is string {
  return typeof v === "string" && v.length <= 254 && /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[A-Za-z]{2,}$/.test(v.trim());
}

/** Para log: nunca o e-mail inteiro do cliente. "maria@gmail.com" → "m***@gmail.com". */
export function mascararEmail(e: string | null | undefined): string {
  const s = String(e ?? "");
  const i = s.indexOf("@");
  if (i < 1) return "***";
  return `${s[0]}***${s.slice(i)}`;
}
