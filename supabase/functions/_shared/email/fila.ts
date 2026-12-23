// Fila de e-mails do FC (23/12/2026, Noé). Usada pela purchase-webhook (entrega da venda) e pela
// email-send (Admin). Sem import de Deno: o cliente do Supabase e o fetch chegam por parâmetro, e o
// vitest testa com um banco falso. Nunca escreve e-mail de cliente no log (só o id do envio).
import {
  AUTOMATICO_PADRAO, conteudoLivre, ehIdioma, montarEmail, padrao, REMETENTE_PADRAO, SUPORTE_EMAIL_PADRAO, APP_URL_PADRAO, WHATSAPP_PADRAO,
  type IdiomaEmail, type Modelo, type ModeloAuto, type TextoModelo,
} from "./modelos.ts";
import { enviarResend } from "./resend.ts";
import { COTA, esperaTentativa, iniciosUtc, MAX_TENTATIVAS } from "./status.ts";

// deno-lint-ignore no-explicit-any
export type Supa = any;

export interface ConfigEmail {
  apiKey: string | null;
  de: string;
  responderPara: string;
  appUrl: string;
  whatsapp: string;
}

export function lerConfig(env: (k: string) => string | undefined): ConfigEmail {
  return {
    apiKey: env("RESEND_API_KEY")?.trim() || null,
    de: env("EMAIL_FROM")?.trim() || REMETENTE_PADRAO,
    responderPara: env("EMAIL_REPLY_TO")?.trim() || SUPORTE_EMAIL_PADRAO,
    appUrl: (env("EMAIL_APP_URL")?.trim() || APP_URL_PADRAO).replace(/\/$/, ""),
    whatsapp: env("EMAIL_WHATSAPP")?.trim() || WHATSAPP_PADRAO,
  };
}

export interface LinhaEnvio {
  id: number;
  tipo: Modelo;
  idioma: string;
  para: string;
  nome: string | null;
  conteudo: TextoModelo;
  tentativas: number;
  status: string;
}

/** Texto do modelo: o editado no Admin (email_modelos) ou o padrão do código. */
export async function conteudoDoModelo(sb: Supa, modelo: ModeloAuto, idioma: IdiomaEmail): Promise<TextoModelo> {
  try {
    const { data, error } = await sb.from("email_modelos").select("assunto, titulo, texto, botao").eq("modelo", modelo).eq("idioma", idioma).maybeSingle();
    if (!error && data?.assunto && data?.texto) return { assunto: data.assunto, titulo: data.titulo ?? "", texto: data.texto, botao: data.botao ?? "" };
  } catch { /* tabela ainda não criada: vale o padrão */ }
  return padrao(modelo, idioma);
}

export async function automaticoLigado(sb: Supa, modelo: ModeloAuto): Promise<boolean> {
  try {
    const { data, error } = await sb.from("email_automaticos").select("ativo").eq("modelo", modelo).maybeSingle();
    if (!error && data && typeof data.ativo === "boolean") return data.ativo;
  } catch { /* sem tabela: padrão */ }
  return AUTOMATICO_PADRAO[modelo];
}

export interface NovoEnvio {
  tipo: Modelo;
  origem: "venda" | "admin" | "reenvio";
  idioma: IdiomaEmail;
  para: string;
  nome?: string | null;
  conteudo: TextoModelo;
  chave?: string | null;
  criadoPor?: string | null;
  reenvioDe?: number | null;
}

export type ResultadoFila = { ok: true; id: number } | { ok: false; repetido: true; id: number | null } | { ok: false; repetido: false; erro: string };

export async function enfileirar(sb: Supa, n: NovoEnvio): Promise<ResultadoFila> {
  const linha = {
    tipo: n.tipo, origem: n.origem, idioma: n.idioma, para: n.para.trim().toLowerCase(), nome: n.nome ?? null,
    conteudo: n.conteudo, assunto: n.conteudo.assunto, status: "na_fila", chave: n.chave ?? null,
    criado_por: n.criadoPor ?? null, reenvio_de: n.reenvioDe ?? null,
  };
  const { data, error } = await sb.from("email_envios").insert(linha).select("id").single();
  if (error?.code === "23505") {
    const { data: ja } = n.chave ? await sb.from("email_envios").select("id").eq("chave", n.chave).maybeSingle() : { data: null };
    return { ok: false, repetido: true, id: ja?.id ?? null };
  }
  if (error || !data) return { ok: false, repetido: false, erro: error?.code ?? "erro" };
  return { ok: true, id: Number(data.id) };
}

export interface Cota { dia: number; mes: number; limiteDia: number; limiteMes: number }

export async function lerCota(sb: Supa, agora: Date = new Date()): Promise<Cota> {
  const i = iniciosUtc(agora);
  const contar = async (desde: string) => {
    const { count, error } = await sb.from("email_envios").select("id", { count: "exact", head: true }).gte("enviado_em", desde);
    if (error) throw new Error(`cota_${error.code ?? "erro"}`);
    return count ?? 0;
  };
  const [dia, mes] = await Promise.all([contar(i.dia), contar(i.mes)]);
  return { dia, mes, limiteDia: COTA.dia, limiteMes: COTA.mes };
}

/** Monta o HTML/texto final de uma linha da fila (o mesmo usado na prévia do Admin). */
export function montarDaLinha(l: Pick<LinhaEnvio, "idioma" | "para" | "nome" | "conteudo">, cfg: Pick<ConfigEmail, "appUrl" | "whatsapp" | "responderPara">) {
  const idioma: IdiomaEmail = ehIdioma(l.idioma) ? l.idioma : "pt-BR";
  return montarEmail(l.conteudo, idioma, { nome: l.nome, email: l.para, link: cfg.appUrl, whatsapp: cfg.whatsapp, suporteEmail: cfg.responderPara });
}

export interface ResumoFila { enviados: number; falhas: number; adiados: number; ids: number[] }

type Fetch = typeof fetch;

/**
 * Manda o que está pronto na fila (ou só os ids pedidos). Respeita a cota do plano gratuito: sem cota,
 * o item volta para a fila e espera o dia (UTC) ou o mês seguinte. Nunca lança.
 */
export async function processarFila(sb: Supa, cfg: ConfigEmail, opts: { ids?: number[]; limite?: number; f?: Fetch; agora?: Date } = {}): Promise<ResumoFila> {
  const resumo: ResumoFila = { enviados: 0, falhas: 0, adiados: 0, ids: [] };
  if (!cfg.apiKey) return resumo; // sem chave: tudo fica na fila até o secret existir
  const { data: linhas, error } = await sb.rpc("email_pegar_fila", { _limite: opts.limite ?? 10, _ids: opts.ids?.length ? opts.ids : null });
  if (error) { console.error("[email] fila:", error.code ?? error.message); return resumo; }
  if (!linhas?.length) return resumo;

  let cota: Cota | null = null;
  try { cota = await lerCota(sb, opts.agora); } catch (e) { console.warn("[email] cota não lida:", (e as Error).message); }
  const agora = opts.agora ?? new Date();

  for (const l of linhas as LinhaEnvio[]) {
    resumo.ids.push(l.id);
    // Cota esgotada: devolve para a fila sem gastar tentativa.
    if (cota && (cota.dia >= cota.limiteDia || cota.mes >= cota.limiteMes)) {
      const mesEsgotado = cota.mes >= cota.limiteMes;
      const proxima = mesEsgotado
        ? new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth() + 1, 1)).toISOString()
        : iniciosUtc(agora).amanha;
      await sb.from("email_envios").update({
        status: "na_fila", tentativas: Math.max(0, l.tentativas - 1), erro: mesEsgotado ? "limite_mensal" : "limite_diario",
        proxima_tentativa: proxima, atualizado_em: new Date().toISOString(),
      }).eq("id", l.id);
      resumo.adiados++;
      continue;
    }

    const pronto = montarDaLinha(l, cfg);
    const r = await enviarResend(cfg.apiKey, {
      de: cfg.de, para: l.para, responderPara: cfg.responderPara, assunto: pronto.assunto, html: pronto.html, texto: pronto.texto,
      tags: { tipo: l.tipo, envio: String(l.id) }, chave: `fc-envio-${l.id}`,
    }, opts.f);
    const agoraIso = new Date().toISOString();
    if (r.ok) {
      await sb.from("email_envios").update({
        status: "enviado", resend_id: r.id, erro: null, enviado_em: agoraIso, evento_em: agoraIso, atualizado_em: agoraIso,
      }).eq("id", l.id);
      if (cota) { cota.dia++; cota.mes++; }
      resumo.enviados++;
      continue;
    }
    const tentarDeNovo = r.temporario && l.tentativas < MAX_TENTATIVAS;
    const proxima = r.limite === "dia" ? iniciosUtc(agora).amanha
      : r.limite === "mes" ? new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth() + 1, 1)).toISOString()
      : new Date(Date.now() + esperaTentativa(l.tentativas)).toISOString();
    await sb.from("email_envios").update({
      status: tentarDeNovo ? "na_fila" : "falhou", erro: r.erro, proxima_tentativa: proxima, atualizado_em: agoraIso,
    }).eq("id", l.id);
    if (r.limite && cota) { if (r.limite === "dia") cota.dia = cota.limiteDia; else cota.mes = cota.limiteMes; }
    console.warn(`[email] envio ${l.id}: ${r.erro} (HTTP ${r.status})${tentarDeNovo ? " — fica na fila" : ""}`);
    if (tentarDeNovo) resumo.adiados++; else resumo.falhas++;
  }
  return resumo;
}

/** Conteúdo para o tipo pedido: modelo (editado ou padrão) ou mensagem livre. */
export async function conteudoPara(sb: Supa, tipo: Modelo, idioma: IdiomaEmail, livre?: { assunto: string; texto: string; comBotao?: boolean }): Promise<TextoModelo> {
  if (tipo === "livre") return conteudoLivre(livre?.assunto ?? "", livre?.texto ?? "", !!livre?.comBotao, idioma);
  return conteudoDoModelo(sb, tipo, idioma);
}
