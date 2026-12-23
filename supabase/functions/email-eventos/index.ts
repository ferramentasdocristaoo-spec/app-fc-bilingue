import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { verificarSvix } from "../_shared/email/status.ts";
import { aplicarEventoResend } from "../_shared/email/eventos.ts";

// Webhook de status do Resend (23/12/2026, Noé): enviado, entregue, aberto, clicado, não entregue, spam.
// Cadastro no painel do Resend: Webhooks → Add endpoint →
//   https://rwyyggtsjbwnwzsnlkgy.supabase.co/functions/v1/email-eventos
// eventos email.sent, email.delivered, email.delivery_delayed, email.opened, email.clicked, email.bounced,
// email.complained, email.failed; o "signing secret" (whsec_...) vai no secret RESEND_WEBHOOK_SECRET.
// Sem o secret, recusa tudo (401). Cada aviso vira uma linha em email_eventos (registro de prova); o
// mesmo aviso repetido (svix-id) não duplica. verify_jwt = false (config.toml): quem confere é a assinatura.

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "metodo" }, 405);
  const segredo = Deno.env.get("RESEND_WEBHOOK_SECRET") ?? "";
  const corpo = await req.text();
  const avisoId = req.headers.get("svix-id");
  const ok = await verificarSvix(segredo, { id: avisoId, ts: req.headers.get("svix-timestamp"), assinatura: req.headers.get("svix-signature") }, corpo);
  if (!ok) { console.warn(`[email-eventos] assinatura recusada${segredo ? "" : " (falta RESEND_WEBHOOK_SECRET)"}`); return json({ error: "assinatura" }, 401); }

  let ev: unknown;
  try { ev = JSON.parse(corpo); } catch { return json({ ignored: true }); }
  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const r = await aplicarEventoResend(sb, ev, avisoId);
  if (!r.ok && r.motivo === "banco") { console.error("[email-eventos] erro no banco"); return json({ error: "banco" }, 500); }
  if (!r.ok) return json({ ignored: true, reason: r.motivo });
  // deno-lint-ignore no-explicit-any
  console.log(`[email-eventos] envio ${r.envio}: ${(ev as any)?.type} → ${r.status}${r.repetido ? " (aviso repetido)" : ""}`);
  return json({ ok: true });
});
