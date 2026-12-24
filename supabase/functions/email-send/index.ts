import { createClient, type SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";
import { ehIdioma, ehModeloAuto, IDIOMAS_EMAIL, MODELOS, MODELOS_VENDA, padrao, validarModelo, AUTOMATICO_PADRAO, type ConteudoEnvio, type IdiomaEmail, type Modelo } from "../_shared/email/modelos.ts";
import { extrasDoCliente, mandarAvisosExclusao } from "../_shared/email/avisos.ts";
import { conteudoDoModelo, conteudoPara, enfileirar, lerConfig, lerCota, montarDaLinha, processarFila, registrarEvento, situacaoDoEndereco, type LinhaEnvio } from "../_shared/email/fila.ts";
import { MOTIVOS_MANUAIS, motivoManual } from "../_shared/email/motivos.ts";
import { consultarResend } from "../_shared/email/resend.ts";
import { AINDA_MUDA, avancar, emailValido, statusDoEvento } from "../_shared/email/status.ts";

// Aba "E-mail" do Admin do FC (23/12/2026, Noé). Caixa SÓ DE ENVIO pelo Resend (decisão do dono, 23/12):
// remetente noreply@ferramentadocristao.com, respostas vão para o Gmail do FC (reply-to).
// Ações (POST JSON { acao, creds?, ... }), todas só para admin:
//   status     {}                                   chave configurada? cota do dia/mês, fila, automáticos
//   historico  { busca?, tipo?, antes? }            últimos envios (50 por página)
//   atualizar  {}                                   consulta no Resend o status dos envios recentes
//   ver        { id }                               HTML do e-mail (o exato que saiu, se já saiu; senão a prévia)
//   detalhe    { id }                               registro de prova: motivo, remetente, linha do tempo de eventos
//   enviar     { para, tipo, idioma, nome?, assunto?, texto?, comBotao?, motivo, obs?, chave, confirmarSpam? }
//   reenviar   { id, obs?, chave, confirmarSpam? }   manda de novo (modelo de venda sai com o texto atual)
//   Endereço que marcou um e-mail nosso como spam: envio manual só com confirmarSpam=true (409 marcado_spam).
//   processar  {}                                   tenta agora o que está na fila
//   (agendador, com x-email-cron) processar · avisos_exclusao (avisos 15/7/1 dia antes da exclusão, 24/12/2026)
//   modelos    {}                                   modelos (editados ou padrão) + automáticos
//   salvar_modelo { modelo, idioma, assunto, titulo, texto, botao } · restaurar_modelo { modelo, idioma }
//   automatico { modelo, ativo }
//   cliente    { email }                            situação do acesso (para quem escreve saber com quem fala)
// Secrets: RESEND_API_KEY (obrigatório para enviar). Opcionais: EMAIL_FROM, EMAIL_REPLY_TO, EMAIL_APP_URL,
// EMAIL_WHATSAPP, RESEND_WEBHOOK_SECRET (só para saber se o webhook de status está ligado).

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const CAMPOS = "id, criado_em, tipo, origem, idioma, para, nome, assunto, status, erro, tentativas, enviado_em, evento_em, criado_por, reenvio_de, resend_id, motivo";

type Creds = { _admin_email?: unknown; _admin_password?: unknown };

async function emailDoAdmin(req: Request, sb: SupabaseClient, creds: Creds | undefined): Promise<string | null> {
  const auth = req.headers.get("Authorization") ?? "";
  const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
  if (auth.startsWith("Bearer ") && anon) {
    const doUsuario = createClient(SUPABASE_URL, anon, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
    const { data } = await doUsuario.rpc("session_admin_email");
    if (typeof data === "string" && data) return data;
  }
  const email = typeof creds?._admin_email === "string" ? creds._admin_email.trim().toLowerCase() : "";
  const senha = typeof creds?._admin_password === "string" ? creds._admin_password : "";
  if (email && senha) {
    const { data } = await sb.rpc("verify_admin", { _email: email, _password: senha });
    if (data === true) return email;
  }
  return null;
}

function iguais(a: string, b: string): boolean {
  let d = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

const chaveValida = (v: unknown) => (typeof v === "string" && /^[A-Za-z0-9-]{8,64}$/.test(v) ? v : null);
const semTabela = (code?: string) => code === "42P01" || code === "PGRST205";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, error: "metodo" }, 405);

  // deno-lint-ignore no-explicit-any
  let body: any = null;
  try { body = await req.json(); } catch { return json({ ok: false, error: "json_invalido" }, 400); }
  const sb = createClient(SUPABASE_URL, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "", { auth: { persistSession: false } });
  const cfg = lerConfig((k) => Deno.env.get(k));

  try {
    // Agendador (pg_cron, a cada minuto): só pode "processar" a fila, com o segredo EMAIL_CRON_SECRET.
    const segredoCron = Deno.env.get("EMAIL_CRON_SECRET") ?? "";
    const cron = req.headers.get("x-email-cron") ?? "";
    const doAgendador = segredoCron.length >= 24 && cron.length === segredoCron.length && iguais(cron, segredoCron);
    // Avisos antes da exclusão (24/12/2026): uma vez por dia, pelo agendador fc-limpeza-diaria (só com
    // limpeza_config.avisos_ligados; a lista vem vazia se estiver desligado).
    if (body?.acao === "avisos_exclusao" && doAgendador) {
      const r = await mandarAvisosExclusao(sb, cfg);
      console.log(`[email-send] avisos de exclusão: ${r.pendentes} pendente(s), ${r.enfileirados} novo(s), ${r.enviados} enviado(s), ${r.repetidos} já avisado(s), ${r.erros} erro(s)`);
      return json({ ok: true, ...r });
    }
    if (body?.acao === "processar" && doAgendador) {
      const r = await processarFila(sb, cfg, { limite: 20 });
      if (r.ids.length) console.log(`[email-send] agendador: ${r.enviados} enviado(s), ${r.adiados} adiado(s), ${r.falhas} falha(s)`);
      return json({ ok: true, ...r });
    }

    const admin = await emailDoAdmin(req, sb, body?.creds);
    if (!admin) return json({ ok: false, error: "nao_autorizado" }, 401);

    if (body.acao === "status") {
      const fila = await sb.from("email_envios").select("id", { count: "exact", head: true }).in("status", ["na_fila", "enviando"]);
      if (semTabela(fila.error?.code)) return json({ ok: false, error: "sem_tabela", configurado: !!cfg.apiKey }, 503);
      const [cota, falhas, auto] = await Promise.all([
        lerCota(sb),
        sb.from("email_envios").select("id", { count: "exact", head: true }).eq("status", "falhou").gte("criado_em", new Date(Date.now() - 7 * 86_400_000).toISOString()),
        sb.from("email_automaticos").select("modelo, ativo"),
      ]);
      const automaticos = { ...AUTOMATICO_PADRAO };
      for (const a of auto.data ?? []) if (ehModeloAuto(a.modelo)) automaticos[a.modelo] = !!a.ativo;
      // Limpeza de quem não renovou (24/12/2026): só mostra se está ligada (a tabela vem do SQL novo).
      const { data: lc } = await sb.from("limpeza_config").select("apagar_ligado, avisos_ligados, dias").eq("id", 1).maybeSingle();
      const limpeza = lc ? { apagar: !!lc.apagar_ligado, avisos: !!lc.avisos_ligados, dias: Number(lc.dias) || 30 } : null;
      return json({
        limpeza,
        ok: true, configurado: !!cfg.apiKey, webhook: !!Deno.env.get("RESEND_WEBHOOK_SECRET"),
        remetente: cfg.de, responderPara: cfg.responderPara, appUrl: cfg.appUrl,
        cota, fila: fila.count ?? 0, falhas7d: falhas.count ?? 0, automaticos,
      });
    }

    if (body.acao === "historico") {
      let q = sb.from("email_envios").select(CAMPOS).order("id", { ascending: false }).limit(50);
      const busca = typeof body.busca === "string" ? body.busca.trim().toLowerCase().replace(/[%,()]/g, "") : "";
      if (busca) q = q.ilike("para", `%${busca}%`);
      if (body.tipo === "venda") q = q.eq("origem", "venda");
      else if (body.tipo === "manual") q = q.neq("origem", "venda");
      else if (body.tipo === "problema") q = q.in("status", ["na_fila", "falhou", "devolvido", "spam"]);
      const antes = Number(body.antes);
      if (Number.isSafeInteger(antes) && antes > 0) q = q.lt("id", antes);
      const { data, error } = await q;
      if (semTabela(error?.code)) return json({ ok: false, error: "sem_tabela" }, 503);
      if (error) throw new Error(`historico_${error.code ?? "erro"}`);
      return json({ ok: true, envios: (data ?? []).map(({ resend_id, ...r }) => ({ ...r, noResend: !!resend_id })) });
    }

    if (body.acao === "atualizar") {
      if (!cfg.apiKey) return json({ ok: true, atualizados: 0 });
      // Até 10 envios dos últimos 7 dias que ainda podem mudar, um por vez (o Resend aceita 10 pedidos/s).
      const { data } = await sb.from("email_envios").select("id, status, resend_id").in("status", AINDA_MUDA)
        .not("resend_id", "is", null).gte("enviado_em", new Date(Date.now() - 7 * 86_400_000).toISOString())
        .order("id", { ascending: false }).limit(10);
      let atualizados = 0;
      for (const l of data ?? []) {
        const novo = statusDoEvento(await consultarResend(cfg.apiKey, l.resend_id));
        if (!novo) continue;
        const final = avancar(l.status, novo);
        if (final === l.status) continue;
        const agora = new Date().toISOString();
        // Só grava se ninguém (o webhook) mudou o status no meio: nunca regride.
        const { data: mudou } = await sb.from("email_envios").update({ evento_em: agora, status: final, atualizado_em: agora })
          .eq("id", l.id).eq("status", l.status).select("id");
        if (mudou?.length) {
          atualizados++;
          // Sem o webhook, a consulta também deixa registro (a hora é a da consulta, não a do fato).
          await registrarEvento(sb, l.id, `consulta_${final}`, { status_resend: novo }, { origem: "consulta" });
        }
        await new Promise((r) => setTimeout(r, 150));
      }
      return json({ ok: true, atualizados });
    }

    if (body.acao === "ver") {
      const id = Number(body.id);
      const { data, error } = await sb.from("email_envios").select("id, idioma, para, nome, conteudo, origem, assunto_enviado, html_enviado").eq("id", id).maybeSingle();
      if (error || !data) return json({ ok: false, error: "nao_encontrado" }, 404);
      if (data.html_enviado) return json({ ok: true, assunto: data.assunto_enviado ?? "", html: data.html_enviado, exato: true });
      const pronto = montarDaLinha(data as Pick<LinhaEnvio, "idioma" | "para" | "nome" | "conteudo" | "origem">, cfg);
      return json({ ok: true, assunto: pronto.assunto, html: pronto.html, exato: false });
    }

    if (body.acao === "detalhe") {
      const id = Number(body.id);
      const { data, error } = await sb.from("email_envios")
        .select(`${CAMPOS}, referencia, remetente, responder_para, assunto_enviado, confirmou_spam, atualizado_em`).eq("id", id).maybeSingle();
      if (error || !data) return json({ ok: false, error: "nao_encontrado" }, 404);
      const { data: eventos } = await sb.from("email_eventos").select("id, tipo, ocorreu_em, registrado_em, origem, detalhe")
        .eq("envio_id", id).order("ocorreu_em", { ascending: true }).order("id", { ascending: true }).limit(200);
      const { resend_id, ...envio } = data;
      return json({ ok: true, envio: { ...envio, resendId: resend_id }, eventos: eventos ?? [], endereco: await situacaoDoEndereco(sb, data.para) });
    }

    if (body.acao === "processar") {
      const r = await processarFila(sb, cfg, { limite: 20 });
      return json({ ok: true, ...r, configurado: !!cfg.apiKey });
    }

    if (body.acao === "enviar" || body.acao === "reenviar") {
      if (!cfg.apiKey) return json({ ok: false, error: "sem_chave" }, 503);
      const cota = await lerCota(sb);
      if (cota.mes >= cota.limiteMes) return json({ ok: false, error: "limite_mensal", cota }, 429);
      if (cota.dia >= cota.limiteDia) return json({ ok: false, error: "limite_diario", cota }, 429);
      const chave = chaveValida(body.chave);
      if (!chave) return json({ ok: false, error: "chave_invalida" }, 400);

      let novo: Parameters<typeof enfileirar>[1];
      if (body.acao === "enviar") {
        const para = String(body.para ?? "").trim().toLowerCase();
        if (!emailValido(para)) return json({ ok: false, error: "email_invalido" }, 400);
        const tipo: Modelo = body.tipo === "livre" || ehModeloAuto(body.tipo) ? body.tipo : "livre";
        const idioma: IdiomaEmail = ehIdioma(body.idioma) ? body.idioma : "pt-BR";
        let conteudo: ConteudoEnvio = await conteudoPara(sb, tipo, idioma, { assunto: String(body.assunto ?? ""), texto: String(body.texto ?? ""), comBotao: !!body.comBotao });
        const v = validarModelo(conteudo);
        if (!v.ok) return json({ ok: false, error: v.erro }, 400);
        // Modelo com dados da assinatura (validade, link do plano): completa com o cadastro da pessoa.
        conteudo = tipo === "livre" ? v.modelo : { ...v.modelo, ...(await extrasDoCliente(sb, para, tipo, idioma, 30, cfg.whatsapp)) };
        const nome = typeof body.nome === "string" ? body.nome.trim().slice(0, 80) || null : null;
        const motivo = motivoManual(body.motivo, body.obs, admin);
        if (!motivo) return json({ ok: false, error: "sem_motivo" }, 400);
        novo = { tipo, origem: "admin", idioma, para, nome, conteudo, chave: `admin:${chave}`, criadoPor: admin, motivo };
      } else {
        const id = Number(body.id);
        const { data: orig, error } = await sb.from("email_envios").select("id, tipo, idioma, para, nome, conteudo, motivo, referencia").eq("id", id).maybeSingle();
        if (error || !orig) return json({ ok: false, error: "nao_encontrado" }, 404);
        const idioma: IdiomaEmail = ehIdioma(orig.idioma) ? orig.idioma : "pt-BR";
        // E-mail de modelo (ex.: acesso de uma venda) sai com o texto atual do modelo; mensagem livre, igual.
        // Link do plano e dados (validade, valor pago) do envio original continuam valendo no reenvio.
        const o = (orig.conteudo ?? {}) as ConteudoEnvio;
        const conteudo: ConteudoEnvio = ehModeloAuto(orig.tipo)
          ? { ...(await conteudoDoModelo(sb, orig.tipo, idioma)), ...(o.link ? { link: o.link } : {}), ...(o.dados ? { dados: o.dados } : {}), ...(o.resumo ? { resumo: o.resumo } : {}) }
          : o;
        const obs = typeof body.obs === "string" ? body.obs.replace(/\s+/g, " ").trim().slice(0, 200) : "";
        novo = {
          tipo: orig.tipo, origem: "reenvio", idioma, para: orig.para, nome: orig.nome, conteudo, chave: `reenvio:${chave}`, criadoPor: admin, reenvioDe: orig.id,
          referencia: orig.referencia ?? null,
          motivo: `Reenvio do envio nº ${orig.id} por ${admin}${obs ? ` (${obs})` : ""}. Original: ${orig.motivo ?? "—"}`,
        };
      }

      // Quem marcou um e-mail nosso como spam só recebe envio manual com confirmação explícita.
      const endereco = await situacaoDoEndereco(sb, novo.para);
      if (endereco.spam && body.confirmarSpam !== true) return json({ ok: false, error: "marcado_spam", spamEm: endereco.spamEm }, 409);
      if (endereco.spam) novo.confirmouSpam = true;

      const fila = await enfileirar(sb, novo);
      if (!fila.ok && fila.repetido) return json({ ok: false, error: "envio_repetido", id: fila.id }, 409);
      if (!fila.ok) return json({ ok: false, error: semTabela(fila.erro) ? "sem_tabela" : "erro_fila" }, 500);
      const r = await processarFila(sb, cfg, { ids: [fila.id], limite: 1 });
      const { data: linha } = await sb.from("email_envios").select("status, erro").eq("id", fila.id).maybeSingle();
      console.log(`[email-send] ${body.acao} ${fila.id} por admin: ${linha?.status ?? "?"}${linha?.erro ? ` (${linha.erro})` : ""}`);
      return json({ ok: r.enviados > 0, id: fila.id, status: linha?.status ?? "na_fila", error: r.enviados > 0 ? undefined : (linha?.erro ?? "na_fila") });
    }

    if (body.acao === "modelos") {
      const [{ data: editados }, { data: auto }] = await Promise.all([
        sb.from("email_modelos").select("modelo, idioma, assunto, titulo, texto, botao, atualizado_em, atualizado_por"),
        sb.from("email_automaticos").select("modelo, ativo"),
      ]);
      const lista = MODELOS.flatMap((m) => IDIOMAS_EMAIL.map((l) => {
        const e = (editados ?? []).find((x: { modelo: string; idioma: string }) => x.modelo === m && x.idioma === l);
        return e
          ? { modelo: m, idioma: l, assunto: e.assunto, titulo: e.titulo, texto: e.texto, botao: e.botao, editado: true, atualizado_em: e.atualizado_em }
          : { modelo: m, idioma: l, ...padrao(m, l), editado: false, atualizado_em: null };
      }));
      const automaticos = { ...AUTOMATICO_PADRAO };
      for (const a of auto ?? []) if (ehModeloAuto(a.modelo)) automaticos[a.modelo] = !!a.ativo;
      return json({ ok: true, modelos: lista, automaticos, motivos: MOTIVOS_MANUAIS });
    }

    if (body.acao === "salvar_modelo" || body.acao === "restaurar_modelo") {
      if (!ehModeloAuto(body.modelo) || !ehIdioma(body.idioma)) return json({ ok: false, error: "modelo_invalido" }, 400);
      if (body.acao === "restaurar_modelo") {
        const { error } = await sb.from("email_modelos").delete().eq("modelo", body.modelo).eq("idioma", body.idioma);
        if (error) return json({ ok: false, error: semTabela(error.code) ? "sem_tabela" : "erro" }, 500);
        return json({ ok: true, ...padrao(body.modelo, body.idioma) });
      }
      const v = validarModelo(body);
      if (!v.ok) return json({ ok: false, error: v.erro }, 400);
      const { error } = await sb.from("email_modelos").upsert(
        { modelo: body.modelo, idioma: body.idioma, ...v.modelo, atualizado_em: new Date().toISOString(), atualizado_por: admin },
        { onConflict: "modelo,idioma" },
      );
      if (error) return json({ ok: false, error: semTabela(error.code) ? "sem_tabela" : "erro" }, 500);
      return json({ ok: true });
    }

    if (body.acao === "automatico") {
      // Avisos de exclusão não têm liga/desliga aqui: obedecem a limpeza_config.avisos_ligados.
      if (!(MODELOS_VENDA as readonly string[]).includes(body.modelo) || typeof body.ativo !== "boolean") return json({ ok: false, error: "modelo_invalido" }, 400);
      const { error } = await sb.from("email_automaticos").upsert({ modelo: body.modelo, ativo: body.ativo, atualizado_em: new Date().toISOString() }, { onConflict: "modelo" });
      if (error) return json({ ok: false, error: semTabela(error.code) ? "sem_tabela" : "erro" }, 500);
      return json({ ok: true });
    }

    if (body.acao === "cliente") {
      const email = String(body.email ?? "").trim().toLowerCase();
      if (!emailValido(email)) return json({ ok: true, encontrado: false });
      const [{ data }, endereco] = await Promise.all([
        sb.from("approved_emails").select("plan, expires_at, bloqueado").eq("email", email).maybeSingle(),
        situacaoDoEndereco(sb, email),
      ]);
      return json({ ok: true, encontrado: !!data, plano: data?.plan ?? null, validade: data?.expires_at ?? null, bloqueado: !!data?.bloqueado, ...endereco });
    }

    return json({ ok: false, error: "acao_desconhecida" }, 400);
  } catch (e) {
    console.error("[email-send] erro:", (e as Error).message);
    return json({ ok: false, error: "erro_interno" }, 500);
  }
});
