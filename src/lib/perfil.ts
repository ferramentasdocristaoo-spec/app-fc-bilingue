/**
 * Meu perfil (01/01/2027): nome e foto. Tudo passa pela função `perfil`, com a chave do aparelho: o servidor nunca aceita o
 * e-mail digitado. No aparelho ficam só o nome e uma miniatura (para o topo do app), apagados ao sair da conta.
 */
import { useEffect, useSyncExternalStore } from "react";
import { supabase } from "@/integrations/supabase/client";
import { chaveDoAparelho, largarChave } from "@/lib/minha-assinatura";
import { miniatura } from "@/lib/recorte";

export interface Perfil { nome: string | null; sugestao: string; foto: string | null }
export type ErroPerfil = "sessao" | "nome" | "foto" | "limite" | "envio";
export class FalhaPerfil extends Error { constructor(public motivo: ErroPerfil) { super(motivo); } }

const MOTIVOS = ["sessao", "nome", "foto", "limite"];
async function chamar(email: string, corpo: Record<string, unknown>): Promise<Record<string, unknown>> {
  const chave = chaveDoAparelho(email);
  if (!chave) throw new FalhaPerfil("sessao");
  let d: { ok?: boolean; erro?: string } | null = null;
  try {
    const r = await supabase.functions.invoke("perfil", { body: { ...corpo, chave } });
    if (!r.error) d = r.data as typeof d;
  } catch { /* sem rede */ }
  if (d?.ok) return d as Record<string, unknown>;
  if (d?.erro === "sessao") largarChave();
  throw new FalhaPerfil(MOTIVOS.includes(d?.erro ?? "") ? (d!.erro as ErroPerfil) : "envio");
}

export async function lerPerfil(email: string): Promise<Perfil> {
  const d = await chamar(email, { acao: "ler" }) as { email?: string; nome?: string | null; sugestao?: string; foto?: string | null };
  if (d.email !== email) { largarChave(); throw new FalhaPerfil("sessao"); }
  const p = { nome: d.nome ?? null, sugestao: d.sugestao ?? "", foto: d.foto ?? null };
  void lembrar(email, p);
  return p;
}
export async function salvarNome(email: string, nome: string): Promise<string> {
  const d = await chamar(email, { acao: "nome", nome });
  const salvo = String(d.nome ?? nome);
  gravarCache({ ...cacheDe(email), email, nome: salvo, em: Date.now() });
  return salvo;
}
export async function salvarFoto(email: string, base64: string, mini: string): Promise<string | null> {
  const d = await chamar(email, { acao: "foto", foto: base64 });
  gravarCache({ ...cacheDe(email), email, mini, em: Date.now() });
  return typeof d.foto === "string" ? d.foto : null;
}
export async function tirarFoto(email: string): Promise<void> {
  await chamar(email, { acao: "tirar_foto" });
  gravarCache({ ...cacheDe(email), email, mini: null, em: Date.now() });
}

// ---------- Topo do app: nome e miniatura guardados no aparelho ----------
interface Cache { email: string; nome: string | null; mini: string | null; em: number }
const KEY = "fc-perfil", UM_DIA = 86_400_000;
const ouvintes = new Set<() => void>();
let bruto: string | null | undefined, lido: Cache | null = null;
function lerCache(): Cache | null {
  let agora: string | null = null;
  try { agora = localStorage.getItem(KEY); } catch { /* modo privado */ }
  if (agora !== bruto) { bruto = agora; try { lido = agora ? JSON.parse(agora) as Cache : null; } catch { lido = null; } }
  return lido;
}
function gravarCache(c: Cache | null) {
  if (c && !chaveDoAparelho(c.email)) return; // saiu da conta enquanto a resposta vinha
  try { if (c) localStorage.setItem(KEY, JSON.stringify(c)); else localStorage.removeItem(KEY); } catch { /* sem espaço: fica a inicial */ }
  ouvintes.forEach((f) => f());
}
const cacheDe = (email: string): Cache => { const c = lerCache(); return c?.email === email ? c : { email, nome: null, mini: null, em: 0 }; };
export const esquecerPerfil = () => gravarCache(null);

async function lembrar(email: string, p: Perfil) {
  const antes = lerCache();
  let mini: string | null = null;
  if (p.foto) {
    try {
      const img = new Image(); img.crossOrigin = "anonymous";
      await new Promise<void>((ok, erro) => { img.onload = () => ok(); img.onerror = erro; img.src = p.foto!; });
      mini = miniatura(img);
    } catch { mini = cacheDe(email).mini; }
  }
  // Salvou outro nome ou outra foto enquanto esta carregava: vale o mais novo.
  if (lerCache() === antes) gravarCache({ email, nome: p.nome, mini, em: Date.now() });
}

const assinar = (f: () => void) => { ouvintes.add(f); window.addEventListener("storage", f); return () => { ouvintes.delete(f); window.removeEventListener("storage", f); }; };
/** Nome e miniatura da própria pessoa. Com `renovar`, confere no servidor no máximo uma vez por dia. */
export function useMeuPerfil(email: string | null, renovar = false): { nome: string | null; mini: string | null } {
  const c = useSyncExternalStore(assinar, lerCache, () => null);
  useEffect(() => {
    if (!renovar || !email || !chaveDoAparelho(email) || Date.now() - cacheDe(email).em < UM_DIA) return;
    void lerPerfil(email).catch(() => { /* sem rede: fica o que já estava */ });
  }, [email, renovar]);
  return c && c.email === email ? c : { nome: null, mini: null };
}

/** Sem nome salvo: a parte do e-mail antes do @, com as separações viradas em espaços. */
export function nomeDoEmail(email: string | null): string {
  return (email?.split("@")[0] ?? "").split(/[._\-+]+/).filter(Boolean).map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(" ");
}
export const inicial = (nome: string) => ([...nome.trim()][0] ?? "").toUpperCase();
