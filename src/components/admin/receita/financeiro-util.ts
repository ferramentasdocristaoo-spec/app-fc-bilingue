// Financeiro do Admin (29/12/2026, Jafé): contas puras, testadas em src/test/financeiro-util.test.ts.
// Meses são "AAAA-MM" e dias "AAAA-MM-DD", sempre no dia de Brasília.
import { costFor } from "../cost-map";
import { diaBr, quantoDeve, type Assinante, type Resumo } from "./receita-util";
import { IA_DA_ACAO } from "./receita-consumo";

export type Categoria = "anuncio" | "ia" | "ferramenta" | "taxa" | "outro";
export const CATEGORIAS: [Categoria, string][] = [["anuncio", "Anúncio"], ["ia", "IA"], ["ferramenta", "Ferramenta"], ["taxa", "Taxa"], ["outro", "Outro"]];
export const nomeCategoria = (c: Categoria) => CATEGORIAS.find((x) => x[0] === c)?.[1] ?? c;

export interface Gasto { id: string; dia: string; categoria: Categoria; valor: number; moeda: string; observacao: string | null; todo_mes: boolean; termina_em: string | null }
export interface MesMoeda { mes: string; moeda: string | null; recebido: number; devolvido: number; qtd: number }
export interface Financeiro {
  hoje: string; meses: MesMoeda[];
  assinaturas: { email: string; assinatura: boolean; sku: string | null; fim_do_periodo: string | null }[];
  recusadas: { email: string; nome: string | null; valor: number | null; moeda: string | null; motivo: string | null; quando: string }[];
  gastos: Gasto[]; anuncios: { mes: string; moeda: string; conta: string; valor: number }[]; anuncio_ligado: boolean; anuncio_ultimo: string | null;
  ia: { mes: string; acao: string; n: number }[]; ia_desde: string | null;
}
/** Pessoa com duas (ou mais) assinaturas vivas na KawaiPay; a mais antiga vem primeiro. */
export interface Duplicada {
  email: string; nome: string | null;
  assinaturas: { pedido: string | null; plano: string | null; meses: number | null; valor: number | null; moeda: string | null; desde: string; fim: string | null }[];
}
export interface Quantia { moeda: string | null; valor: number }
export interface Cotacao { data: string; emReais: Record<string, number> }

// ---------- Meses ----------
export const mesDe = (dia: string) => dia.slice(0, 7);
export function somarMesesAoMes(mes: string, n: number): string {
  const [a, m] = mes.split("-").map(Number);
  const t = a * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`;
}
/** Dia + n meses; 31 vira o último dia do mês curto (31/01 + 1 = 28/02). */
export function somarMeses(dia: string, n: number): string {
  const mes = somarMesesAoMes(mesDe(dia), n);
  const [a, m] = mes.split("-").map(Number);
  const ultimo = new Date(Date.UTC(a, m, 0)).getUTCDate();
  return `${mes}-${String(Math.min(Number(dia.slice(8, 10)), ultimo)).padStart(2, "0")}`;
}
const NOMES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const nomeMes = (mes: string) => NOMES[Number(mes.slice(5, 7)) - 1] ?? mes;
export const nomeMesAno = (mes: string) => `${nomeMes(mes)} de ${mes.slice(0, 4)}`;

// ---------- Dinheiro ----------
const redondo = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Junta por moeda (nunca mistura). Real primeiro; zeros saem. */
export function juntar(itens: Quantia[]): Quantia[] {
  const m = new Map<string | null, number>();
  for (const i of itens) m.set(i.moeda, (m.get(i.moeda) ?? 0) + (Number(i.valor) || 0));
  return [...m].map(([moeda, valor]) => ({ moeda, valor: redondo(valor) })).filter((x) => x.valor !== 0)
    .sort((a, b) => (a.moeda === "BRL" ? -1 : b.moeda === "BRL" ? 1 : String(a.moeda).localeCompare(String(b.moeda))));
}
export const quantias = (l: { moeda: string | null; valor: number }[]): Quantia[] => juntar(l.map((x) => ({ moeda: x.moeda, valor: x.valor })));
export const menos = (a: Quantia[], b: Quantia[]) => juntar([...a, ...b.map((x) => ({ moeda: x.moeda, valor: -x.valor }))]);

/** Total em reais. null = falta cotação de alguma moeda (aí a tela mostra só por moeda). */
export function emReais(lista: Quantia[], cot: Cotacao | null): number | null {
  let t = 0;
  for (const x of lista) {
    const taxa = x.moeda === "BRL" ? 1 : x.moeda ? cot?.emReais[x.moeda] : undefined;
    if (!taxa) return null;
    t += x.valor * taxa;
  }
  return redondo(t);
}

/** "1.234,56", "1234.56", "R$ 49,9" → número; inválido = null. */
export function lerValor(texto: string): number | null {
  if (/-/.test(texto)) return null;
  let s = texto.replace(/[^\d.,]/g, "");
  if (!s) return null;
  if (s.includes(",")) {
    if (s.indexOf(",") !== s.lastIndexOf(",")) return null;
    s = s.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ""); // 1.234 = mil duzentos e trinta e quatro
  const n = Number(s);
  return Number.isFinite(n) && redondo(n) > 0 && n <= 1_000_000 ? redondo(n) : null;
}

// ---------- Previsão (só o que já está contratado) ----------
/**
 * Produtos que a KawaiPay vende hoje como ASSINATURA, em todos os períodos (1, 3, 6 e 12 meses), conferidos um a um no
 * catálogo em 29/12/2026. Os antigos (KS10595–10597 e KS10874) saíram do catálogo: só valem com o número da assinatura.
 */
const SKU_ASSINATURA = new Set(["KS10594", "KS10834", "KS10835", "KS10837", "KS10838", "KS10839", "KS10840", "KS10841", "KS10842"]);
const CARTAO = new Set(["card", "credit_card", "creditcard", "cartao", "apple_pay", "google_pay", "wallet"]);

/** O que o banco sabe da última cobrança paga (falta quando a migração do Financeiro ainda não rodou). */
export type InfoAssinatura = Financeiro["assinaturas"][number] | undefined;

/**
 * Renova sozinho = assinatura no CARTÃO (a adquirente cobra de novo sem a pessoa fazer nada), em qualquer período.
 * Pix fica em "depende": o aviso da KawaiPay não diz se o débito automático foi autorizado no banco ou se cada
 * renovação é um Pix novo. PayPal e boleto não renovam sozinhos.
 */
export function renovaSozinho(a: Assinante, info: InfoAssinatura): boolean {
  if (!CARTAO.has(String(a.ultima_forma ?? "").toLowerCase())) return false;
  return !!info?.assinatura || SKU_ASSINATURA.has(info?.sku ?? a.sku ?? "");
}

/** Preço do catálogo → período. Só para venda importada, em que o relatório não traz o período (fica "1"). */
const PERIODO_DO_PRECO: Record<string, number> = { "BRL49.90": 3, "BRL89.90": 6, "BRL159.90": 12 };
for (const m of ["USD", "EUR", "GBP"]) Object.assign(PERIODO_DO_PRECO, { [`${m}33.00`]: 3, [`${m}60.00`]: 6, [`${m}108.00`]: 12 });
export function periodoDe(a: Assinante): number {
  const p = Number(a.ultimo_periodo) || 1;
  return p > 1 ? p : PERIODO_DO_PRECO[`${a.ultima_moeda}${Number(a.ultimo_valor ?? 0).toFixed(2)}`] ?? 1;
}

export interface Previsto { email: string; nome: string | null; dia: string; valor: number; moeda: string | null; meses: number; forma: string | null; sozinho: boolean }

/** Contas que entram na previsão: pagas, em dia e com valor. Cancelado, reembolsado, vitalício, teste, bloqueado, vencido e atrasado ficam fora. */
export const entraNaPrevisao = (a: Assinante) =>
  !a.teste && a.origem_acesso === "pago" && (a.situacao === "em_dia" || a.situacao === "vence_logo") && Number(a.ultimo_valor) > 0 && !!a.expires_at;

/** Cobranças previstas de hoje até o fim de `ateMes`. */
export function preverCobrancas(lista: Assinante[], infos: Financeiro["assinaturas"], hoje: string, ateMes: string): Previsto[] {
  const porEmail = new Map(infos.map((i) => [i.email, i]));
  const out: Previsto[] = [];
  for (const a of lista) {
    if (!entraNaPrevisao(a)) continue;
    const info = porEmail.get(a.email.toLowerCase());
    const sozinho = renovaSozinho(a, info);
    const meses = periodoDe(a);
    const validade = diaBr(new Date(a.expires_at!));
    // Cartão: cobra no fim do período pago, mesmo que o acesso tenha sido esticado à mão.
    const primeira = sozinho && info?.fim_do_periodo && info.fim_do_periodo >= hoje ? info.fim_do_periodo : validade;
    if (primeira < hoje) continue;
    const base = { email: a.email, nome: a.nome, valor: Number(a.ultimo_valor), moeda: a.ultima_moeda, meses, forma: a.ultima_forma, sozinho };
    for (let k = 0; ; k++) {
      const dia = somarMeses(primeira, k * meses);
      if (mesDe(dia) > ateMes) break;
      out.push({ ...base, dia });
      if (!sozinho) break; // a renovação seguinte já depende de outra que ainda não aconteceu
    }
  }
  return out.sort((x, y) => x.dia.localeCompare(y.dia) || x.email.localeCompare(y.email));
}

/** Atrasados e suspensos: dinheiro que pode não vir. Nunca somado à previsão. */
export const emRisco = (lista: Assinante[]) => lista.filter((a) => !a.teste && (a.situacao === "atrasado" || a.situacao === "suspenso"));
export const quantiasEmRisco = (l: Assinante[]): Quantia[] => juntar(l.map((a) => { const d = quantoDeve(a); return { moeda: d.moeda, valor: d.valor ?? 0 }; }));

// ---------- Gastos ----------
/** O gasto conta neste mês? Único: no mês dele. Todo mês: do mês em que começou até o mês em que terminou. */
export function gastoNoMes(g: Gasto, mes: string): boolean {
  if (!g.todo_mes) return mesDe(g.dia) === mes;
  return mesDe(g.dia) <= mes && (!g.termina_em || mesDe(g.termina_em) >= mes);
}
export interface GastosDoMes { lancados: Gasto[]; anuncios: Financeiro["anuncios"]; iaUsd: number; iaGeracoes: number; iaConta: boolean; total: Quantia[]; anuncioDobrado: boolean }

export function gastosDoMes(f: Financeiro, mes: string): GastosDoMes {
  const lancados = f.gastos.filter((g) => gastoNoMes(g, mes));
  const anuncios = f.anuncios.filter((a) => a.mes === mes && Number(a.valor) > 0);
  let iaUsd = 0, iaGeracoes = 0;
  for (const i of f.ia) {
    if (i.mes !== mes || !IA_DA_ACAO[i.acao]) continue;
    iaGeracoes += Number(i.n);
    iaUsd += Number(i.n) * costFor(IA_DA_ACAO[i.acao]);
  }
  iaUsd = redondo(iaUsd);
  // Conta de IA lançada à mão (valor de verdade) substitui a estimativa: nunca as duas.
  const iaConta = iaUsd > 0 && !lancados.some((g) => g.categoria === "ia");
  return {
    lancados, anuncios, iaUsd, iaGeracoes, iaConta,
    total: juntar([...quantias(lancados), ...quantias(anuncios), ...(iaConta ? [{ moeda: "USD", valor: iaUsd }] : [])]),
    anuncioDobrado: anuncios.length > 0 && lancados.some((g) => g.categoria === "anuncio"),
  };
}

// ---------- Entradas ----------
/** Sem a migração do Financeiro, o Resumo antigo ainda dá este mês e o mês passado. */
export const mesesDoResumo = (r: Resumo): MesMoeda[] => {
  const mes = mesDe(r.hoje);
  return r.moedas.flatMap((m) => [
    { mes, moeda: m.moeda, recebido: Number(m.mes), devolvido: Number(m.devolvido_mes), qtd: 0 },
    { mes: somarMesesAoMes(mes, -1), moeda: m.moeda, recebido: Number(m.mes_passado), devolvido: 0, qtd: 0 },
  ]);
};
export function entradasDoMes(meses: MesMoeda[], mes: string): { recebido: Quantia[]; devolvido: Quantia[]; entrou: Quantia[] } {
  const l = meses.filter((m) => m.mes === mes);
  const recebido = juntar(l.map((m) => ({ moeda: m.moeda, valor: Number(m.recebido) })));
  const devolvido = juntar(l.map((m) => ({ moeda: m.moeda, valor: Number(m.devolvido) })));
  return { recebido, devolvido, entrou: menos(recebido, devolvido) };
}

// ---------- Gráfico ----------
export interface Coluna { mes: string; recebido: number; sozinho: number; depende: number; semHistorico: boolean }
/** 6 meses para trás, o atual e 3 para a frente, num valor só (`valor` converte para reais ou escolhe a moeda). */
export function colunas(meses: MesMoeda[], previsto: Previsto[], hoje: string, inicio: string | null, valor: (l: Quantia[]) => number): Coluna[] {
  const atual = mesDe(hoje);
  return Array.from({ length: 10 }, (_, i) => {
    const mes = somarMesesAoMes(atual, i - 6);
    const doMes = previsto.filter((p) => mesDe(p.dia) === mes);
    return {
      mes,
      recebido: mes <= atual ? Math.max(0, valor(entradasDoMes(meses, mes).entrou)) : 0,
      sozinho: valor(quantias(doMes.filter((p) => p.sozinho))),
      depende: valor(quantias(doMes.filter((p) => !p.sozinho))),
      semHistorico: mes < atual && (!inicio || mes < mesDe(diaBr(new Date(inicio)))),
    };
  });
}
/** Topo redondo do eixo: 1, 2, 2,5 ou 5 × 10ⁿ. */
export function topoRedondo(max: number): number {
  if (!(max > 0)) return 1;
  const base = 10 ** Math.floor(Math.log10(max));
  return [1, 2, 2.5, 5, 10].map((x) => x * base).find((x) => x >= max) ?? max;
}
