// E-mail automático da venda (23/12/2026, Noé): decide qual modelo sai para cada aviso da KawaiPay e
// põe na fila. Chamado DEPOIS que o acesso já foi gravado; qualquer erro aqui só vai para o log e
// nunca muda a resposta do webhook (a liberação do acesso não depende do e-mail).
import type { CompraLida, PlanoSku } from "./parse.ts";
import { chaveDoEvento } from "./parse.ts";
import type { ModeloAuto } from "../_shared/email/modelos.ts";
import { idiomaDaVenda, nomeDoAviso } from "../_shared/email/idioma.ts";
import { automaticoLigado, conteudoDoModelo, enfileirar, processarFila, type ConfigEmail, type Supa } from "../_shared/email/fila.ts";

/** Plano que vale para o e-mail: o do produto principal, senão o primeiro com validade. */
export function planoDaVenda(planos: PlanoSku[]): string | null {
  return planos.find((p) => p.principal)?.plan_name ?? planos.find((p) => p.months > 0)?.plan_name ?? null;
}

/**
 * Qual e-mail sai: compra aprovada que liberou plano → boas-vindas (acesso); renovação → renovação;
 * assinatura cancelada → cancelamento. Só o adicional de idiomas (bump) não manda nada.
 */
export function modeloDaVenda(compra: Pick<CompraLida, "acao" | "evento">, planos: PlanoSku[]): ModeloAuto | null {
  const temPlano = planos.some((p) => p.months > 0);
  if (compra.acao === "liberar" && temPlano) return compra.evento === "assinatura_renovada" ? "renovacao" : "boas_vindas";
  if (compra.acao === "manter" && compra.evento === "assinatura_cancelada" && planos.length > 0) return "cancelamento";
  return null;
}

/** Trava de repetição: o mesmo aviso (reenviado pela KawaiPay) não gera dois e-mails. */
export function chaveDoEmail(modelo: ModeloAuto, compra: Pick<CompraLida, "evento" | "periodo" | "email">, hoje: Date = new Date()): string {
  const base = chaveDoEvento(compra) ?? `${compra.evento || "legado"}:${compra.email}:${hoje.toISOString().slice(0, 10)}`;
  return `venda:${modelo}:${base}`;
}

const NOME_EVENTO: Record<string, string> = {
  compra_aprovada: "Compra aprovada", assinatura_renovada: "Renovação da assinatura", assinatura_cancelada: "Assinatura cancelada",
};

/** Motivo gravado no registro de prova: qual aviso da KawaiPay gerou o e-mail e de qual pedido. */
export function motivoDaVenda(compra: Pick<CompraLida, "evento" | "periodo">, plano: string | null): { motivo: string; referencia: string | null } {
  const p = compra.periodo;
  const referencia = p.pedidoId ? `pedido ${p.pedidoId}` : p.assinaturaId ? `assinatura ${p.assinaturaId}${p.renovacaoNumero !== null ? ` (renovação ${p.renovacaoNumero})` : ""}` : null;
  const nome = NOME_EVENTO[compra.evento] ?? (compra.evento || "Compra aprovada");
  return { motivo: `${nome} na KawaiPay${referencia ? ` — ${referencia}` : ""}${plano ? ` · plano ${plano}` : ""}`, referencia };
}

export async function emailDaVenda(sb: Supa, cfg: ConfigEmail, compra: CompraLida, raw: unknown, planos: PlanoSku[]): Promise<void> {
  try {
    const modelo = modeloDaVenda(compra, planos);
    if (!modelo || !compra.email) return;
    if (!(await automaticoLigado(sb, modelo))) { console.log(`[email] ${modelo} automático desligado no Admin`); return; }
    const idioma = idiomaDaVenda(raw, planoDaVenda(planos));
    const conteudo = await conteudoDoModelo(sb, modelo, idioma);
    const r = await enfileirar(sb, {
      tipo: modelo, origem: "venda", idioma, para: compra.email, nome: nomeDoAviso(raw), conteudo,
      chave: chaveDoEmail(modelo, compra), criadoPor: "venda", ...motivoDaVenda(compra, planoDaVenda(planos)),
    });
    if (!r.ok) {
      if (r.repetido) console.log(`[email] ${modelo} desta venda já estava na fila (envio ${r.id ?? "?"})`);
      else console.error(`[email] não entrou na fila (${r.erro}). Rode o SQL 20261223010000_email_resend.sql.`);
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
