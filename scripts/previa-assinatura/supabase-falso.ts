// Banco simulado da prévia: pessoa fictícia. "Pagar", nome e foto só mudam a memória desta página; nada sai do aparelho.
// @ts-expect-error módulo .mjs de exemplo, sem tipos
import * as EX from "../receita-exemplo.mjs";

const daqui = (dias: number) => new Date(Date.now() + dias * 86_400_000).toISOString();
const BR = { plano: "br_mensal", sku: "KS10594", moeda: "BRL", valor: 19.9, meses: 1, renova: "sim", expires_at: daqui(21) };
const FORA = { plano: "intl_mensal", sku: "KS10838", moeda: "EUR", valor: 12, meses: 1, renova: "sim", expires_at: daqui(14) };
type Dados = typeof BR & { idioma: string; foto?: boolean; semChave?: boolean };
export type Caso = "com-foto" | "sem-foto" | "trocando-foto" | "mudando-nome" | "sem-codigo" | "brasil" | "brasil-pix" | "brasil-antigo" | "fora-mensal" | "fora-anual" | "cancelado";
export const CASOS: Record<Caso, Dados> = {
  "com-foto": { ...BR, idioma: "pt-BR", foto: true },
  "sem-foto": { ...BR, idioma: "pt-BR" },
  "trocando-foto": { ...BR, idioma: "pt-BR", foto: true },
  "mudando-nome": { ...BR, idioma: "pt-BR", foto: true },
  "sem-codigo": { ...BR, idioma: "pt-BR", semChave: true },
  "brasil": { ...BR, idioma: "pt-BR", foto: true },
  "brasil-pix": { ...BR, idioma: "pt-BR", plano: "br_3m", valor: 49.9, meses: 3, renova: "pix", expires_at: daqui(40) },
  "brasil-antigo": { ...BR, idioma: "pt-BR", plano: "br_3m", sku: "KS10595", valor: 49.9, meses: 3, expires_at: daqui(40) },
  "fora-mensal": { ...FORA, idioma: "es", foto: true },
  "fora-anual": { ...FORA, idioma: "es", plano: "intl_12m", valor: 108, meses: 12, expires_at: daqui(300) },
  "cancelado": { ...BR, idioma: "pt-BR", renova: "nao", expires_at: daqui(9) },
};

const ANA = "ana.exemplo@exemplo.com";
let atual: Dados = CASOS["com-foto"], nome: string | null = null, foto: string | null = null;

/** Retrato de mentira (desenho), para não usar a foto de ninguém. */
export function fotoDeExemplo(fundo = "#7fb4c9", roupa = "#b5542f"): HTMLCanvasElement {
  const c = document.createElement("canvas"); c.width = 900; c.height = 1200; const g = c.getContext("2d")!;
  const elipse = (x: number, y: number, rx: number, ry: number, cor: string) => { g.fillStyle = cor; g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, 7); g.fill(); };
  const ceu = g.createLinearGradient(0, 0, 0, 1200); ceu.addColorStop(0, fundo); ceu.addColorStop(1, "#f3e2bd"); g.fillStyle = ceu; g.fillRect(0, 0, 900, 1200);
  elipse(120, 1180, 420, 260, "#5d8a5a"); elipse(800, 1200, 460, 300, "#4b774d");
  elipse(450, 1180, 330, 330, roupa); g.fillStyle = "#b97a56"; g.fillRect(395, 730, 110, 150);
  elipse(450, 520, 235, 275, "#3a2418"); elipse(450, 590, 178, 220, "#c98a63"); elipse(450, 405, 190, 95, "#3a2418");
  elipse(385, 585, 15, 19, "#2a1810"); elipse(515, 585, 15, 19, "#2a1810");
  g.strokeStyle = "#7c3a2a"; g.lineWidth = 11; g.lineCap = "round"; g.beginPath(); g.arc(450, 655, 62, 0.35, Math.PI - 0.35); g.stroke();
  return c;
}
export const usarCaso = (c: Caso) => {
  atual = { ...CASOS[c] };
  for (const k of ["fc-assinatura-chave", "fc-checkout-plano-aberto", "fc-perfil"]) localStorage.removeItem(k);
  if (!atual.semChave) localStorage.setItem("fc-assinatura-chave", JSON.stringify({ email: ANA, chave: "0".repeat(64) }));
  nome = atual.foto ? "Ana Exemplo" : null; foto = null;
  if (atual.foto) { const q = document.createElement("canvas"); q.width = q.height = 512; q.getContext("2d")!.drawImage(fotoDeExemplo(), 100, 200, 700, 700, 0, 0, 512, 512); foto = q.toDataURL("image/jpeg", 0.85); }
};
export const pagar = (meses: number) => {
  const d = new Date(atual.expires_at); d.setUTCMonth(d.getUTCMonth() + meses);
  atual = { ...atual, plano: `${atual.plano.split("_")[0]}_${meses}m`, meses, renova: "sim", expires_at: d.toISOString() };
};
const perfil = (b: { acao: string; nome?: string; foto?: string }) => {
  if (b.acao === "nome") nome = b.nome!;
  if (b.acao === "foto") foto = `data:image/jpeg;base64,${b.foto}`;
  if (b.acao === "tirar_foto" || b.acao === "admin_tirar_foto") foto = null;
  return { ok: true, email: ANA, nome, sugestao: nome ? "" : "Ana Maria Exemplo", foto };
};
const respostas: Record<string, (a: Record<string, unknown>) => unknown> = {
  app_access_info: () => ({ status: "ok", plan: atual.plano, expires_at: atual.expires_at, idiomas_liberados: true }),
  fc_troca_moedas: () => ["BRL", "EUR", "GBP", "USD"],
  minha_assinatura: () => ({ email: ANA, ...atual }),
  session_admin_email: () => null, is_session_admin: () => false,
  admin_receita_resumo: () => EX.resumo(), admin_receita_assinantes: () => EX.assinantesFinanceiro(), admin_receita_faturas: (a) => EX.faturas(a),
  admin_receita_uso: () => EX.uso(), admin_receita_cliente: (a) => EX.ficha(a._email), admin_receita_consumo: (a) => EX.consumo(a._email),
  admin_financeiro: () => EX.financeiro(), admin_assinaturas_duplicadas: () => EX.duplicadas(),
};
const consulta: unknown = new Proxy(() => {}, { get: (_t, k) => (k === "then" ? (ok: (v: unknown) => void) => ok({ data: [], error: null, count: 0 }) : () => consulta), apply: () => consulta });
export const supabase = {
  rpc: async (n: string, args: Record<string, unknown> = {}) => ({ data: structuredClone(respostas[n]?.(args) ?? null), error: null }),
  from: () => consulta,
  functions: { invoke: async (n: string, o: { body: { acao: string; codigo?: string; nome?: string; foto?: string } }) => {
    if (o.body.foto) (window as unknown as { fotoEnviada: string }).fotoEnviada = o.body.foto;
    await new Promise((ok) => setTimeout(ok, 250));
    if (n === "perfil") return { data: perfil(o.body), error: null };
    return { data: o.body.acao === "confirmar" ? (o.body.codigo === "000000" ? { ok: false, erro: "errado" } : { ok: true, chave: "0".repeat(64) }) : { ok: true }, error: null };
  } },
  auth: { getSession: async () => ({ data: { session: null } }), getUser: async () => ({ data: { user: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
};
