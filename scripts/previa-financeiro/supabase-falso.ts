// Banco simulado da prévia (mesmos dados fictícios dos testes). Os gastos lançados ficam só na memória desta página.
// @ts-expect-error módulo .mjs de exemplo, sem tipos
import * as EX from "../receita-exemplo.mjs";

const ADMIN = "dono@exemplo.com";
const respostas: Record<string, (a: Record<string, unknown>) => unknown> = {
  session_admin_email: () => ADMIN, is_session_admin: () => true,
  admin_receita_resumo: () => EX.resumo(), admin_receita_assinantes: () => EX.assinantesFinanceiro(), admin_receita_faturas: (a) => EX.faturas(a),
  admin_receita_uso: () => EX.uso(), admin_receita_cliente: (a) => EX.ficha(a._email), admin_receita_consumo: (a) => EX.consumo(a._email),
  admin_financeiro: () => EX.financeiro(), admin_gasto_salvar: (a) => EX.gastoSalvar(a), admin_gasto_apagar: (a) => EX.gastoApagar(a),
};
const consulta: unknown = new Proxy(() => {}, { get: (_t, k) => (k === "then" ? (ok: (v: unknown) => void) => ok({ data: [], error: null, count: 0 }) : () => consulta), apply: () => consulta });
const user = { id: "previa", email: ADMIN, email_confirmed_at: "2026-01-01T00:00:00Z" };
export const supabase = {
  rpc: async (nome: string, args: Record<string, unknown> = {}) => ({ data: structuredClone(respostas[nome]?.(args) ?? []), error: null }),
  from: () => consulta,
  functions: { invoke: async () => ({ data: null, error: { message: "prévia" } }) },
  auth: { getSession: async () => ({ data: { session: { user } } }), getUser: async () => ({ data: { user } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }) },
};
