// Banco simulado da prévia: pessoa fictícia. "Pagar" só muda a memória desta página; nada sai do aparelho.
// @ts-expect-error módulo .mjs de exemplo, sem tipos
import * as EX from "../receita-exemplo.mjs";

const daqui = (dias: number) => new Date(Date.now() + dias * 86_400_000).toISOString();
const CASOS = {
  brasil: { plano: "br_mensal", sku: "KS10594", moeda: "BRL", valor: 19.9, meses: 1, renova: "sim", expires_at: daqui(21) },
  pix: { plano: "br_3m", sku: "KS10594", moeda: "BRL", valor: 49.9, meses: 3, renova: "pix", expires_at: daqui(40) },
  anual: { plano: "br_12m", sku: "KS10594", moeda: "BRL", valor: 159.9, meses: 12, renova: "sim", expires_at: daqui(300) },
  fora: { plano: "intl_mensal", sku: "KS10838", moeda: "EUR", valor: 12, meses: 1, renova: "sim", expires_at: daqui(14) },
};
export type Caso = keyof typeof CASOS;
let atual = { ...CASOS.brasil };
export const usarCaso = (c: Caso) => { atual = { ...CASOS[c] }; localStorage.removeItem("fc-assinatura-chave"); localStorage.removeItem("fc-checkout-plano-aberto"); };
export const pagar = (meses: number) => {
  const d = new Date(atual.expires_at); d.setUTCMonth(d.getUTCMonth() + meses);
  atual = { ...atual, plano: `${atual.plano.split("_")[0]}_${meses}m`, meses, expires_at: d.toISOString() };
};
const ANA = "ana.exemplo@exemplo.com";
const respostas: Record<string, (a: Record<string, unknown>) => unknown> = {
  app_access_info: () => ({ status: "ok", plan: atual.plano, expires_at: atual.expires_at, idiomas_liberados: true }),
  minha_assinatura: () => ({ email: ANA, ...atual }),
  session_admin_email: () => null, is_session_admin: () => false,
  admin_receita_resumo: () => EX.resumo(), admin_receita_assinantes: () => EX.assinantesFinanceiro(), admin_receita_faturas: (a) => EX.faturas(a),
  admin_receita_uso: () => EX.uso(), admin_receita_cliente: (a) => EX.ficha(a._email), admin_receita_consumo: (a) => EX.consumo(a._email),
  admin_financeiro: () => EX.financeiro(), admin_assinaturas_duplicadas: () => EX.duplicadas(),
};
const consulta: unknown = new Proxy(() => {}, { get: (_t, k) => (k === "then" ? (ok: (v: unknown) => void) => ok({ data: [], error: null, count: 0 }) : () => consulta), apply: () => consulta });
export const supabase = {
  rpc: async (nome: string, args: Record<string, unknown> = {}) => ({ data: structuredClone(respostas[nome]?.(args) ?? null), error: null }),
  from: () => consulta,
  functions: { invoke: async (_n: string, o: { body: { acao: string; codigo?: string } }) => ({ data: o.body.acao === "confirmar" ? (o.body.codigo === "000000" ? { ok: false, erro: "errado" } : { ok: true, chave: "0".repeat(64) }) : { ok: true }, error: null }) },
  auth: { getSession: async () => ({ data: { session: null } }), getUser: async () => ({ data: { user: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
};
