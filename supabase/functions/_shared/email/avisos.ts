// Avisos antes da exclusão de quem não renovou (24/12/2026, Noé; regra do dono).
// Acesso venceu (approved_emails.expires_at) e a pessoa não renovou: a conta é apagada no "prazo" (vencimento +
// 30 dias; ver limpeza_prazo() no SQL). Antes disso saem 3 avisos: faltando 15, 7 e 1 dia. Cada um uma vez só
// por pessoa e por vencimento (chave única na fila). Quem renova sai da fila na hora (fila.ts → avisoAindaVale).
// Quem manda: o agendador diário (SQL limpeza_diaria → email-send {acao:"avisos_exclusao"}), só com
// limpeza_config.avisos_ligados = true. Sem Deno: o cliente do Supabase chega por parâmetro (testado no vitest).
import { AVISOS_EXCLUSAO, ehIdioma, WHATSAPP_PADRAO, type ConteudoEnvio, type IdiomaEmail, type ModeloAuto, type ModeloAviso } from "./modelos.ts";
import { normalizarIdioma } from "./idioma.ts";
import { formatarData, linkRenovar, mesesDoPlano, nomePlano, ROTULOS_RESUMO } from "./renovar.ts";
import { conteudoDoModelo, enfileirar, processarFila, type ConfigEmail, type Supa } from "./fila.ts";

const DIA = 86_400_000;

/**
 * Qual aviso cabe hoje, pelos dias que faltam até a exclusão: (7,15] → 15 · (1,7] → 7 · até 1 → 1.
 * Prazo já passado sem o aviso final ter saído (Resend fora, por ex.): sai o de 1 dia e a exclusão espera a
 * rodada seguinte (o SQL não apaga sem o aviso de 1 dia entregue ao Resend).
 * Se o agendador perder a janela do 15 ou do 7, ele não sai atrasado (o seguinte cobre).
 */
export function etapaDoAviso(prazo: string | Date, agora: Date = new Date()): 15 | 7 | 1 | null {
  const fim = new Date(prazo).getTime();
  if (!Number.isFinite(fim)) return null;
  const faltam = (fim - agora.getTime()) / DIA;
  if (faltam > 15) return null;
  if (faltam <= 1) return 1;
  if (faltam <= 7) return 7;
  return 15;
}

export interface PendenteAviso {
  email: string;
  plan: string | null;
  sku: string | null;
  expires_at: string;
  prazo: string;
  idioma: string | null;
}

/** Idioma do aviso: o do último e-mail que a pessoa recebeu (ou o do app), senão pelo plano (br_* = pt-BR), senão inglês. */
export function idiomaDoCliente(p: Pick<PendenteAviso, "idioma" | "plan">): IdiomaEmail {
  if (ehIdioma(p.idioma)) return p.idioma;
  const n = normalizarIdioma(p.idioma);
  if (n) return n;
  return String(p.plan ?? "").startsWith("br_") ? "pt-BR" : "en";
}

/** Dia do vencimento (Brasília) — entra na chave: se a pessoa renovar e vencer de novo, é outro ciclo de avisos. */
const diaBr = (iso: string) => new Date(new Date(iso).getTime() - 3 * 3_600_000).toISOString().slice(0, 10);

export function chaveDoAviso(etapa: 15 | 7 | 1, p: Pick<PendenteAviso, "email" | "expires_at">): string {
  return `exclusao:${etapa}:${p.email.trim().toLowerCase()}:${diaBr(p.expires_at)}`;
}

/** Link do botão e datas do aviso: "Renovar agora" no checkout do plano/idioma/moeda da pessoa. */
export function extrasDoAviso(p: PendenteAviso, idioma: IdiomaEmail): Pick<ConteudoEnvio, "link" | "dados"> {
  return {
    link: linkRenovar(p.sku, p.plan, idioma),
    dados: { valido_ate: formatarData(p.expires_at, idioma), data_exclusao: formatarData(p.prazo, idioma) },
  };
}

export interface ResumoAvisos { pendentes: number; enfileirados: number; repetidos: number; fora_da_janela: number; erros: number; enviados: number }

/** Roda uma vez por dia (agendador). Põe na fila o aviso que cabe a cada pessoa e manda. Nunca lança. */
export async function mandarAvisosExclusao(sb: Supa, cfg: ConfigEmail, agora: Date = new Date(), f?: typeof fetch): Promise<ResumoAvisos> {
  const r: ResumoAvisos = { pendentes: 0, enfileirados: 0, repetidos: 0, fora_da_janela: 0, erros: 0, enviados: 0 };
  const { data, error } = await sb.rpc("limpeza_avisos_pendentes");
  if (error) { console.error("[avisos] lista:", error.code ?? error.message); r.erros++; return r; }
  const lista = (data ?? []) as PendenteAviso[];
  r.pendentes = lista.length;
  const ids: number[] = [];
  for (const p of lista) {
    const etapa = etapaDoAviso(p.prazo, agora);
    if (!etapa) { r.fora_da_janela++; continue; }
    const modelo: ModeloAviso = AVISOS_EXCLUSAO[etapa];
    const idioma = idiomaDoCliente(p);
    try {
      const conteudo: ConteudoEnvio = { ...(await conteudoDoModelo(sb, modelo, idioma)), ...extrasDoAviso(p, idioma) };
      const fila = await enfileirar(sb, {
        tipo: modelo, origem: "automatico", idioma, para: p.email, conteudo, chave: chaveDoAviso(etapa, p), criadoPor: "agendador",
        motivo: `Aviso de exclusão (faltam ${etapa} dia${etapa > 1 ? "s" : ""}): acesso venceu em ${diaBr(p.expires_at)} e não foi renovado; exclusão em ${diaBr(p.prazo)}`,
        referencia: `vencimento ${diaBr(p.expires_at)}`,
      });
      if (fila.ok) { r.enfileirados++; ids.push(fila.id); } else if ("repetido" in fila && fila.repetido) r.repetidos++; else r.erros++;
    } catch {
      r.erros++;
    }
  }
  if (ids.length) {
    // Em lotes: a fila respeita a cota do Resend (o que não couber hoje sai amanhã sozinho).
    for (let i = 0; i < ids.length; i += 20) {
      const res = await processarFila(sb, cfg, { ids: ids.slice(i, i + 20), limite: 20, f, agora });
      r.enviados += res.enviados;
    }
  }
  return r;
}

/**
 * Envio manual (Admin) de um modelo que usa dados da assinatura: completa com o que está gravado na pessoa
 * (validade, data da exclusão, link do checkout do plano). Pessoa sem cadastro: só o texto do modelo.
 */
export async function extrasDoCliente(sb: Supa, email: string, modelo: ModeloAuto, idioma: IdiomaEmail, diasPadrao = 30, whatsapp: string = WHATSAPP_PADRAO): Promise<Pick<ConteudoEnvio, "link" | "dados" | "resumo">> {
  try {
    const { data: cfgL } = await sb.from("limpeza_config").select("dias").eq("id", 1).maybeSingle();
    const diasLimpeza = Number(cfgL?.dias) || diasPadrao;
    const { data } = await sb.from("approved_emails").select("plan, sku, expires_at").eq("email", email.trim().toLowerCase()).maybeSingle();
    if (!data) return {};
    const exp = data.expires_at as string | null;
    const dados: ConteudoEnvio["dados"] = {};
    if (exp) {
      dados.valido_ate = formatarData(exp, idioma);
      dados.data_exclusao = formatarData(new Date(new Date(exp).getTime() + diasLimpeza * DIA), idioma);
    }
    const extras: Pick<ConteudoEnvio, "link" | "dados" | "resumo"> = { dados };
    // Suspensa/atrasada: a assinatura continua viva na adquirente; checkout novo cobraria em dobro. Aqui (envio
    // manual) não há o link da fatura aberta: o botão leva ao WhatsApp do suporte, que manda o link certo.
    if (modelo === "suspensa" || modelo === "atrasada") extras.link = whatsapp;
    else if (modelo.startsWith("aviso_exclusao")) extras.link = linkRenovar(data.sku, data.plan, idioma);
    if (modelo === "renovacao" || modelo === "reativada") {
      const rot = ROTULOS_RESUMO[idioma];
      const plano = nomePlano(mesesDoPlano(data.plan), idioma);
      extras.resumo = [...(plano ? [[rot.plano, plano] as [string, string]] : []), ...(exp ? [[rot.validade, formatarData(exp, idioma)] as [string, string]] : [])];
    }
    return extras;
  } catch {
    return {};
  }
}
