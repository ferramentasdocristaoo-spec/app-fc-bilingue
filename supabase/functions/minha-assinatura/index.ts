import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { lerConfig } from "../_shared/email/fila.ts";
import { atender } from "./codigo.ts";

// Tela "Minha assinatura" do app: { acao: "pedir", email, idioma } manda o código; { acao: "confirmar", email, codigo }
// devolve a chave do aparelho. A leitura é a RPC minha_assinatura(_chave), que nunca aceita e-mail. Ver codigo.ts.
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
    const r = await atender(body, { sb, cfg: lerConfig((k) => Deno.env.get(k)), origem });
    // A tela lê o motivo no corpo: erro esperado sai como 200 para o cliente do Supabase não o esconder.
    return json(r.corpo, r.status >= 500 ? r.status : 200);
  } catch (e) {
    console.error("[minha-assinatura]", e instanceof Error ? e.message : "erro");
    return json({ ok: false, erro: "banco" }, 500);
  }
});
