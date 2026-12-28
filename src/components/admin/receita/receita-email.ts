// Reenviar o acesso pela ficha do cliente: usa a mesma função email-send da aba E-mail (com registro e trava de spam).
import { supabase } from "@/integrations/supabase/client";
import type { Creds } from "./receita-dados";

type Resp = { ok: boolean; data: Record<string, unknown> | null; erro: string };

async function chamar(corpo: Record<string, unknown>): Promise<Resp> {
  try {
    const { data, error } = await supabase.functions.invoke("email-send", { body: corpo });
    if (!error) return data?.ok ? { ok: true, data, erro: "" } : { ok: false, data: data ?? null, erro: String(data?.error ?? "erro") };
    const resp = (error as { context?: Response }).context;
    if (resp && typeof resp.json === "function") {
      const j = (await resp.clone().json().catch(() => null)) as Record<string, unknown> | null;
      if (j?.error) return { ok: false, data: j, erro: String(j.error) };
      return { ok: false, data: null, erro: resp.status === 404 ? "funcao_indisponivel" : "erro" };
    }
    return { ok: false, data: null, erro: "funcao_indisponivel" };
  } catch {
    return { ok: false, data: null, erro: "rede" };
  }
}

const MENSAGEM: Record<string, string> = {
  nao_autorizado: "Sessão de admin expirada. Entre de novo.",
  funcao_indisponivel: "A função de e-mail ainda não está publicada.",
  sem_tabela: "Falta o SQL do e-mail no Supabase.",
  limite_diario: "Chegou ao limite de e-mails de hoje. Amanhã libera de novo.",
  limite_mensal: "Chegou ao limite de e-mails do mês.",
  marcado_spam: "Esta pessoa marcou um e-mail nosso como spam. Para mandar mesmo assim, use a aba E-mail.",
  envio_repetido: "Este reenvio já foi feito.",
  rede: "Sem conexão agora. Tente de novo.",
};
const msg = (e: string) => MENSAGEM[e] ?? "Não deu certo. Tente de novo.";

/** Último e-mail de acesso (boas-vindas) da pessoa, para reenviar. */
export async function buscarEnvioDeAcesso(creds: Creds, email: string): Promise<{ envio: { id: number; criado_em: string } | null; erro: string; mensagem: string }> {
  const r = await chamar({ acao: "historico", creds, busca: email, tipo: "venda" });
  if (!r.ok) return { envio: null, erro: r.erro, mensagem: msg(r.erro) };
  const lista = ((r.data?.envios as { id: number; criado_em: string; tipo: string; para: string }[] | undefined) ?? [])
    .filter((e) => e.tipo === "boas_vindas" && e.para?.toLowerCase() === email.toLowerCase())
    .sort((a, b) => Date.parse(b.criado_em) - Date.parse(a.criado_em));
  return { envio: lista[0] ? { id: lista[0].id, criado_em: lista[0].criado_em } : null, erro: "", mensagem: "" };
}

export async function reenviarAcesso(creds: Creds, id: number, chave: string): Promise<{ ok: boolean; erro: string; mensagem: string }> {
  const r = await chamar({ acao: "reenviar", creds, id, chave, obs: "Reenvio pela ficha do cliente (Receita)" });
  // Ficou na fila (ex.: limite do dia) também conta como pedido feito; falhou/devolvido não.
  const st = String((r.data as { status?: string } | null)?.status ?? "");
  if (!r.ok && (r.data as { id?: number } | null)?.id && ["na_fila", "enviando", "enviado", "entregue"].includes(st)) return { ok: true, erro: "", mensagem: "" };
  return { ok: r.ok, erro: r.erro, mensagem: r.ok ? "" : msg(r.erro) };
}
