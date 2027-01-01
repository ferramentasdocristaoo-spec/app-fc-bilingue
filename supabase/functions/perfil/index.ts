import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { atender } from "./perfil.ts";

// "Meu perfil": { acao: "ler" | "nome" | "foto" | "tirar_foto", chave, ... } para a pessoa; "admin_ler" e "admin_tirar_foto"
// para a ficha do Admin; "limpar" para o agendador. Regras em perfil.ts.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const CORPO_MAX = 400_000;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const json = (corpo: unknown, status: number) => new Response(JSON.stringify(corpo), { status, headers: { ...corsHeaders, "Content-Type": "application/json", "Cache-Control": "no-store" } });
  if (req.method !== "POST") return json({ ok: false, erro: "metodo" }, 405);
  if (Number(req.headers.get("content-length") ?? 0) > CORPO_MAX) return json({ ok: false, erro: "foto" }, 413);
  try {
    const texto = await req.text();
    if (texto.length > CORPO_MAX) return json({ ok: false, erro: "foto" }, 413);
    let body: unknown = null;
    try { body = JSON.parse(texto); } catch { /* corpo inválido: cai em "sessao" */ }
    const url = Deno.env.get("SUPABASE_URL") ?? "", semSessao = { auth: { persistSession: false } };
    const sb = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", semSessao);
    const autorizacao = req.headers.get("authorization");
    const chamador = createClient(url, Deno.env.get("SUPABASE_ANON_KEY") ?? "", { ...semSessao, global: { headers: autorizacao ? { Authorization: autorizacao } : {} } });
    const r = await atender(body, { sb, chamador });
    // A tela lê o motivo no corpo: erro esperado sai como 200 para o cliente do Supabase não o esconder.
    return json(r.corpo, r.status >= 500 ? r.status : 200);
  } catch (e) {
    console.error("[perfil]", e instanceof Error ? e.name : "erro");
    return json({ ok: false, erro: "banco" }, 500);
  }
});
