/**
 * Dados da tela "Minha assinatura" (30/12/2026). Duas leituras:
 *  · acesso: a mesma do login (plano e validade), sem nada novo;
 *  · detalhe: moeda, valor e se renova sozinho. Só com a chave do aparelho, que a pessoa ganha confirmando um código
 *    enviado ao e-mail dela. O servidor nunca devolve o detalhe a partir do e-mail digitado.
 */
import { supabase } from "@/integrations/supabase/client";
import { lerIdiomasExtras, setPlanoAtual } from "@/i18n/app-languages";
import { comEmail } from "@/lib/planos";
import { mesesDoPlano, planosParaMudar, type OpcaoPlano } from "../../supabase/functions/_shared/email/renovar";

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

/** Chave deste aparelho para esta conta (ganha com o código do e-mail). Também abre o perfil. */
export function chaveDoAparelho(email: string): string | null {
  const g = ler<{ email: string; chave: string }>(CHAVE_KEY);
  return g && g.email === email ? g.chave : null;
}
/** O servidor não aceitou a chave (venceu ou foi derrubada): a tela volta a pedir o código. */
export const largarChave = () => { gravar(CHAVE_KEY, null); window.dispatchEvent(new Event(CONFERIR)); };
/** Pede ao login (use-auth) para conferir de novo: a chave pode ter caído porque este dispositivo foi desconectado. */
export const CONFERIR = "fc-conferir-dispositivo";
export const guardarChave = (email: string, chave: string) => gravar(CHAVE_KEY, { email, chave });

let abrindo: { email: string; feito: Promise<boolean> } | null = null;
/**
 * Dentro do app não se pede código (dono, 01/01/2027): quem está conectado edita o perfil e vê o plano direto. Com o login por
 * código ligado, a chave é a do dispositivo (abrirDispositivo a guarda); desligado, o servidor abre uma sessão do perfil.
 * false = o servidor não aceitou. Lança em falha de rede.
 */
export function garantirChave(email: string): Promise<boolean> {
  if (chaveDoAparelho(email)) return Promise.resolve(true);
  if (abrindo?.email === email) return abrindo.feito;
  const chave = [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, "0")).join("");
  const feito = (async () => {
    const { data, error } = await rpc("perfil_abrir", { _email: email, _chave: chave });
    if (chaveDoAparelho(email)) return true; // a do dispositivo chegou antes
    if (error) throw new Error("rede");
    if (data === true) guardarChave(email, chave);
    return data === true;
  })().finally(() => { abrindo = null; });
  abrindo = { email, feito };
  return feito;
}

/** null = este aparelho ainda não confirmou (ou a chave venceu). Lança em falha de rede. */
export async function lerDetalhe(email: string): Promise<Detalhe | null> {
  const chave = chaveDoAparelho(email);
  if (!chave) return null;
  const { data, error } = await rpc("minha_assinatura", { _chave: chave });
  if (error) throw new Error("rede");
  const d = data as Detalhe | null;
  if (!d || d.email?.toLowerCase() !== email) { largarChave(); return null; }
  return d;
}
/** Datas do período (AAAA-MM-DD, dia de Brasília). cobranca: no Brasil, depois de uma troca, vem antes do fim do acesso. bonus: só o que os pagamentos gravados comprovam. */
export interface Datas { inicio: string | null; fim: string | null; cobranca: string | null; bonus: number | null }
/** null = não deu para ler (sem chave, sem internet ou o SQL 20270103010000 ainda não rodou): a tela mostra só a validade. */
export async function lerDatas(email: string): Promise<Datas | null> {
  const chave = chaveDoAparelho(email);
  if (!chave) return null;
  try { const { data, error } = await rpc("meu_plano", { _chave: chave }); return error ? null : data as Datas | null; } catch { return null; }
}
/** Dia de hoje em Brasília e quantos dias inteiros faltam até o dia dado. */
export const diaBrasilia = (quando: Date | string = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date(quando));
export const diasAte = (dia: string, hoje = diaBrasilia()) => Math.round((Date.parse(dia) - Date.parse(hoje)) / 86_400_000);

export interface AvisoVencimento { tipo: "termina" | "renova" | "neutro"; data: string; dias: number; etapa: number }
/** Faixa de vencimento. Quem decide é o servidor (desligado = nunca aparece). Sem a chave, só o texto neutro, com a validade do login. */
export async function lerAvisoVencimento(email: string): Promise<AvisoVencimento | null> {
  const { data, error } = await rpc("aviso_vencimento", { _chave: chaveDoAparelho(email) });
  const d = data as { ligado?: boolean; confirmado?: boolean; etapas?: number[]; aviso?: AvisoVencimento | null } | null;
  if (error || !d?.ligado) return null;
  if (d.confirmado) return d.aviso ?? null;
  const a = await lerAcesso(email);
  if (!a.expiresAt || ![3, 6, 12].includes(mesesDoPlano(a.plano) ?? 0)) return null;
  const dia = diaBrasilia(a.expiresAt), dias = diasAte(dia), etapa = Math.min(...(d.etapas ?? []).filter((e) => e >= dias));
  return dias >= 1 && Number.isFinite(etapa) ? { tipo: "neutro", data: dia, dias, etapa } : null;
}

/** Saiu da conta: a chave não fica no aparelho. */
export const esquecerAssinatura = () => { gravar(CHAVE_KEY, null); gravar(ABERTO_KEY, null); };

/** espera = esta pessoa já pediu vários códigos; limite = acabou a cota de e-mails do dia. */
export type ErroCodigo = "errado" | "vencido" | "limite" | "espera" | "envio";
async function chamar(corpo: Record<string, unknown>): Promise<{ erro: ErroCodigo } | { chave?: string }> {
  try {
    const { data, error } = await supabase.functions.invoke("minha-assinatura", { body: corpo });
    const d = data as { ok?: boolean; erro?: string; chave?: string; detalhe?: string } | null;
    if (!error && d?.ok) return { chave: d.chave };
    if (d?.detalhe === "espera") return { erro: "espera" };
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

// ---------- Onde a KawaiPay troca o plano sozinha ----------
/**
 * Só nessas moedas o botão leva direto à compra: nas outras, comprar outro plano deixaria duas assinaturas cobrando.
 * A configuração é uma só: a tabela assinatura_troca do banco (ligar ou desligar o Brasil = uma linha lá). Se a leitura
 * falhar, a lista vem vazia e a tela manda para o WhatsApp. pronto = false: o SQL 20261231010000 ainda não rodou.
 */
export interface Troca { moedas: string[]; pronto: boolean }
export async function lerTroca(): Promise<Troca> {
  try {
    const { data, error } = await rpc("fc_troca_moedas", {});
    if (error) return { moedas: [], pronto: error.code !== "PGRST202" && error.code !== "42883" };
    return { moedas: Array.isArray(data) ? data.map(String) : [], pronto: true };
  } catch { return { moedas: [], pronto: true }; }
}

/**
 * O que oferecer: planos (botão direto) | whatsapp (o suporte troca) | maior (já está no mais longo) | confirmar (falta o
 * código: só o produto da compra diz a moeda e se a troca encerra o plano atual) | nada (acesso sem data de fim).
 */
/** Qualquer SKU do produto atual do Brasil (10609): só diz qual checkout abrir. */
const SKU_BRASIL = "KS10594";
export type Oferta = { tipo: "planos"; lista: OpcaoPlano[]; semCobranca?: true } | { tipo: "whatsapp" | "maior" | "confirmar" | "nada" };
export function oferta(acesso: Acesso, detalhe: Detalhe | null, troca: Troca, email: string): Oferta {
  if (!acesso.expiresAt) return { tipo: "nada" };
  if (!detalhe) return { tipo: troca.pronto ? "confirmar" : "whatsapp" };
  // Acesso do Brasil liberado à mão (sem produto e sem nenhum pagamento): não há assinatura para encerrar, então compra direto.
  const semCobranca = !detalhe.sku && detalhe.valor == null && detalhe.renova !== "sim" && detalhe.renova !== "pix" && /^br_/.test(acesso.plano ?? "");
  const p = planosParaMudar(semCobranca ? SKU_BRASIL : detalhe.sku, acesso.plano, detalhe.meses);
  if (!p) return { tipo: "whatsapp" };
  if (!p.lista.length) return { tipo: "maior" };
  // Cancelada não cobra mais: não há o que encerrar, a compra é direta em qualquer caso.
  if (!semCobranca && detalhe.renova !== "nao" && !(p.mesmoProduto && troca.moedas.includes(p.moeda))) return { tipo: "whatsapp" };
  return { tipo: "planos", lista: p.lista.map((o) => ({ ...o, url: comEmail(o.url, email) })), ...(semCobranca ? { semCobranca } : {}) };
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
