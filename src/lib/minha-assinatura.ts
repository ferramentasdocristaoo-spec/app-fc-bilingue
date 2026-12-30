/**
 * Dados da tela "Minha assinatura" (30/12/2026). Duas leituras:
 *  · acesso: a mesma do login (plano e validade), sem nada novo;
 *  · detalhe: moeda, valor e se renova sozinho. Só com a chave do aparelho, que a pessoa ganha confirmando um código
 *    enviado ao e-mail dela. O servidor nunca devolve o detalhe a partir do e-mail digitado.
 */
import { supabase } from "@/integrations/supabase/client";
import { lerIdiomasExtras, setPlanoAtual } from "@/i18n/app-languages";
import { comEmail } from "@/lib/planos";
import { planosParaMudar, type OpcaoPlano } from "../../supabase/functions/_shared/email/renovar";

export interface Acesso { plano: string | null; expiresAt: string | null }
export type Renova = "sim" | "pix" | "nao" | "nao_sei";
export interface Detalhe { email: string; plano: string | null; sku: string | null; expires_at: string | null; moeda: string | null; valor: number | null; meses: number | null; renova: Renova }

type Resposta = { data: unknown; error: { code?: string; message?: string } | null };
const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<Resposta>)(nome, args);

const CHAVE_KEY = "fc-assinatura-chave";
const ABERTO_KEY = "fc-checkout-plano-aberto";
const ler = <T,>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? "null") as T | null; } catch { return null; } };
const gravar = (k: string, v: unknown) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* modo privado */ } };

/** Lança em falha de rede (a tela mantém o que já mostrava). */
export async function lerAcesso(email: string): Promise<Acesso> {
  const { data, error } = await rpc("app_access_info", { _email: email });
  const d = data as { status?: string; plan?: string | null; expires_at?: string | null; idiomas_liberados?: boolean; idiomas_extras?: unknown } | null;
  if (error || !d?.status) throw new Error("rede");
  if (d.status === "ok") {
    const extras = lerIdiomasExtras(d.idiomas_extras);
    setPlanoAtual({ plan: d.plan ?? null, idiomasLiberados: d.idiomas_liberados === true, ...(extras.length ? { idiomasExtras: extras } : {}) });
  }
  return { plano: d.plan ?? null, expiresAt: d.expires_at ?? null };
}

/** null = este aparelho ainda não confirmou (ou a chave venceu). Lança em falha de rede. */
export async function lerDetalhe(email: string): Promise<Detalhe | null> {
  const g = ler<{ email: string; chave: string }>(CHAVE_KEY);
  if (!g || g.email !== email) return null;
  const { data, error } = await rpc("minha_assinatura", { _chave: g.chave });
  if (error) throw new Error("rede");
  const d = data as Detalhe | null;
  if (!d || d.email?.toLowerCase() !== email) { gravar(CHAVE_KEY, null); return null; }
  return d;
}
/** Saiu da conta: a chave não fica no aparelho. */
export const esquecerAssinatura = () => { gravar(CHAVE_KEY, null); gravar(ABERTO_KEY, null); };

export type ErroCodigo = "errado" | "vencido" | "limite" | "envio";
async function chamar(corpo: Record<string, unknown>): Promise<{ erro: ErroCodigo } | { chave?: string }> {
  try {
    const { data, error } = await supabase.functions.invoke("minha-assinatura", { body: corpo });
    const d = data as { ok?: boolean; erro?: string; chave?: string } | null;
    if (!error && d?.ok) return { chave: d.chave };
    return { erro: d?.erro === "errado" || d?.erro === "vencido" || d?.erro === "limite" ? d.erro : "envio" };
  } catch { return { erro: "envio" }; }
}
export async function pedirCodigo(email: string, idioma: string): Promise<ErroCodigo | null> {
  const r = await chamar({ acao: "pedir", email, idioma });
  return "erro" in r ? r.erro : null;
}
export async function confirmarCodigo(email: string, codigo: string): Promise<ErroCodigo | null> {
  const r = await chamar({ acao: "confirmar", email, codigo });
  if ("erro" in r) return r.erro;
  if (!r.chave) return "envio";
  gravar(CHAVE_KEY, { email, chave: r.chave });
  return null;
}

/**
 * Planos mais longos no produto que a pessoa já paga, com o e-mail preenchido.
 * null = ainda não dá para saber o produto (fora do Brasil, a moeda só vem no detalhe).
 * Acesso sem data de fim não vê planos: comprar trocaria "sem fim" por uma data.
 */
export function opcoes(acesso: Acesso, detalhe: Detalhe | null, email: string): OpcaoPlano[] | null {
  if (!acesso.expiresAt) return [];
  const l = planosParaMudar(detalhe?.sku, acesso.plano);
  return l && l.map((o) => ({ ...o, url: comEmail(o.url, email) }));
}

// ---------- Volta do checkout ----------
export interface Aberto { em: number; email: string; plano: string | null; expiresAt: string | null }
const VALE_MS = 2 * 60 * 60 * 1000;
export const marcarCheckout = (email: string, a: Acesso) => gravar(ABERTO_KEY, { em: Date.now(), email, ...a } satisfies Aberto);
export const limparCheckout = () => gravar(ABERTO_KEY, null);
export function checkoutAberto(email: string): Aberto | null {
  const a = ler<Aberto>(ABERTO_KEY);
  return a && a.email === email && Date.now() - a.em < VALE_MS ? a : null;
}
/** O pagamento já entrou? Outro plano e validade maior (só a validade maior pode ser a renovação do plano de sempre). */
export const mudou = (antes: Aberto, agora: Acesso) => agora.plano !== antes.plano && Date.parse(agora.expiresAt ?? "") > (Date.parse(antes.expiresAt ?? "") || 0);
