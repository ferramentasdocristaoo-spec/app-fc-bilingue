import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { avancar, statusDoEvento, verificarSvix } from "../_shared/email/status.ts";

// Webhook de status do Resend (23/12/2026, Noé): enviado, entregue, aberto, clicado, não entregue, spam.
// Cadastro no painel do Resend: Webhooks → Add endpoint → https://<projeto>.supabase.co/functions/v1/email-eventos,
// eventos email.* ; o "signing secret" (whsec_...) vai no secret RESEND_WEBHOOK_SECRET desta função.
// Sem o secret, recusa tudo (401). Sem o webhook, a aba "E-mail" ainda atualiza consultando o Resend.
// verify_jwt = false (config.toml): quem confere é a assinatura Svix.

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "metodo" }, 405);
  const segredo = Deno.env.get("RESEND_WEBHOOK_SECRET") ?? "";
  const corpo = await req.text();
  const ok = await verificarSvix(segredo, {
    id: req.headers.get("svix-id"), ts: req.headers.get("svix-timestamp"), assinatura: req.headers.get("svix-signature"),
  }, corpo);
  if (!ok) { console.warn(`[email-eventos] assinatura recusada${segredo ? "" : " (falta RESEND_WEBHOOK_SECRET)"}`); return json({ error: "assinatura" }, 401); }

  // deno-lint-ignore no-explicit-any
  let ev: any;
  try { ev = JSON.parse(corpo); } catch { return json({ ignored: true }); }
  const novo = statusDoEvento(ev?.type);
  const resendId = typeof ev?.data?.email_id === "string" ? ev.data.email_id : null;
  if (!novo || !resendId) return json({ ignored: true, type: ev?.type ?? null });

  const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: linha, error } = await sb.from("email_envios").select("id, status").eq("resend_id", resendId).maybeSingle();
  if (error) { console.error("[email-eventos] leitura:", error.code); return json({ error: "banco" }, 500); }
  // E-mail que não saiu por aqui (outro sistema na mesma conta do Resend): só confirma.
  if (!linha) return json({ ignored: true, reason: "desconhecido" });
  const final = avancar(linha.status, novo);
  const agora = new Date().toISOString();
  const { error: upErr } = await sb.from("email_envios").update({
    evento_em: agora, ...(final !== linha.status ? { status: final, atualizado_em: agora } : {}),
    ...(novo === "devolvido" || novo === "spam" || novo === "falhou" ? { erro: String(ev.type).replace("email.", "") } : {}),
  }).eq("id", linha.id);
  if (upErr) { console.error("[email-eventos] gravação:", upErr.code); return json({ error: "banco" }, 500); }
  console.log(`[email-eventos] envio ${linha.id}: ${ev.type} → ${final}`);
  return json({ ok: true });
});
