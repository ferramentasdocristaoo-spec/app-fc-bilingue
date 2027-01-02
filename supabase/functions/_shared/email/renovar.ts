// Dados de assinatura para os e-mails (24/12/2026, Noé). Lógica pura (sem Deno nem Supabase), testada no vitest.
// - linkRenovar: checkout certo do plano/idioma/moeda da pessoa (link do próprio plano, ?price=…).
// - moeda do produto (o aviso da KawaiPay não manda a moeda; o SKU diz qual produto é).
// - nome do plano, valor e datas no formato do idioma.
import type { IdiomaEmail } from "./modelos.ts";

const CK = "https://app.kawaipay.com/checkout";

/** Produto KawaiPay: número do checkout, moeda e o price_id de cada período (conferidos em 24/12/2026). */
interface Produto { id: number; moeda: string; precos: Partial<Record<1 | 3 | 6 | 12, string>> }

const P = {
  // Brasil: um produto só com os 4 planos (25/12/2026); mensal só no cartão, os outros também no Pix Automático.
  br_planos: {
    id: 10609, moeda: "BRL",
    precos: { 1: "c9346b4c-05d2-4de4-bf26-16863c42d1d9", 3: "41d9bf29-42ec-40ec-8a51-4585110fbe81", 6: "1f4b4c60-1a46-4bc8-98ce-70507cd39eba", 12: "531a4dfd-e800-4e88-a764-eec0974c0def" },
  },
  en_usd: { id: 10849, moeda: "USD", precos: { 1: "6a7d6b5f-17d2-4337-8d02-f5106ee155b8", 3: "4387e450-1901-46c1-9f05-ee2b9962e3fc", 6: "f1a23ff2-f18d-4117-9d8e-8886f9802595", 12: "c6e8c2ba-e558-431c-9eab-0eb5980221d3" } },
  en_gbp: { id: 10850, moeda: "GBP", precos: { 1: "9adfa225-207e-457e-90e0-cecf2b53b235", 3: "b6d6bdac-7c48-40d3-8654-670cdd69e45d", 6: "98e6c3f0-b8da-447a-9140-e34c5c71892e", 12: "3cef9219-204e-403b-9e19-f4b4e54f2907" } },
  es_usd: { id: 10852, moeda: "USD", precos: { 1: "6aaf0ea9-07be-4ac5-9b9d-14f5b083095a", 3: "87b96b67-172f-4534-9e64-14ec33458dec", 6: "1dde8bf5-97bc-406a-92f9-3b172701d4c3", 12: "d8989e37-68e9-4f36-94b3-d34a42459f1f" } },
  es_eur: { id: 10853, moeda: "EUR", precos: { 1: "12d1c72f-956f-4c7c-b1d8-35bb39ae9cd9", 3: "9288cc14-ef79-4237-91fd-a6eb284f4336", 6: "a8bbefb2-5ae4-4f05-8b72-ee0b05a4d681", 12: "58a5c42f-f8aa-4097-b64c-4d0bb366867e" } },
  pt_eur: { id: 10854, moeda: "EUR", precos: { 1: "a6b71b2c-d58e-4054-b22d-796a5be906e3", 3: "93336552-a94b-47e7-84a0-7233439af0a2", 6: "c9cbba2a-07cf-40fa-b833-bbc16296c430", 12: "060ff640-f2f9-42a8-ba10-fa597c30dab8" } },
  de_eur: { id: 10855, moeda: "EUR", precos: { 1: "a7e31f93-3e53-4933-8906-57491e6d87c1", 3: "7f9a549a-905a-4fd4-8e9e-e9651b43489e", 6: "04b8bea3-135a-48d3-add9-29595250104a", 12: "4acd7247-9d09-4c8f-b8b4-dd47facca8f1" } },
  fr_eur: { id: 10856, moeda: "EUR", precos: { 1: "f54c6920-7465-4c78-a47f-8bc491ce9fa3", 3: "e70f25ef-6411-406d-97b0-e2cb4c214315", 6: "d3e061ed-bbdb-4990-8ae2-3cd19436246e", 12: "f96171ef-cbb3-46f6-b339-bf694f584319" } },
  it_eur: { id: 10857, moeda: "EUR", precos: { 1: "a0bf5452-d2a4-4d7d-b03d-e6e0f1b6a15b", 3: "6597253a-3dbc-4a58-95f1-7a848635f46b", 6: "a3f83697-51b4-48bd-888a-61758af247c8", 12: "04eec6e6-e884-47ee-ac08-95f1b3b11fd9" } },
} satisfies Record<string, Produto>;

/** SKU (e id) gravado em approved_emails.sku → produto. Os BR antigos (10610–10612 e o mensal 10889) renovam no 10609. */
const SKU_PRODUTO: Record<string, Produto> = {
  KS10874: P.br_planos, "222f90b2-8cc3-4c2c-859b-1fea4974d5e7": P.br_planos,
  KS10594: P.br_planos, "2c52d1a5-e569-438c-b358-bc7289f0fba2": P.br_planos,
  KS10595: P.br_planos, "767e7c85-a369-4b9b-a934-d620387c1e6c": P.br_planos,
  KS10596: P.br_planos, "7ea7868a-266b-412b-bc52-bb5e1724ffb1": P.br_planos,
  KS10597: P.br_planos, "873a311c-efed-4e76-99f7-a8d45ccea7ba": P.br_planos,
  KS10834: P.en_usd, "1e2b6228-897c-4213-9ef6-9526ee87988e": P.en_usd,
  KS10835: P.en_gbp, "7c54962d-2b9a-4674-b7e5-8fa5b3dfc7d8": P.en_gbp,
  KS10837: P.es_usd, "d6cbf671-312f-4245-a214-34f23089e0d2": P.es_usd,
  KS10838: P.es_eur, "ecc1f556-fe6f-4985-919d-3ffdfeb24999": P.es_eur,
  KS10839: P.pt_eur, "2c2ed306-c1f0-4e25-90fc-103f389ce42a": P.pt_eur,
  KS10840: P.de_eur, "14b664c5-43bf-4048-b1d0-dee6882c7e90": P.de_eur,
  KS10841: P.fr_eur, "e3605717-13d7-4c12-9d9c-215515727907": P.fr_eur,
  KS10842: P.it_eur, "6e20e7e1-0a09-49fe-a0e3-7926037b11cc": P.it_eur,
};

/** Sem SKU conhecido: produto internacional do idioma (inglês e espanhol em dólar, como no app). */
const PRODUTO_DO_IDIOMA: Record<Exclude<IdiomaEmail, "pt-BR">, Produto> = {
  en: P.en_usd, es: P.es_usd, "pt-PT": P.pt_eur, de: P.de_eur, fr: P.fr_eur, it: P.it_eur,
};

/** Meses do plano pelo nome gravado (br_mensal, intl_3m, "6 Meses", "Anual"…); null = não dá para saber. */
export function mesesDoPlano(plano: string | null | undefined): 1 | 3 | 6 | 12 | null {
  const p = String(plano ?? "").toLowerCase();
  if (!p) return null;
  if (/mensal|monthly|_1m\b/.test(p)) return 1;
  if (/12m|(^|[^a-z])anual|annual|yearly|1y/.test(p)) return 12;
  if (/(^|\D)6\s*m|semestral/.test(p)) return 6;
  if (/(^|\D)3\s*m|trimestral/.test(p)) return 3;
  return null;
}

const ehBr = (plano: string | null | undefined) => String(plano ?? "").startsWith("br_");

export function produtoDe(sku: string | null | undefined, plano: string | null | undefined, idioma: IdiomaEmail): Produto {
  const porSku = sku ? SKU_PRODUTO[sku] : undefined;
  if (porSku) return porSku;
  if (ehBr(plano) || idioma === "pt-BR") return P.br_planos;
  return PRODUTO_DO_IDIOMA[idioma];
}

/** Idiomas avulsos (10890–10896, R$): SKU e id. Só para a moeda no setor Receita. */
const SKU_IDIOMAS_BRL = new Set([
  "KS10875", "ca456fb8-bd0a-4f7a-ad40-3dc921f33d5d", "KS10876", "2eea6e7e-b8fd-4907-8c8b-ef17f4f58a4b",
  "KS10877", "bc1f41e0-41ff-4020-b0aa-c68098b2aa30", "KS10878", "f5ef92cf-b7f3-4424-8a59-bf01175e3caa",
  "KS10879", "0e7d4ee6-d12b-4792-96b6-43e75b683cf5", "KS10880", "624fba76-b12f-4d74-a2ff-44a74c81ed68",
  "KS10881", "c9e0c79c-7cfb-46c8-aabe-26d7423d3c7a",
]);

/** Moeda pelo SKU/id do produto (Receita, 27/12/2026). Produto desconhecido = null (nunca chuta real). */
export function moedaDoProduto(candidatos: string[]): string | null {
  for (const c of candidatos) {
    if (SKU_PRODUTO[c]) return SKU_PRODUTO[c].moeda;
    if (SKU_IDIOMAS_BRL.has(c)) return "BRL";
  }
  return null;
}

/** Moeda do produto da pessoa (BRL, USD, GBP, EUR). */
export function moedaDe(sku: string | null | undefined, plano: string | null | undefined, idioma: IdiomaEmail): string {
  return produtoDe(sku, plano, idioma).moeda;
}

/**
 * Link do botão "Renovar agora": o checkout do produto da pessoa, já no plano dela (?price=).
 * Plano sem período conhecido: o checkout do produto (a pessoa escolhe o plano lá).
 */
export function linkRenovar(sku: string | null | undefined, plano: string | null | undefined, idioma: IdiomaEmail): string {
  const prod = produtoDe(sku, plano, idioma);
  const meses = mesesDoPlano(plano);
  const preco = meses ? prod.precos[meses] : undefined;
  return preco ? `${CK}/${prod.id}?price=${preco}` : `${CK}/${prod.id}`;
}

const LOCALE: Record<IdiomaEmail, string> = { "pt-BR": "pt-BR", "pt-PT": "pt-PT", en: "en-US", es: "es-ES", fr: "fr-FR", de: "de-DE", it: "it-IT" };

/** Data no formato do idioma (dia em Brasília, o mesmo dia que a KawaiPay usa): 12/12/2027, 12 December 2027… */
export function formatarData(quando: string | Date | null | undefined, idioma: IdiomaEmail): string {
  if (!quando) return "";
  // "AAAA-MM-DD" sozinho é um dia (fim do período), não um instante: lê ao meio-dia de Brasília.
  const d = typeof quando === "string" && /^\d{4}-\d{2}-\d{2}$/.test(quando) ? new Date(`${quando}T12:00:00-03:00`) : new Date(quando);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(LOCALE[idioma], { day: "numeric", month: "long", year: "numeric", timeZone: "America/Sao_Paulo" }).format(d);
}

/** Valor com a moeda no formato do idioma: R$ 49,90 · $12.00 · 12,00 €. Vazio se não veio valor. */
export function formatarValor(valor: unknown, moeda: string, idioma: IdiomaEmail): string {
  const n = Number(valor);
  if (valor === null || valor === undefined || valor === "" || !Number.isFinite(n) || n <= 0) return "";
  try {
    return new Intl.NumberFormat(LOCALE[idioma], { style: "currency", currency: moeda }).format(n);
  } catch {
    return `${n.toFixed(2)} ${moeda}`;
  }
}

const NOME_PLANO: Record<IdiomaEmail, Record<1 | 3 | 6 | 12, string>> = {
  "pt-BR": { 1: "Mensal", 3: "Trimestral (3 meses)", 6: "Semestral (6 meses)", 12: "Anual (12 meses)" },
  "pt-PT": { 1: "Mensal", 3: "Trimestral (3 meses)", 6: "Semestral (6 meses)", 12: "Anual (12 meses)" },
  en: { 1: "Monthly", 3: "3 months", 6: "6 months", 12: "12 months (yearly)" },
  es: { 1: "Mensual", 3: "Trimestral (3 meses)", 6: "Semestral (6 meses)", 12: "Anual (12 meses)" },
  fr: { 1: "Mensuel", 3: "Trimestriel (3 mois)", 6: "Semestriel (6 mois)", 12: "Annuel (12 mois)" },
  de: { 1: "Monatlich", 3: "3 Monate", 6: "6 Monate", 12: "Jährlich (12 Monate)" },
  it: { 1: "Mensile", 3: "Trimestrale (3 mesi)", 6: "Semestrale (6 mesi)", 12: "Annuale (12 mesi)" },
};

export function nomePlano(meses: number | null | undefined, idioma: IdiomaEmail): string {
  return meses === 1 || meses === 3 || meses === 6 || meses === 12 ? NOME_PLANO[idioma][meses] : "";
}

/** Rótulos do quadro de dados (plano, valor, data, validade) que vai dentro do e-mail. */
export const ROTULOS_RESUMO: Record<IdiomaEmail, { plano: string; valor: string; data: string; validade: string; exclusao: string }> = {
  "pt-BR": { plano: "Plano", valor: "Valor pago", data: "Data do pagamento", validade: "Acesso válido até", exclusao: "Data da exclusão" },
  "pt-PT": { plano: "Plano", valor: "Valor pago", data: "Data do pagamento", validade: "Acesso válido até", exclusao: "Data da eliminação" },
  en: { plano: "Plan", valor: "Amount paid", data: "Payment date", validade: "Access valid until", exclusao: "Deletion date" },
  es: { plano: "Plan", valor: "Importe pagado", data: "Fecha del pago", validade: "Acceso válido hasta", exclusao: "Fecha de eliminación" },
  fr: { plano: "Formule", valor: "Montant payé", data: "Date du paiement", validade: "Accès valable jusqu'au", exclusao: "Date de suppression" },
  de: { plano: "Tarif", valor: "Bezahlter Betrag", data: "Zahlungsdatum", validade: "Zugang gültig bis", exclusao: "Löschdatum" },
  it: { plano: "Piano", valor: "Importo pagato", data: "Data del pagamento", validade: "Accesso valido fino al", exclusao: "Data di eliminazione" },
};

export interface DadosPagamento {
  meses?: number | null;
  valor?: unknown;
  moeda?: string | null;
  pagoEm?: string | null;
  validoAte?: string | null;
}

/** Quadro "Plano / Valor pago / Data do pagamento / Acesso válido até" (só as linhas que têm dado). */
export function resumoPagamento(d: DadosPagamento, idioma: IdiomaEmail): [string, string][] {
  const r = ROTULOS_RESUMO[idioma];
  const linhas: [string, string][] = [];
  const plano = nomePlano(d.meses ?? null, idioma);
  if (plano) linhas.push([r.plano, plano]);
  const valor = d.moeda ? formatarValor(d.valor, d.moeda, idioma) : "";
  if (valor) linhas.push([r.valor, valor]);
  const pago = formatarData(d.pagoEm ?? null, idioma);
  if (pago) linhas.push([r.data, pago]);
  const ate = formatarData(d.validoAte ?? null, idioma);
  if (ate) linhas.push([r.validade, ate]);
  return linhas;
}

// ---------- Mudança de plano no app ("Minha assinatura", 30/12/2026) ----------
export type MesesPlano = 1 | 3 | 6 | 12;
/** Preço cobrado em cada período (conferido nos 9 produtos da KawaiPay em 30/12/2026). Fora do Brasil é igual em toda moeda. */
const VALOR_BR: Record<MesesPlano, number> = { 1: 19.9, 3: 49.9, 6: 89.9, 12: 159.9 };
const VALOR_FORA: Record<MesesPlano, number> = { 1: 12, 3: 33, 6: 60, 12: 108 };

export interface OpcaoPlano { meses: MesesPlano; valor: number; porMes: number; moeda: string; url: string }

/**
 * Assinaturas antigas do Brasil (mensal 10889 e os três produtos 10610 a 10612): a compra de hoje é no 10609, que para a
 * KawaiPay é OUTRO produto, e ela só encerra a antiga dentro do mesmo produto. Nelas a troca é pelo suporte.
 */
const SKU_DE_OUTRO_PRODUTO = new Set([
  "KS10874", "222f90b2-8cc3-4c2c-859b-1fea4974d5e7", "KS10595", "767e7c85-a369-4b9b-a934-d620387c1e6c",
  "KS10596", "7ea7868a-266b-412b-bc52-bb5e1724ffb1", "KS10597", "873a311c-efed-4e76-99f7-a8d45ccea7ba",
]);

/**
 * Todos os outros planos, maiores e menores (dono, 01/01/2027), no produto que a pessoa JÁ paga (nunca o plano que ela já tem: para a KawaiPay, igual não
 * é troca). O produto sai do SKU gravado na compra (é ele que diz a moeda); sem SKU conhecido ou sem saber o período atual
 * devolve null: nunca chuta. `meses` é o período da última cobrança, para plano com nome antigo.
 * mesmoProduto = false: comprar aqui NÃO encerra a assinatura atual.
 */
export function planosParaMudar(sku: string | null | undefined, plano: string | null | undefined, meses?: number | null): { moeda: string; mesmoProduto: boolean; atual: number; lista: OpcaoPlano[] } | null {
  const prod: Produto | undefined = sku ? SKU_PRODUTO[sku] : undefined;
  const atual = mesesDoPlano(plano) ?? meses;
  if (!prod || !atual) return null;
  const valores = prod.moeda === "BRL" ? VALOR_BR : VALOR_FORA;
  const lista = ([1, 3, 6, 12] as const).filter((m) => m !== atual).map((m) => ({
    meses: m, valor: valores[m], porMes: Math.round(Math.round(valores[m] * 100) / m) / 100, moeda: prod.moeda,
    url: `${CK}/${prod.id}${prod.precos[m] ? `?price=${prod.precos[m]}` : ""}`,
  }));
  return { moeda: prod.moeda, mesmoProduto: !SKU_DE_OUTRO_PRODUTO.has(sku!), atual, lista };
}
