// Leitura do payload de compra — lógica pura, sem Deno nem Supabase, para ser testada no vitest
// (src/test/purchase-webhook-parse.test.ts) e usada pelo index.ts.
//
// Formato da KawaiPay (dispatch-webhooks): { events: [{ event_key, event_name, data: { customer_email,
// product_id, product_sku, status, … } }], order_bumps: [{ product_id, product_sku, … }], upsells: [...] }.
// Formatos antigos (Hotmart, Kiwify, Eduzz, campo direto) continuam aceitos como "liberar".

export type Acao = "liberar" | "bloquear" | "manter" | "suspender" | "reativar" | "ignorar";

export interface ItemCompra {
  /** Identificadores possíveis do produto: o sku_plans.sku pode ser o SKU ou o id da KawaiPay. */
  candidatos: string[];
  origem: "principal" | "bump" | "upsell";
}

/**
 * Período da assinatura informado pela própria KawaiPay (commits "tipo de venda e período do plano em
 * todos os eventos"): billing_interval / periodo_plano_meses / acesso_valido_ate / subscription_id /
 * renovacao_numero. Os produtos internacionais têm 4 planos no MESMO produto, então a duração só vem daqui.
 */
export interface PeriodoEvento {
  /** Meses do plano (monthly=1, quarterly=3, semiannual=6, yearly=12); null = o evento não informou. */
  meses: number | null;
  /** Fim do período pago (AAAA-MM-DD em Brasília) mandado pela KawaiPay; null = não veio. */
  validoAte: string | null;
  assinaturaId: string | null;
  renovacaoNumero: number | null;
  /** Id do pedido (uuid; cada renovação gera pedido novo na KawaiPay). */
  pedidoId: string | null;
  /**
   * A cobrança é uma renovação (sale_type "renewal" ou renovacao_numero ≥ 1). No Asaas (Pix/boleto BR) a
   * renovação paga chega como compra_aprovada do pedido da renovação, não como assinatura_renovada.
   */
  renovacao?: boolean;
}

export interface CompraLida {
  acao: Acao;
  /** event_key normalizado (compra_aprovada, reembolso…); "" quando o payload não tem evento. */
  evento: string;
  email: string | null;
  itens: ItemCompra[];
  periodo: PeriodoEvento;
  /** Cancelamento da assinatura ANTIGA porque a pessoa mudou de plano (não é desistência). */
  troca?: true;
}

/**
 * Troca de plano (KawaiPay, 30/12/2026): paga a nova, a KawaiPay encerra a antiga e avisa assinatura_cancelada com
 * cancel_reason "troca_de_plano" e o id da nova. Só o motivo decide; sem ele, o index.ts compara o id da assinatura.
 */
export function ehTrocaDePlano(evento: string, data: Record<string, unknown>): boolean {
  return evento === "assinatura_cancelada" && String(data.cancel_reason ?? "").trim().toLowerCase() === "troca_de_plano";
}

/** Eventos que liberam acesso. Renovação da assinatura chega como evento próprio (não repete compra_aprovada). */
const LIBERAM = new Set(["compra_aprovada", "assinatura_renovada"]);
/** Eventos que tiram o acesso. */
const BLOQUEIAM = new Set(["reembolso", "chargeback", "estorno"]);
/**
 * Eventos que NÃO mexem na validade: assinatura cancelada mantém o acesso até o fim do período já pago
 * (a validade gravada vence sozinha); atrasada idem — se a KawaiPay conseguir cobrar, chega
 * assinatura_renovada e estende. Só ficam registrados em approved_emails.assinatura_status.
 */
const MANTEM = new Set(["assinatura_cancelada", "assinatura_atrasada"]);
/**
 * Modelo da KawaiPay (24/12/2026): Pix/boleto vencido há 3 dias sem pagamento → assinatura_suspensa (trava o
 * acesso, nada é apagado nem cancelado); pagou depois → assinatura_reativada (destrava; a renovação chega junto
 * como assinatura_renovada e estende a validade). Cartão não passa por suspensão.
 */
const SUSPENDE = "assinatura_suspensa";
const REATIVA = "assinatura_reativada";
/** Status de pedido que valem como aprovado quando o evento não vem nomeado. */
const STATUS_APROVADO = new Set(["paid", "approved", "aprovado", "pago", "completed"]);
const STATUS_REEMBOLSO = new Set(["refunded", "reembolsado", "chargeback", "charged_back"]);

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const str = (v: unknown): string => (v === null || v === undefined ? "" : String(v).trim());

/** Chave do evento: event_key da KawaiPay ou, na falta, o event_name ("Compra aprovada" → compra_aprovada). */
export function normalizarEvento(ev: Obj): string {
  const key = str(ev.event_key);
  if (key) return key.toLowerCase();
  const nome = str(ev.event_name).toLowerCase();
  if (!nome) return "";
  return nome.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

/** KawaiPay (tem events[]): só o evento decide; status é reserva quando o evento vem vazio. */
function acaoDoEvento(evento: string, status: string): Acao {
  if (LIBERAM.has(evento)) return "liberar";
  if (BLOQUEIAM.has(evento) || evento.includes("reembols") || evento.includes("chargeback")) return "bloquear";
  if (MANTEM.has(evento)) return "manter";
  if (evento === SUSPENDE) return "suspender";
  if (evento === REATIVA) return "reativar";
  if (evento) return "ignorar"; // compra_recusada, pix_gerado, carrinho_abandonado…
  const s = status.toLowerCase();
  if (STATUS_APROVADO.has(s)) return "liberar";
  if (STATUS_REEMBOLSO.has(s)) return "bloquear";
  return "ignorar";
}

/** Formatos antigos (sem events[]): essas plataformas só chamavam na aprovação; sem status, libera como antes. */
function acaoLegada(status: string): Acao {
  const s = status.toLowerCase();
  if (!s || STATUS_APROVADO.has(s)) return "liberar";
  if (STATUS_REEMBOLSO.has(s)) return "bloquear";
  return "ignorar";
}

function candidatosDoItem(data: Obj): string[] {
  const vistos = new Set<string>();
  const add = (v: unknown) => { const s = str(v); if (s) vistos.add(s); };
  add(data.product_sku);
  add(data.sku);
  add(data.product_id);
  add(data.product_code);
  add(data.offer_code);
  if (isObj(data.product)) { add(data.product.sku); add(data.product.id); }
  if (isObj(data.purchase)) {
    const p = data.purchase;
    if (isObj(p.offer)) add(p.offer.code);
    if (isObj(p.product)) add(p.product.id);
  }
  if (isObj(data.Product)) add(data.Product.id);
  if (isObj(data.plan)) add(data.plan.id);
  add(data.key); // Eduzz / Monetizze
  return [...vistos];
}

function emailDe(data: Obj): string | null {
  const direto = str(data.customer_email) || str(data.email);
  if (direto) return direto.toLowerCase();
  if (isObj(data.buyer)) { const e = str(data.buyer.email); if (e) return e.toLowerCase(); }
  if (isObj(data.purchase) && isObj(data.purchase.buyer)) { const e = str(data.purchase.buyer.email); if (e) return e.toLowerCase(); }
  if (isObj(data.Customer)) { const e = str(data.Customer.email); if (e) return e.toLowerCase(); }
  if (isObj(data.customer)) { const e = str(data.customer.email); if (e) return e.toLowerCase(); }
  return null;
}

function itensExtras(body: Obj, chave: "order_bumps" | "upsells", origem: ItemCompra["origem"]): ItemCompra[] {
  const lista = body[chave];
  if (!Array.isArray(lista)) return [];
  return lista
    .filter(isObj)
    // Um bump reembolsado/pendente não libera nada.
    .filter((item) => { const s = str(item.status).toLowerCase(); return !s || STATUS_APROVADO.has(s); })
    .map((item) => ({ candidatos: candidatosDoItem(item), origem }))
    .filter((item) => item.candidatos.length > 0);
}

const MESES_DO_INTERVALO: Record<string, number> = {
  monthly: 1, mensal: 1, month: 1,
  quarterly: 3, trimestral: 3,
  semiannual: 6, semestral: 6, semiannually: 6,
  yearly: 12, anual: 12, annual: 12, year: 12,
};

const PERIODO_VAZIO: PeriodoEvento = { meses: null, validoAte: null, assinaturaId: null, renovacaoNumero: null, pedidoId: null };

/** Período do plano lido do evento. Semanal (meses 0) e valores estranhos ficam null (vale o sku_plans). */
export function periodoDoEvento(data: Obj): PeriodoEvento {
  let meses: number | null = MESES_DO_INTERVALO[str(data.billing_interval).toLowerCase()] ?? null;
  if (meses === null) {
    const n = Number(data.periodo_plano_meses);
    if (Number.isInteger(n) && n > 0 && n <= 36) meses = n;
  }
  const ate = str(data.acesso_valido_ate);
  const renov = Number(data.renovacao_numero);
  return {
    meses,
    validoAte: /^\d{4}-\d{2}-\d{2}$/.test(ate) ? ate : null,
    assinaturaId: str(data.subscription_id) || null,
    renovacaoNumero: str(data.renovacao_numero) !== "" && Number.isInteger(renov) && renov >= 0 ? renov : null,
    pedidoId: str(data.order_uuid) || str(data.order_id) || null,
    renovacao: str(data.sale_type).toLowerCase() === "renewal" || (Number.isInteger(renov) && renov >= 1),
  };
}

/**
 * Chave do evento para não aplicar duas vezes o mesmo aviso (a KawaiPay reenvia; adquirentes repetem).
 * evento + pedido + e-mail: cada cobrança (inclusive cada renovação no Stripe/Pagar.me/Asaas) tem
 * pedido novo, e o e-mail entra para o "reenviar webhook" depois de corrigir o e-mail funcionar.
 * Sem pedido, a renovação usa assinatura + número. null = sem como identificar: processa sem trava.
 */
export function chaveDoEvento(c: Pick<CompraLida, "evento" | "periodo" | "email">): string | null {
  if (!c.evento || !c.email) return null;
  const p = c.periodo;
  if (p.pedidoId) return `${c.evento}:${p.pedidoId}:${c.email}`;
  if (c.evento === "assinatura_renovada" && p.assinaturaId && p.renovacaoNumero !== null) {
    return `${c.evento}:${p.assinaturaId}:${p.renovacaoNumero}:${c.email}`;
  }
  return null;
}

/** Lê o payload num formato único. Nunca lança: payload estranho vira acao "ignorar". */
export function lerCompra(raw: unknown): CompraLida {
  // A KawaiPay pode mandar o corpo embrulhado ({ body: {...} }) ou numa lista.
  let body: unknown = raw;
  if (Array.isArray(body)) body = body[0];
  if (isObj(body) && isObj(body.body) && (Array.isArray(body.body.events) || body.body.customer_email)) body = body.body;
  if (!isObj(body)) return { acao: "ignorar", evento: "", email: null, itens: [], periodo: PERIODO_VAZIO };

  const events = Array.isArray(body.events) ? body.events.filter(isObj) : [];
  const ev = events[0] ?? null;
  // Formato KawaiPay com a lista de eventos vazia: nada a fazer.
  if (Array.isArray(body.events) && !ev) return { acao: "ignorar", evento: "", email: null, itens: [], periodo: PERIODO_VAZIO };
  const data: Obj = ev ? (isObj(ev.data) ? ev.data : ev) : body;
  const evento = ev ? normalizarEvento(ev) : "";
  const status = str(data.status);
  const acao = ev ? acaoDoEvento(evento, status) : acaoLegada(status);

  // Formatos antigos sem data.* no topo: o produto vem em body.data (Hotmart).
  const fonteProduto: Obj = isObj(body.data) && !ev ? { ...body, ...(body.data as Obj) } : data;
  const email = emailDe(data) ?? (isObj(body.data) ? emailDe(body.data as Obj) : null) ?? emailDe(body);

  const itens: ItemCompra[] = [];
  const principal = candidatosDoItem(fonteProduto);
  if (principal.length) itens.push({ candidatos: principal, origem: "principal" });
  itens.push(...itensExtras(body, "order_bumps", "bump"));
  itens.push(...itensExtras(body, "upsells", "upsell"));

  const periodo = ev ? periodoDoEvento(data) : PERIODO_VAZIO;
  return { acao, evento, email, itens, periodo, ...(ehTrocaDePlano(evento, data) ? { troca: true as const } : {}) };
}

export interface PlanoSku {
  sku: string;
  plan_name: string;
  months: number;
  unlocks_languages?: boolean | null;
  /**
   * Idiomas avulsos que este SKU libera (order bump de pagamento único, 24/12/2026): en, es, fr, de, it, pt-PT.
   * Vai para approved_emails.idiomas_extras e fica enquanto a conta existir (não depende da validade).
   */
  idiomas?: string[] | null;
  /** Só do plano do produto principal: fim do período pago informado pela KawaiPay (piso da validade). */
  valido_ate?: string | null;
  /** Plano do produto principal do pedido: é o nome que fica gravado (upsell/bump não troca o plano). */
  principal?: boolean;
  /** De qual item do aviso veio (produto principal, bump ou upsell). */
  origem?: ItemCompra["origem"];
}

const SUFIXO_MESES: Record<number, string> = { 1: "mensal", 3: "3m", 6: "6m", 12: "12m" };

/**
 * Junta o que veio do sku_plans com o período do evento, só no item PRINCIPAL (bump/upsell são outros produtos):
 * - intl_*: months passa a ser o do evento (4 planos no mesmo SKU) e o nome vira intl_mensal/_3m/_6m/_12m;
 * - br_*: igual ao intl desde 23/12/2026 (um produto BR com os 4 planos): br_mensal/_3m/_6m/_12m;
 * - SKU e uuid do mesmo produto contam uma vez só;
 * - valido_ate do evento vai junto, como piso.
 * SKU com months = 0 (adicional de idiomas) continua sem validade.
 */
export function planosComPeriodo(compra: Pick<CompraLida, "itens" | "periodo">, planos: PlanoSku[]): PlanoSku[] {
  const { meses, validoAte } = compra.periodo;
  const saida: PlanoSku[] = [];
  const usados = new Set<PlanoSku>();
  for (const item of compra.itens) {
    // SKU e id do MESMO produto podem estar os dois no sku_plans: um item vale um plano só
    // (senão a validade somaria duas vezes). Preferência: o que dá validade.
    const doItem = planos.filter((p) => item.candidatos.includes(p.sku) && !usados.has(p));
    if (doItem.length === 0) continue;
    const p = doItem.find((x) => x.months > 0) ?? doItem[0];
    doItem.forEach((x) => usados.add(x));
    const out: PlanoSku = { ...p, origem: item.origem };
    if (item.origem === "principal" && p.months > 0) {
      out.principal = true;
      // intl e BR têm os 4 planos no mesmo produto: vale o período do evento.
      const prefixo = p.plan_name.startsWith("intl_") ? "intl" : p.plan_name.startsWith("br_") ? "br" : null;
      if (meses && meses > 0 && prefixo) {
        out.months = meses;
        out.plan_name = `${prefixo}_${SUFIXO_MESES[meses] ?? `${meses}m`}`;
      }
      if (validoAte) out.valido_ate = validoAte;
    }
    saida.push(out);
  }
  return saida;
}

/** Fim do dia AAAA-MM-DD em Brasília (UTC−3, sem horário de verão desde 2019), em ISO UTC. */
export function fimDoDiaBrasilia(dia: string): string | null {
  const d = new Date(`${dia}T23:59:59.000-03:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export interface EstadoAcesso {
  plan: string | null;
  expires_at: string | null;
  idiomas_liberados: boolean;
}

/**
 * Validade nova: soma `months` a partir do maior entre agora e a validade atual
 * (renovação antes de vencer não perde dias; depois de vencer, conta de hoje).
 */
export function calcularValidade(atual: string | null | undefined, months: number, agora: Date = new Date()): string {
  const atualDate = atual ? new Date(atual) : null;
  const base = atualDate && !Number.isNaN(atualDate.getTime()) && atualDate > agora ? new Date(atualDate) : new Date(agora);
  const dia = base.getUTCDate();
  base.setUTCDate(1);
  base.setUTCMonth(base.getUTCMonth() + months);
  // Dia 31 num mês de 30: fica no último dia do mês, sem pular para o seguinte.
  const ultimo = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
  base.setUTCDate(Math.min(dia, ultimo));
  return base.toISOString();
}

/**
 * Aplica os planos encontrados ao estado atual do e-mail.
 * - Plano com months > 0: estende a validade e grava plan/sku.
 * - unlocks_languages: liga idiomas_liberados (adicional ou plano internacional) sem mexer na validade.
 * - Devolve null quando nenhum SKU conhecido apareceu (não liberar: pode ser um e-book da Livraria
 *   vendido na mesma loja da KawaiPay).
 */
export function aplicarPlanos(atual: EstadoAcesso | null, planos: PlanoSku[], agora: Date = new Date()): (EstadoAcesso & { sku: string | null }) | null {
  if (planos.length === 0) return null;
  const estado: EstadoAcesso & { sku: string | null } = {
    plan: atual?.plan ?? null,
    expires_at: atual?.expires_at ?? null,
    idiomas_liberados: atual?.idiomas_liberados ?? false,
    sku: null,
  };
  // Planos com validade primeiro, do maior para o menor, para a validade final não depender da ordem.
  const comValidade = planos.filter((p) => p.months > 0).sort((a, b) => b.months - a.months);
  for (const p of comValidade) {
    estado.expires_at = calcularValidade(estado.expires_at, p.months, agora);
    // Piso: a KawaiPay diz até quando o período está pago; nunca fica antes disso.
    const piso = p.valido_ate ? fimDoDiaBrasilia(p.valido_ate) : null;
    if (piso && new Date(piso) > new Date(estado.expires_at)) estado.expires_at = piso;
    estado.plan = p.plan_name;
    estado.sku = p.sku;
  }
  const doPrincipal = comValidade.find((p) => p.principal);
  if (doPrincipal) { estado.plan = doPrincipal.plan_name; estado.sku = doPrincipal.sku; }
  if (planos.some((p) => p.unlocks_languages)) estado.idiomas_liberados = true;
  if (!estado.sku) estado.sku = planos[0].sku;
  return estado;
}

// ---------- Idiomas avulsos (order bump de pagamento único, 24/12/2026) ----------
// No Brasil o plano vem só com pt-BR; cada idioma extra é um produto da KawaiPay (ou "Todos os 6").
// O sku_plans diz quais idiomas cada SKU libera (coluna idiomas). A compra soma em idiomas_extras;
// reembolso/chargeback daquele produto tira só os idiomas dele (os que outro produto ainda pago cobre ficam).

/** Idiomas que podem ser comprados à parte (o pt-BR já vem no plano brasileiro). */
export const IDIOMAS_AVULSOS = ["en", "es", "fr", "de", "it", "pt-PT"] as const;

/** Idiomas válidos que o SKU libera, sem repetir, na ordem de IDIOMAS_AVULSOS. */
export function idiomasDoPlano(p: Pick<PlanoSku, "idiomas">): string[] {
  const lista = Array.isArray(p.idiomas) ? p.idiomas.map((x) => str(x)) : [];
  return IDIOMAS_AVULSOS.filter((code) => lista.includes(code));
}

export interface CompraDeIdiomas {
  /** Produto (plan_name do sku_plans: idioma_en, idiomas_todos…): SKU e uuid do mesmo produto contam uma vez. */
  produto: string;
  idiomas: string[];
}

/** Produtos de idioma presentes no aviso (bump ou item principal), um por produto. */
export function idiomasDaCompra(planos: PlanoSku[]): CompraDeIdiomas[] {
  const porProduto = new Map<string, Set<string>>();
  for (const p of planos) {
    const idiomas = idiomasDoPlano(p);
    if (!idiomas.length) continue;
    const set = porProduto.get(p.plan_name) ?? new Set<string>();
    idiomas.forEach((i) => set.add(i));
    porProduto.set(p.plan_name, set);
  }
  return [...porProduto].map(([produto, set]) => ({ produto, idiomas: IDIOMAS_AVULSOS.filter((c) => set.has(c)) }));
}

// ---------- Suspensão / reativação (KawaiPay 24/12/2026) ----------

/** Status gravados por reembolso/chargeback: travados de vez; suspensão/reativação não mexem neles. */
const BLOQUEIO_DEFINITIVO = new Set(["reembolsada", "chargeback"]);

export interface AcessoAtual {
  status: string | null;
  bloqueado: boolean;
  expires_at: string | null;
}

/**
 * O que fazer com um aviso de suspensão/reativação, olhando o estado gravado (avisos fora de ordem e repetidos):
 * - travar/destravar: muda bloqueado e grava o status;
 * - so_status: só grava assinatura_status = "ativa" (reativada de quem não estava suspenso);
 * - nada: não mexe em nada (reembolso/chargeback; já travado por outro motivo; suspensão velha de um período pago).
 * Suspensão velha = a KawaiPay diz que o período está pago até uma data futura (acesso_valido_ate) E a validade
 * gravada aqui também está no futuro: o aviso é de antes do pagamento (ex.: reenviado depois da reativação).
 * Numa suspensão de verdade o período venceu há 3 dias, então acesso_valido_ate está no passado.
 */
export function decidirSuspensao(
  acao: "suspender" | "reativar", atual: AcessoAtual, validoAte: string | null, agora: Date = new Date(),
): { fazer: "travar" | "destravar" | "so_status" | "nada"; motivo: string } {
  const status = atual.status ?? null;
  if (status && BLOQUEIO_DEFINITIVO.has(status)) return { fazer: "nada", motivo: `status_${status}` };
  if (acao === "reativar") return status === "suspensa" ? { fazer: "destravar", motivo: "reativada" } : { fazer: "so_status", motivo: "nao_estava_suspensa" };
  // Já travado por outro motivo (reembolso antigo sem status, bloqueio manual): a suspensão não "assume" a trava,
  // senão a reativação depois destravaria quem não devia.
  if (atual.bloqueado && status !== "suspensa") return { fazer: "nada", motivo: "ja_bloqueado" };
  const fimPago = validoAte ? fimDoDiaBrasilia(validoAte) : null;
  const pagoNoFuturo = !!fimPago && new Date(fimPago).getTime() > agora.getTime();
  const validadeNoFuturo = !!atual.expires_at && Date.parse(atual.expires_at) > agora.getTime();
  if (pagoNoFuturo && validadeNoFuturo) return { fazer: "nada", motivo: "periodo_ja_pago" };
  return { fazer: "travar", motivo: "suspensa" };
}

// ---------- Autenticidade do aviso ----------
// A KawaiPay (dispatch-webhooks) manda `Authorization: Bearer <token do webhook>` quando o webhook tem
// token cadastrado. O mesmo valor fica no secret KAWAIPAY_WEBHOOK_TOKEN desta função.
// - Secret definido: só passa aviso com o token certo (comparação em tempo constante).
// - Secret vazio: modo de transição (aceita e registra no log), para não recusar compra real
//   enquanto o token não estiver cadastrado nos dois webhooks do FC na KawaiPay.

export type Autorizacao = { ok: true; modo: "token" | "sem_token" } | { ok: false; motivo: "sem_header" | "token_errado" };

/** Comparação de texto em tempo constante (não revela pelo tempo quantos caracteres batem). */
export function iguaisTempoConstante(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let dif = ea.length ^ eb.length;
  const n = Math.max(ea.length, eb.length);
  for (let i = 0; i < n; i++) dif |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return dif === 0;
}

export function autorizarAviso(authorization: string | null | undefined, tokenEsperado: string | null | undefined): Autorizacao {
  const esperado = str(tokenEsperado);
  if (!esperado) return { ok: true, modo: "sem_token" };
  const h = str(authorization);
  const recebido = /^bearer\s+/i.test(h) ? h.replace(/^bearer\s+/i, "").trim() : "";
  if (!recebido) return { ok: false, motivo: "sem_header" };
  return iguaisTempoConstante(recebido, esperado) ? { ok: true, modo: "token" } : { ok: false, motivo: "token_errado" };
}
