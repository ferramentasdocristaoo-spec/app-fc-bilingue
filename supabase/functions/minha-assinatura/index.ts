import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { lerConfig } from "../_shared/email/fila.ts";
import { emLotes, enviarFcm, lerContaServico } from "../push-send/fcm.ts";
import { atender, type EnviarPush } from "./codigo.ts";

// Tela "Minha assinatura" do app: { acao: "pedir", email, idioma } manda o código; { acao: "confirmar", email, codigo }
// devolve a chave do aparelho; { acao: "entrar", email, codigo | senha, chave, aparelho, tirar } entra no app (login com código). A leitura é a RPC minha_assinatura(_chave), que nunca aceita e-mail. Ver codigo.ts.
// A mesma base de endereço da push-send: no aparelho, o push-sw.js abre o caminho na origem em que o app está instalado.
const APP_URL = (Deno.env.get("APP_URL") ?? "https://app.ferramentasdocristao.com").replace(/\/$/, "");
// deno-lint-ignore no-explicit-any
const pushPara = (sb: any): EnviarPush | undefined => {
  const conta = lerContaServico(Deno.env.get("FCM_SERVICE_ACCOUNT"));
  if (!conta) return undefined;
  return async (tokens, c) => {
    const teste = Deno.env.get("FCM_TESTE") || undefined;
    const r = await emLotes(tokens, 5, (t) => enviarFcm(conta, t, { ...c, envio: 0 }, APP_URL, teste));
    const mortos = tokens.filter((_, i) => r[i].tipo === "invalido");
    if (mortos.length) await sb.from("push_inscricoes").delete().in("token", mortos);
    return r.filter((x) => x.tipo === "ok").length;
  };
};
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const json = (corpo: unknown, status: number) => new Response(JSON.stringify(corpo), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  if (req.method !== "POST") return json({ ok: false, erro: "metodo" }, 405);
  try {
    const body = await req.json().catch(() => null);
    const sb = createClient(Deno.env.get("SUPABASE_URL") ?? "", Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", { auth: { persistSession: false } });
    const origem = req.headers.get("cf-connecting-ip") || (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "?";
    const r = await atender(body, {
      sb, cfg: lerConfig((k) => Deno.env.get(k)), origem, push: pushPara(sb),
      // deno-lint-ignore no-explicit-any
      depois: (p) => { const r = (globalThis as any).EdgeRuntime; if (r?.waitUntil) r.waitUntil(p); },
    });
    // A tela lê o motivo no corpo: erro esperado sai como 200 para o cliente do Supabase não o esconder.
    return json(r.corpo, r.status >= 500 ? r.status : 200);
  } catch (e) {
    console.error("[minha-assinatura]", e instanceof Error ? e.message : "erro");
    return json({ ok: false, erro: "banco" }, 500);
  }
});
