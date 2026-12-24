// Fila de e-mails do FC (23/12/2026, Noé). Usada pela purchase-webhook (entrega da venda) e pela
// email-send (Admin). Sem import de Deno: o cliente do Supabase e o fetch chegam por parâmetro, e o
// vitest testa com um banco falso. Nunca escreve e-mail de cliente no log (só o id do envio).
import {
  AUTOMATICO_PADRAO, conteudoLivre, ehIdioma, ehModeloAviso, montarEmail, padrao, REMETENTE_PADRAO, SUPORTE_EMAIL_PADRAO, APP_URL_PADRAO, WHATSAPP_PADRAO,
  type ConteudoEnvio, type IdiomaEmail, type Modelo, type ModeloAuto, type TextoModelo,
} from "./modelos.ts";
import { enviarResend } from "./resend.ts";
import { COTA, esperaTentativa, iniciosUtc, MAX_TENTATIVAS } from "./status.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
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
  conteudo: ConteudoEnvio;
  tentativas: number;
  status: string;
  origem?: string | null;
  criado_em?: string | null;
}

/**
 * Registro de prova (email_eventos). Nunca lança: falha no registro não pode travar o envio.
 * O detalhe nunca leva a chave do Resend; leva só o necessário para provar o que aconteceu.
 */
export async function registrarEvento(
  sb: Supa, envioId: number, tipo: string, detalhe: Record<string, unknown> | null = null,
  opts: { origem?: "sistema" | "resend" | "consulta"; ocorreuEm?: string; avisoId?: string | null } = {},
): Promise<"ok" | "repetido" | "erro"> {
  try {
    const { error } = await sb.from("email_eventos").insert({
      envio_id: envioId, tipo, detalhe, origem: opts.origem ?? "sistema",
      ocorreu_em: opts.ocorreuEm ?? new Date().toISOString(), aviso_id: opts.avisoId ?? null,
    });
    if (error?.code === "23505") return "repetido";
    if (error) { console.warn(`[email] evento ${tipo} do envio ${envioId} não registrado (${error.code ?? "erro"})`); return "erro"; }
    return "ok";
  } catch {
    return "erro";
  }
}

export interface SituacaoEndereco { spam: boolean; spamEm: string | null; devolvido: boolean; devolvidoEm: string | null }

/** Se o endereço já marcou um e-mail nosso como spam ou devolveu (bounce). */
export async function situacaoDoEndereco(sb: Supa, email: string): Promise<SituacaoEndereco> {
  const r: SituacaoEndereco = { spam: false, spamEm: null, devolvido: false, devolvidoEm: null };
  const { data } = await sb.from("email_envios").select("status, evento_em").eq("para", email.trim().toLowerCase())
    .in("status", ["spam", "devolvido"]).order("evento_em", { ascending: false }).limit(20);
  for (const l of (data ?? []) as { status: string; evento_em: string | null }[]) {
    if (l.status === "spam" && !r.spam) { r.spam = true; r.spamEm = l.evento_em; }
    if (l.status === "devolvido" && !r.devolvido) { r.devolvido = true; r.devolvidoEm = l.evento_em; }
  }
  return r;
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
  /** automatico = aviso de exclusão mandado pelo agendador diário (24/12/2026). */
  origem: "venda" | "admin" | "reenvio" | "automatico";
  idioma: IdiomaEmail;
  para: string;
  nome?: string | null;
  conteudo: ConteudoEnvio;
  chave?: string | null;
  criadoPor?: string | null;
  reenvioDe?: number | null;
  /** Por que este e-mail saiu (prova): "Compra aprovada — pedido X", "Envio manual por admin Y: motivo". */
  motivo: string;
  /** Pedido/assinatura que gerou o envio, quando houver. */
  referencia?: string | null;
  confirmouSpam?: boolean;
}

export type ResultadoFila = { ok: true; id: number } | { ok: false; repetido: true; id: number | null } | { ok: false; repetido: false; erro: string };

export async function enfileirar(sb: Supa, n: NovoEnvio): Promise<ResultadoFila> {
  const linha = {
    tipo: n.tipo, origem: n.origem, idioma: n.idioma, para: n.para.trim().toLowerCase(), nome: n.nome ?? null,
    conteudo: n.conteudo, assunto: n.conteudo.assunto, status: "na_fila", chave: n.chave ?? null,
    criado_por: n.criadoPor ?? null, reenvio_de: n.reenvioDe ?? null,
    motivo: n.motivo.slice(0, 300), referencia: n.referencia ?? null, confirmou_spam: !!n.confirmouSpam,
  };
  const { data, error } = await sb.from("email_envios").insert(linha).select("id").single();
  if (error?.code === "23505") {
    const { data: ja } = n.chave ? await sb.from("email_envios").select("id").eq("chave", n.chave).maybeSingle() : { data: null };
    return { ok: false, repetido: true, id: ja?.id ?? null };
  }
  if (error || !data) return { ok: false, repetido: false, erro: error?.code ?? "erro" };
  const id = Number(data.id);
  await registrarEvento(sb, id, "criado", {
    origem: n.origem, tipo: n.tipo, idioma: n.idioma, motivo: linha.motivo, referencia: linha.referencia,
    por: n.criadoPor ?? null, reenvio_de: n.reenvioDe ?? null, ...(n.confirmouSpam ? { confirmou_spam: true } : {}),
  });
  return { ok: true, id };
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
export function montarDaLinha(l: Pick<LinhaEnvio, "idioma" | "para" | "nome" | "conteudo" | "origem">, cfg: Pick<ConfigEmail, "appUrl" | "whatsapp" | "responderPara">) {
  const idioma: IdiomaEmail = ehIdioma(l.idioma) ? l.idioma : "pt-BR";
  // Tudo que não é automático (venda ou aviso de exclusão) é envio manual: rodapé "atendimento, não propaganda".
  const manual = !!l.origem && l.origem !== "venda" && l.origem !== "automatico";
  return montarEmail(l.conteudo, idioma, { nome: l.nome, email: l.para, link: cfg.appUrl, whatsapp: cfg.whatsapp, suporteEmail: cfg.responderPara, manual });
}

export interface ResumoFila { enviados: number; falhas: number; adiados: number; cancelados: number; ids: number[] }

type Fetch = typeof fetch;

/**
 * Manda o que está pronto na fila (ou só os ids pedidos). Respeita a cota do plano gratuito: sem cota,
 * o item volta para a fila e espera o dia (UTC) ou o mês seguinte. Nunca lança.
 */
export async function processarFila(sb: Supa, cfg: ConfigEmail, opts: { ids?: number[]; limite?: number; f?: Fetch; agora?: Date } = {}): Promise<ResumoFila> {
  const resumo: ResumoFila = { enviados: 0, falhas: 0, adiados: 0, cancelados: 0, ids: [] };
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
      await registrarEvento(sb, l.id, "adiado", { motivo: mesEsgotado ? "limite_mensal" : "limite_diario", proxima_tentativa: proxima });
      resumo.adiados++;
      continue;
    }

    // Aviso de exclusão: só sai se a pessoa continua sem renovar (quem renovou sai da fila na hora).
    if (ehModeloAviso(l.tipo) && !(await avisoAindaVale(sb, l.para, agora, l.criado_em))) {
      await cancelarEnvio(sb, l.id, "renovou_ou_saiu");
      resumo.cancelados++;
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
        // Prova: exatamente o que saiu, de quem e para onde as respostas vão.
        remetente: cfg.de, responder_para: cfg.responderPara, assunto_enviado: pronto.assunto, html_enviado: pronto.html, texto_enviado: pronto.texto,
      }).eq("id", l.id);
      await registrarEvento(sb, l.id, "aceito", { resend_id: r.id, tentativa: l.tentativas }, { ocorreuEm: agoraIso });
      if (cota) { cota.dia++; cota.mes++; }
      resumo.enviados++;
      continue;
    }
    // Cota recusada pelo próprio Resend não conta como tentativa (só espera o dia/mês virar).
    const tentarDeNovo = r.temporario && (!!r.limite || l.tentativas < MAX_TENTATIVAS);
    const proxima = r.limite === "dia" ? iniciosUtc(agora).amanha
      : r.limite === "mes" ? new Date(Date.UTC(agora.getUTCFullYear(), agora.getUTCMonth() + 1, 1)).toISOString()
      : new Date(Date.now() + esperaTentativa(l.tentativas)).toISOString();
    await sb.from("email_envios").update({
      status: tentarDeNovo ? "na_fila" : "falhou", erro: r.erro, proxima_tentativa: proxima, atualizado_em: agoraIso,
      ...(r.limite ? { tentativas: Math.max(0, l.tentativas - 1) } : {}),
    }).eq("id", l.id);
    await registrarEvento(sb, l.id, "falha_envio", { erro: r.erro, http: r.status, tentativa: l.tentativas, nova_tentativa: tentarDeNovo ? proxima : null }, { ocorreuEm: agoraIso });
    if (r.limite && cota) { if (r.limite === "dia") cota.dia = cota.limiteDia; else cota.mes = cota.limiteMes; }
    console.warn(`[email] envio ${l.id}: ${r.erro} (HTTP ${r.status})${tentarDeNovo ? " — fica na fila" : ""}`);
    if (tentarDeNovo) resumo.adiados++; else resumo.falhas++;
  }
  return resumo;
}

/**
 * O aviso de exclusão ainda faz sentido? Só se a limpeza e os avisos continuam ligados, a pessoa ainda tem
 * cadastro, o acesso continua vencido e o aviso não ficou velho na fila (mais de 3 dias: o texto "em 15 dias"
 * já estaria errado; o próximo aviso cobre).
 */
export async function avisoAindaVale(sb: Supa, email: string, agora: Date = new Date(), criadoEm?: string | null): Promise<boolean> {
  if (criadoEm && agora.getTime() - Date.parse(criadoEm) > 3 * 86_400_000) return false;
  const { data: cfg } = await sb.from("limpeza_config").select("apagar_ligado, avisos_ligados").eq("id", 1).maybeSingle();
  if (!cfg?.apagar_ligado || !cfg?.avisos_ligados) return false;
  const { data, error } = await sb.from("approved_emails").select("expires_at").eq("email", email.trim().toLowerCase()).maybeSingle();
  if (error || !data?.expires_at) return false;
  const fim = Date.parse(data.expires_at);
  return Number.isFinite(fim) && fim < agora.getTime();
}

export async function cancelarEnvio(sb: Supa, id: number, motivo: string): Promise<void> {
  const agora = new Date().toISOString();
  await sb.from("email_envios").update({ status: "cancelado", erro: motivo, atualizado_em: agora }).eq("id", id);
  await registrarEvento(sb, id, "cancelado", { motivo }, { ocorreuEm: agora });
}

/** Renovou/comprou: tira da fila os avisos de exclusão que ainda não saíram. Nunca lança. Devolve quantos. */
export async function cancelarAvisosPendentes(sb: Supa, email: string): Promise<number> {
  try {
    const { data } = await sb.from("email_envios").select("id")
      .eq("para", email.trim().toLowerCase()).in("tipo", ["aviso_exclusao_15", "aviso_exclusao_7", "aviso_exclusao_1"]).eq("status", "na_fila");
    for (const l of (data ?? []) as { id: number }[]) await cancelarEnvio(sb, l.id, "renovou");
    return data?.length ?? 0;
  } catch {
    return 0;
  }
}

/** Conteúdo para o tipo pedido: modelo (editado ou padrão) ou mensagem livre. */
export async function conteudoPara(sb: Supa, tipo: Modelo, idioma: IdiomaEmail, livre?: { assunto: string; texto: string; comBotao?: boolean }): Promise<TextoModelo> {
  if (tipo === "livre") return conteudoLivre(livre?.assunto ?? "", livre?.texto ?? "", !!livre?.comBotao, idioma);
  return conteudoDoModelo(sb, tipo, idioma);
}
