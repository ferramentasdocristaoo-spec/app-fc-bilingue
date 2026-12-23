import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

/**
 * Botão "Admin" no app (21/11/2026). Nada de e-mail fixo no front: quem decide é a tabela admin_users.
 *  - Com sessão Supabase (login por senha ou link mágico): RPC is_session_admin() — e-mail confirmado e em admin_users.
 *  - No login antigo (modo "email", sem sessão): o botão aparece neste aparelho depois que o painel foi aberto
 *    com e-mail + senha de admin uma vez (marca local abaixo). É só um atalho: o painel continua pedindo a senha
 *    (ou a sessão) para mostrar qualquer dado.
 */
export const ADMIN_LEMBRADO_KEY = "fc-admin-lembrado";

export function lembrarAdmin(email: string | null) {
  try {
    if (email) localStorage.setItem(ADMIN_LEMBRADO_KEY, email.trim().toLowerCase());
    else localStorage.removeItem(ADMIN_LEMBRADO_KEY);
  } catch { /* modo privado */ }
}

// Dono (pedido de 23/12/2026): o botão Admin aparece sozinho quando o app está com o e-mail dele.
// Só o SHA-256 do e-mail fica no código; o painel continua pedindo a senha de admin para mostrar qualquer dado.
const ADMIN_EMAIL_SHA256 = ["7c12b33a469f638903ca02731f31bd3a54af4abf61c4beb2d590d2d097cda22b"];

export async function emailEDoDono(email: string | null): Promise<boolean> {
  if (!email || !globalThis.crypto?.subtle) return false;
  try {
    const dados = new TextEncoder().encode(email.trim().toLowerCase());
    const hash = await crypto.subtle.digest("SHA-256", dados);
    const hex = Array.from(new Uint8Array(hash)).map((b) => b.toString(16).padStart(2, "0")).join("");
    return ADMIN_EMAIL_SHA256.includes(hex);
  } catch { return false; }
}

function adminLembrado(): string | null {
  try { return localStorage.getItem(ADMIN_LEMBRADO_KEY); } catch { return null; }
}

/** E-mail do admin da sessão Supabase, ou null. */
export async function emailAdminDaSessao(): Promise<string | null> {
  const { data: s } = await supabase.auth.getSession();
  if (!s.session) return null;
  const { data, error } = await supabase.rpc("session_admin_email" as never);
  if (error || typeof data !== "string" || !data) return null;
  return data;
}

export function useIsAdmin(email: string | null): boolean {
  const [admin, setAdmin] = useState(false);
  useEffect(() => {
    let ativo = true;
    if (!email) { setAdmin(false); return; }
    const lembrado = adminLembrado();
    setAdmin(!!lembrado && lembrado === email.toLowerCase());
    void emailEDoDono(email).then((dono) => { if (ativo && dono) setAdmin(true); });
    emailAdminDaSessao()
      .then((e) => { if (ativo && e) setAdmin(true); })
      .catch(() => { /* sem rede: fica como está */ });
    return () => { ativo = false; };
  }, [email]);
  return admin;
}
