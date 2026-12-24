// E-mail automático da venda (23/12/2026, Noé; suspensa/reativada/atrasada e dados do pagamento em 24/12/2026):
// decide qual modelo sai para cada aviso da KawaiPay e põe na fila. Chamado DEPOIS que o acesso já foi gravado;
// qualquer erro aqui só vai para o log e nunca muda a resposta do webhook (a liberação do acesso não depende do e-mail).
import type { CompraLida, PlanoSku } from "./parse.ts";
import { chaveDoEvento } from "./parse.ts";
import type { ConteudoEnvio, IdiomaEmail, ModeloVenda } from "../_shared/email/modelos.ts";
import { cobrancaDoAviso, idiomaDaVenda, nomeDoAviso, pagamentoDoAviso } from "../_shared/email/idioma.ts";
import { WHATSAPP_PADRAO } from "../_shared/email/modelos.ts";
import { formatarData, mesesDoPlano, moedaDe, resumoPagamento } from "../_shared/email/renovar.ts";
import { automaticoLigado, cancelarAvisosPendentes, conteudoDoModelo, enfileirar, processarFila, type ConfigEmail, type Supa } from "../_shared/email/fila.ts";

/** Plano que vale para o e-mail: o do produto principal, senão o primeiro com validade. */
export function planoDaVenda(planos: PlanoSku[]): string | null {
  return planos.find((p) => p.principal)?.plan_name ?? planos.find((p) => p.months > 0)?.plan_name ?? null;
}
function planoPrincipal(planos: PlanoSku[]): PlanoSku | null {
  return planos.find((p) => p.principal) ?? planos.find((p) => p.months > 0) ?? null;
}

/** O que o webhook gravou (para o e-mail dizer a validade certa e saber se a pessoa estava suspensa). */
export interface EstadoGravado {
  /** assinatura_status ANTES deste aviso (ex.: "suspensa"). */
  statusAntes?: string | null;
  /** Validade depois deste aviso. */
  expiresAt?: string | null;
  /** SKU gravado na pessoa (produto dela, para o link de pagamento). */
  sku?: string | null;
  /** Suspender/reativar: o acesso foi de fato travado/destravado agora. */
  mudouAcesso?: boolean;
  /** A pessoa já tinha cadastro antes deste aviso (renovação de quem não existe aqui vira boas-vindas). */
  existia?: boolean;
}

/**
 * Qual e-mail sai:
 * - compra aprovada que liberou plano → boas-vindas; renovação → renovação, ou "reativada" se a pessoa estava
 *   suspensa (pagou depois da suspensão);
 * - assinatura cancelada → cancelamento; atrasada → atrasada (desligado por padrão);
 * - suspensa → suspensa (só se travou agora); reativada → reativada (só se destravou agora).
 * Só o adicional de idiomas (bump) não manda nada.
 */
export function modeloDaVenda(
  compra: Pick<CompraLida, "acao" | "evento"> & { periodo?: Pick<CompraLida["periodo"], "renovacao"> }, planos: PlanoSku[], estado: EstadoGravado = {},
): ModeloVenda | null {
  const temPlano = planos.some((p) => p.months > 0);
  if (compra.acao === "liberar" && temPlano) {
    // Renovação: evento próprio (cartão) ou compra_aprovada do pedido da renovação (Asaas: Pix/boleto, inclusive
    // a renovação paga depois da suspensão). Quem não tinha cadastro aqui recebe as boas-vindas.
    const renovacao = compra.evento === "assinatura_renovada" || (compra.evento === "compra_aprovada" && !!compra.periodo?.renovacao && estado.existia !== false);
    if (renovacao) return estado.statusAntes === "suspensa" ? "reativada" : "renovacao";
    return "boas_vindas";
  }
  if (compra.acao === "manter" && planos.length > 0) {
    if (compra.evento === "assinatura_cancelada") return "cancelamento";
    if (compra.evento === "assinatura_atrasada") return "atrasada";
  }
  if (compra.acao === "suspender" && planos.length > 0 && estado.mudouAcesso) return "suspensa";
  if (compra.acao === "reativar" && planos.length > 0 && estado.mudouAcesso) return "reativada";
  return null;
}

/** Dia em Brasília (AAAA-MM-DD). */
const diaBrasilia = (d: Date) => new Date(d.getTime() - 3 * 3_600_000).toISOString().slice(0, 10);

/**
 * Trava de repetição: o mesmo aviso (reenviado pela KawaiPay) não gera dois e-mails. A reativação chega em dois
 * avisos (assinatura_reativada + assinatura_renovada): os dois usam a mesma chave do dia, então sai um e-mail só.
 */
export function chaveDoEmail(modelo: ModeloVenda, compra: Pick<CompraLida, "evento" | "periodo" | "email">, hoje: Date = new Date()): string {
  if (modelo === "reativada") return `venda:reativada:${compra.periodo.assinaturaId || "-"}:${compra.email}:${diaBrasilia(hoje)}`;
  const base = chaveDoEvento(compra) ?? `${compra.evento || "legado"}:${compra.email}:${hoje.toISOString().slice(0, 10)}`;
  return `venda:${modelo}:${base}`;
}

const NOME_EVENTO: Record<string, string> = {
  compra_aprovada: "Compra aprovada", assinatura_renovada: "Renovação da assinatura", assinatura_cancelada: "Assinatura cancelada",
  assinatura_suspensa: "Assinatura suspensa", assinatura_reativada: "Assinatura reativada", assinatura_atrasada: "Assinatura atrasada",
};

/** Motivo gravado no registro de prova: qual aviso da KawaiPay gerou o e-mail e de qual pedido. */
export function motivoDaVenda(compra: Pick<CompraLida, "evento" | "periodo">, plano: string | null): { motivo: string; referencia: string | null } {
  const p = compra.periodo;
  const referencia = p.pedidoId ? `pedido ${p.pedidoId}` : p.assinaturaId ? `assinatura ${p.assinaturaId}${p.renovacaoNumero !== null ? ` (renovação ${p.renovacaoNumero})` : ""}` : null;
  const nome = NOME_EVENTO[compra.evento] ?? (compra.evento || "Compra aprovada");
  return { motivo: `${nome} na KawaiPay${referencia ? ` — ${referencia}` : ""}${plano ? ` · plano ${plano}` : ""}`, referencia };
}

/**
 * Extras do envio: link do botão e quadro de dados.
 * - renovação/reativada: quadro com plano, valor pago, data do pagamento e "acesso válido até";
 * - suspensa/atrasada: botão leva à cobrança que JÁ está aberta na adquirente (payment_url do aviso). Sem ela, ao
 *   WhatsApp do suporte. NUNCA ao checkout: a assinatura continua viva (suspensa não cancela nada na adquirente),
 *   e um checkout novo abriria uma segunda assinatura cobrando em dobro.
 */
export function extrasDaVenda(
  modelo: ModeloVenda, compra: Pick<CompraLida, "periodo">, raw: unknown, planos: PlanoSku[], estado: EstadoGravado, idioma: IdiomaEmail, agora: Date = new Date(),
  whatsapp: string = WHATSAPP_PADRAO,
): Pick<ConteudoEnvio, "link" | "dados" | "resumo"> {
  const principal = planoPrincipal(planos);
  const plano = principal?.plan_name ?? null;
  const sku = principal?.sku ?? estado.sku ?? null;
  if (modelo === "suspensa" || modelo === "atrasada") return { link: cobrancaDoAviso(raw).paymentUrl || whatsapp };
  if (modelo !== "renovacao" && modelo !== "reativada") return {};
  const pg = pagamentoDoAviso(raw);
  // Validade: a do evento (fim do período pago) ou a gravada agora; nunca uma data já passada.
  const candidatas = [compra.periodo.validoAte, estado.expiresAt].filter((v): v is string => !!v);
  const futura = candidatas.find((v) => {
    const t = /^\d{4}-\d{2}-\d{2}$/.test(v) ? Date.parse(`${v}T23:59:59-03:00`) : Date.parse(v);
    return Number.isFinite(t) && t > agora.getTime();
  }) ?? null;
  const meses = compra.periodo.meses ?? principal?.months ?? mesesDoPlano(plano);
  const resumo = resumoPagamento({ meses, valor: pg.valor, moeda: moedaDe(sku, plano, idioma), pagoEm: pg.pagoEm ?? agora.toISOString(), validoAte: futura }, idioma);
  return { resumo, dados: futura ? { valido_ate: formatarData(futura, idioma) } : {} };
}

export async function emailDaVenda(sb: Supa, cfg: ConfigEmail, compra: CompraLida, raw: unknown, planos: PlanoSku[], estado: EstadoGravado = {}): Promise<void> {
  try {
    // Pagou (compra ou renovação): os avisos de exclusão que ainda estavam na fila não saem mais.
    if (compra.acao === "liberar" && compra.email) {
      const n = await cancelarAvisosPendentes(sb, compra.email);
      if (n) console.log(`[email] ${n} aviso(s) de exclusão cancelado(s): a pessoa pagou`);
    }
    const modelo = modeloDaVenda(compra, planos, estado);
    if (!modelo || !compra.email) return;
    if (!(await automaticoLigado(sb, modelo))) { console.log(`[email] ${modelo} automático desligado no Admin`); return; }
    if (modelo === "renovacao") {
      // A reativação já mandou "seu acesso voltou" com os dados: a renovação que chega junto não repete.
      const desde = new Date(Date.now() - 6 * 3_600_000).toISOString();
      // Olha também o aviso da reativação já gravado (o e-mail dela entra na fila em segundo plano, depois).
      const [{ data: rec }, { data: ev }] = await Promise.all([
        sb.from("email_envios").select("id").eq("para", compra.email).eq("tipo", "reativada").gte("criado_em", desde).limit(1),
        sb.from("purchase_webhook_eventos").select("chave").eq("email", compra.email).eq("evento", "assinatura_reativada").gte("created_at", desde).limit(1),
      ]);
      if (rec?.length || ev?.length) { console.log("[email] renovação junto da reativação: já avisada"); return; }
    }
    const idioma = idiomaDaVenda(raw, planoDaVenda(planos));
    const conteudo: ConteudoEnvio = { ...(await conteudoDoModelo(sb, modelo, idioma)), ...extrasDaVenda(modelo, compra, raw, planos, estado, idioma, new Date(), cfg.whatsapp) };
    const r = await enfileirar(sb, {
      tipo: modelo, origem: "venda", idioma, para: compra.email, nome: nomeDoAviso(raw), conteudo,
      chave: chaveDoEmail(modelo, compra), criadoPor: "venda", ...motivoDaVenda(compra, planoDaVenda(planos)),
    });
    if (!r.ok) {
      if (r.repetido) console.log(`[email] ${modelo} desta venda já estava na fila (envio ${r.id ?? "?"})`);
      else console.error(`[email] não entrou na fila (${r.erro}). Rode o SQL 20261224010000_limpeza_e_avisos.sql.`);
      return;
    }
    const res = await processarFila(sb, cfg, { ids: [r.id], limite: 1 });
    console.log(`[email] ${modelo} (${idioma}) envio ${r.id}: ${res.enviados ? "enviado" : cfg.apiKey ? "na fila para nova tentativa" : "na fila (falta RESEND_API_KEY)"}`);
    // Aproveita a chamada para mandar o que ficou para trás na fila.
    await processarFila(sb, cfg, { limite: 5 });
  } catch (e) {
    console.error("[email] erro no e-mail da venda (acesso já liberado):", (e as Error).message);
  }
}
