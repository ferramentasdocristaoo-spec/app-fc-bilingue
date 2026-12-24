import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { toast } from "sonner";
import { AlertTriangle, Check, CheckCheck, Clock, Eye, Loader2, Mail, PenLine, RefreshCw, RotateCcw, Search, Send, ShieldAlert, FileText } from "lucide-react";
import { Esqueleto, Kpi, Vazio, fmt, quando } from "./admin-ui";
import { ERRO_ENVIO, nomeEvento, ORIGEM_ROTULO, tiqueDoStatus } from "./email-status";
import {
  IDIOMAS_EMAIL, LIMITES_MODELO, MODELOS, MODELOS_VENDA, montarEmail, NOME_IDIOMA_EMAIL, NOME_MODELO, QUANDO_MODELO, conteudoLivre, padrao,
  type ConteudoEnvio, type IdiomaEmail, type Modelo, type ModeloAuto, type TextoModelo,
} from "../../../supabase/functions/_shared/email/modelos";
import { exemploDados } from "./email-exemplo";
import { COTA, nivelCota } from "../../../supabase/functions/_shared/email/status";
import { MOTIVOS_MANUAIS } from "../../../supabase/functions/_shared/email/motivos";
import "./EmailSection.css";

/* Aba "E-mail" do Admin (23/12/2026, Noé). Caixa SÓ DE ENVIO pelo Resend (decisão do dono): remetente
   noreply@ferramentadocristao.com, respostas vão para o Gmail do FC. Histórico com tiques no estilo
   WhatsApp, registro de prova de cada e-mail (motivo, conteúdo exato e linha do tempo com data/hora),
   Reenviar, Escrever (só atendimento, com motivo obrigatório) e modelos da entrega da venda.
   Quem envia é a função email-send. */

interface Props {
  creds: { _admin_email: string; _admin_password: string };
  onUnauthorized: () => void;
}

type Envio = {
  id: number; criado_em: string; tipo: Modelo; origem: string; idioma: string; para: string; nome: string | null; assunto: string;
  status: string; erro: string | null; tentativas: number; enviado_em: string | null; evento_em: string | null;
  criado_por: string | null; reenvio_de: number | null; noResend: boolean; motivo: string | null;
};
type Status = {
  configurado: boolean; webhook: boolean; remetente: string; responderPara: string; appUrl: string;
  cota: { dia: number; mes: number; limiteDia: number; limiteMes: number }; fila: number; falhas7d: number;
  automaticos: Record<ModeloAuto, boolean>;
  limpeza?: { apagar: boolean; avisos: boolean; dias: number } | null;
};
type Evento = { id: number; tipo: string; ocorreu_em: string; registrado_em: string; origem: string; detalhe: Record<string, unknown> | null };
type Endereco = { spam: boolean; spamEm: string | null; devolvido: boolean; devolvidoEm: string | null };
type Detalhe = {
  envio: Envio & { referencia: string | null; remetente: string | null; responder_para: string | null; assunto_enviado: string | null; confirmou_spam: boolean };
  eventos: Evento[]; endereco: Endereco;
};
type ModeloLinha = TextoModelo & { modelo: ModeloAuto; idioma: IdiomaEmail; editado: boolean; atualizado_em: string | null };
type Cliente = { encontrado: boolean; plano: string | null; validade: string | null; bloqueado: boolean } & Endereco;

const ERROS: Record<string, string> = {
  nao_autorizado: "Sessão de admin expirada. Entre de novo.",
  sem_tabela: "Falta rodar o SQL do e-mail (20261223010000_email_resend.sql) no Supabase.",
  sem_chave: "Falta a chave do Resend (secret RESEND_API_KEY na função email-send).",
  limite_diario: "Chegou ao limite de 100 e-mails de hoje no Resend. Amanhã libera de novo.",
  limite_mensal: "Chegou ao limite de 3.000 e-mails do mês no Resend.",
  email_invalido: "Confira o e-mail do cliente.",
  envio_repetido: "Este envio já foi feito.",
  sem_motivo: "Escolha o motivo do envio (em \"Outro\", descreva).",
  marcado_spam: "Esta pessoa marcou um e-mail nosso como spam.",
  assunto_vazio: "Escreva o assunto.", texto_vazio: "Escreva a mensagem.",
  assunto_longo: "Assunto longo demais.", texto_longo: "Mensagem longa demais.", titulo_longo: "Título longo demais.", botao_longo: "Texto do botão longo demais.",
  nao_encontrado: "Envio não encontrado.",
  funcao_indisponivel: "A função email-send ainda não está publicada no Supabase.",
};
const msgErro = (e: string) => ERROS[e] ?? ERRO_ENVIO[e] ?? "Não deu certo. Tente de novo.";

type Resposta<T> = { ok: boolean; data: T | null; erro: string; extra: Record<string, unknown> | null };

async function chamar<T>(corpo: Record<string, unknown>): Promise<Resposta<T>> {
  const { data, error } = await supabase.functions.invoke("email-send", { body: corpo });
  if (!error) return data?.ok ? { ok: true, data: data as T, erro: "", extra: null } : { ok: false, data: null, erro: String(data?.error ?? "erro"), extra: data ?? null };
  const resp = (error as { context?: Response }).context;
  if (resp && typeof resp.json === "function") {
    const j = (await resp.clone().json().catch(() => null)) as Record<string, unknown> | null;
    if (j?.error) return { ok: false, data: null, erro: String(j.error), extra: j };
    return { ok: false, data: null, erro: resp.status === 404 ? "funcao_indisponivel" : "erro", extra: null };
  }
  return { ok: false, data: null, erro: "funcao_indisponivel", extra: null };
}

const dataHoraCompleta = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—";
const novaChave = () => crypto.randomUUID();

/** Tiques no estilo WhatsApp. */
export const Tiques = ({ status }: { status: string }) => {
  const t = tiqueDoStatus(status);
  if (t.tipo === "fila") return <span className="adm-tick adm-tick-fila" title={t.rotulo}><Clock aria-hidden="true" /><span>{t.rotulo}</span></span>;
  if (t.tipo === "alerta") return <span className={`adm-tick ${t.grave ? "adm-tick-spam" : "adm-tick-bad"}`} title={t.rotulo}>{t.grave ? <ShieldAlert aria-hidden="true" /> : <AlertTriangle aria-hidden="true" />}<span>{t.rotulo}</span></span>;
  const Icone = t.n === 2 ? CheckCheck : Check;
  return <span className={`adm-tick${t.azul ? " adm-tick-azul" : ""}`} title={t.rotulo}><Icone aria-hidden="true" /><span>{t.rotulo}</span></span>;
};

const Previa = ({ html, titulo }: { html: string; titulo: string }) => (
  <iframe className="adm-mail-frame" title={titulo} sandbox="" srcDoc={html} />
);

const CotaBarra = ({ usados, limite, rotulo }: { usados: number; limite: number; rotulo: string }) => {
  const nivel = nivelCota(usados, limite);
  const pct = Math.min(100, Math.round((usados / Math.max(1, limite)) * 100));
  return (
    <Kpi label={rotulo} value={<>{fmt(usados)} <small className="adm-mail-de">de {fmt(limite)}</small></>}
      hint={nivel === "esgotado" ? "Limite atingido: novos e-mails esperam na fila." : nivel === "perto" ? "Perto do limite do Resend." : `Restam ${fmt(limite - usados)}.`}>
      <span className="adm-bar" style={{ marginTop: 10 }} aria-hidden="true"><span className={`adm-bar-fill adm-bar-${nivel}`} style={{ width: `${pct}%` }} /></span>
    </Kpi>
  );
};

type Aba = "enviados" | "escrever" | "modelos";

const EmailSection = ({ creds, onUnauthorized }: Props) => {
  const credsRef = useRef(creds);
  credsRef.current = creds;
  const base = useCallback((acao: string, extra: Record<string, unknown> = {}) => ({ acao, creds: credsRef.current, ...extra }), []);
  const tratarErro = useCallback((erro: string) => {
    if (erro === "nao_autorizado") { toast.error(ERROS.nao_autorizado); onUnauthorized(); return; }
    toast.error(msgErro(erro));
  }, [onUnauthorized]);

  const [aba, setAba] = useState<Aba>("enviados");
  const [status, setStatus] = useState<Status | null>(null);
  const [statusErro, setStatusErro] = useState<string | null>(null);
  const [envios, setEnvios] = useState<Envio[] | null>(null);
  const [filtro, setFiltro] = useState<"todos" | "venda" | "manual" | "problema">("todos");
  const [busca, setBusca] = useState("");
  const [buscaAplicada, setBuscaAplicada] = useState("");
  const [atualizando, setAtualizando] = useState(false);

  const carregar = useCallback(async () => {
    const [s, h] = await Promise.all([
      chamar<Status>(base("status")),
      chamar<{ envios: Envio[] }>(base("historico", { tipo: filtro === "todos" ? undefined : filtro, busca: buscaAplicada || undefined })),
    ]);
    if (s.ok) { setStatus(s.data); setStatusErro(null); } else { setStatus(null); setStatusErro(s.erro); if (s.erro === "nao_autorizado") onUnauthorized(); }
    setEnvios(h.ok ? h.data!.envios : []);
  }, [base, filtro, buscaAplicada, onUnauthorized]);

  useEffect(() => { void carregar(); }, [carregar]);

  const atualizarStatus = async () => {
    setAtualizando(true);
    const r = await chamar<{ atualizados: number }>(base("atualizar"));
    setAtualizando(false);
    if (!r.ok) { tratarErro(r.erro); return; }
    toast.success(r.data!.atualizados ? `${r.data!.atualizados} status atualizado(s).` : "Nada mudou desde a última olhada.");
    void carregar();
  };

  // ---------- Detalhe (registro de prova) ----------
  const [detalheId, setDetalheId] = useState<number | null>(null);
  const [detalhe, setDetalhe] = useState<Detalhe | null>(null);
  const [htmlDetalhe, setHtmlDetalhe] = useState<{ html: string; exato: boolean } | null>(null);
  const abrirDetalhe = async (id: number) => {
    setDetalheId(id); setDetalhe(null); setHtmlDetalhe(null);
    const [d, v] = await Promise.all([chamar<Detalhe>(base("detalhe", { id })), chamar<{ html: string; exato: boolean }>(base("ver", { id }))]);
    if (!d.ok) { tratarErro(d.erro); setDetalheId(null); return; }
    setDetalhe(d.data);
    if (v.ok) setHtmlDetalhe(v.data);
  };

  // ---------- Reenviar ----------
  const [reenviar, setReenviar] = useState<Envio | null>(null);
  const [reenvioObs, setReenvioObs] = useState("");
  const [reenviando, setReenviando] = useState(false);
  const [spamConfirma, setSpamConfirma] = useState<{ acao: "reenviar" | "enviar"; spamEm: string | null } | null>(null);
  const [spamCiente, setSpamCiente] = useState(false);
  const chaveReenvio = useRef(novaChave());

  const fazerReenvio = async (confirmarSpam = false) => {
    if (!reenviar) return;
    setReenviando(true);
    const r = await chamar<{ id: number; status: string }>(base("reenviar", { id: reenviar.id, obs: reenvioObs, chave: chaveReenvio.current, confirmarSpam }));
    setReenviando(false);
    if (!r.ok && r.erro === "marcado_spam") { setSpamCiente(false); setSpamConfirma({ acao: "reenviar", spamEm: String(r.extra?.spamEm ?? "") || null }); return; }
    chaveReenvio.current = novaChave();
    setSpamConfirma(null);
    if (!r.ok && !r.extra?.id) { tratarErro(r.erro); return; }
    if (r.ok) toast.success("Reenviado."); else toast.warning(`Ficou na fila: ${msgErro(r.erro)}`);
    setReenviar(null); setReenvioObs("");
    void carregar();
  };

  // ---------- Escrever ----------
  const [para, setPara] = useState("");
  const [nome, setNome] = useState("");
  const [idioma, setIdioma] = useState<IdiomaEmail>("pt-BR");
  const [tipo, setTipo] = useState<Modelo>("livre");
  const [assunto, setAssunto] = useState("");
  const [texto, setTexto] = useState("");
  const [comBotao, setComBotao] = useState(true);
  const [motivo, setMotivo] = useState<string>("");
  const [obs, setObs] = useState("");
  const [cliente, setCliente] = useState<Cliente | null>(null);
  const [confirmarEnvio, setConfirmarEnvio] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const chaveEnvio = useRef(novaChave());
  const [modelos, setModelos] = useState<ModeloLinha[] | null>(null);

  const paraLimpo = para.trim().toLowerCase();
  const emailOk = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[A-Za-z]{2,}$/.test(paraLimpo);

  useEffect(() => {
    setCliente(null);
    if (!emailOk) return;
    const t = window.setTimeout(async () => {
      const r = await chamar<Cliente>(base("cliente", { email: paraLimpo }));
      if (r.ok) setCliente(r.data);
    }, 500);
    return () => window.clearTimeout(t);
  }, [paraLimpo, emailOk, base]);

  const carregarModelos = useCallback(async () => {
    const r = await chamar<{ modelos: ModeloLinha[] }>(base("modelos"));
    if (r.ok) setModelos(r.data!.modelos); else { setModelos([]); if (r.erro === "nao_autorizado") onUnauthorized(); }
  }, [base, onUnauthorized]);
  useEffect(() => { if (aba !== "enviados" && !modelos) void carregarModelos(); }, [aba, modelos, carregarModelos]);

  const textoModelo = useCallback((m: ModeloAuto, l: IdiomaEmail): TextoModelo => {
    const e = modelos?.find((x) => x.modelo === m && x.idioma === l);
    return e ? { assunto: e.assunto, titulo: e.titulo, texto: e.texto, botao: e.botao } : padrao(m, l);
  }, [modelos]);

  const conteudoEscrito: TextoModelo = tipo === "livre" ? conteudoLivre(assunto.trim(), texto.trim(), comBotao, idioma) : textoModelo(tipo, idioma);
  const appUrl = status?.appUrl ?? "https://app.ferramentadocristao.com";
  const previaEscrita = useMemo(() => montarEmail(tipo === "livre" ? conteudoEscrito : { ...conteudoEscrito, ...exemploDados(tipo, idioma) } as ConteudoEnvio, idioma, {
    nome: nome.trim() || null, email: paraLimpo || "email@exemplo.com", link: appUrl, suporteEmail: status?.responderPara, manual: true,
  }), [conteudoEscrito, idioma, nome, paraLimpo, appUrl, status?.responderPara]);

  const faltaMotivo = !motivo || (motivo === "outro" && obs.trim().length < 5);
  const faltaTexto = tipo === "livre" && (!assunto.trim() || !texto.trim());
  const podeEnviar = emailOk && !faltaMotivo && !faltaTexto && !!status?.configurado;

  const fazerEnvio = async (confirmarSpam = false) => {
    setEnviando(true);
    const r = await chamar<{ id: number; status: string }>(base("enviar", {
      para: paraLimpo, nome: nome.trim(), idioma, tipo, assunto: assunto.trim(), texto: texto.trim(), comBotao, motivo, obs: obs.trim(),
      chave: chaveEnvio.current, confirmarSpam,
    }));
    setEnviando(false);
    if (!r.ok && r.erro === "marcado_spam") { setConfirmarEnvio(false); setSpamCiente(false); setSpamConfirma({ acao: "enviar", spamEm: String(r.extra?.spamEm ?? "") || null }); return; }
    setSpamConfirma(null);
    setConfirmarEnvio(false);
    if (!r.ok && !r.extra?.id) { tratarErro(r.erro); return; }
    chaveEnvio.current = novaChave();
    if (r.ok) toast.success("E-mail enviado."); else toast.warning(`Ficou na fila: ${msgErro(r.erro)}`);
    setPara(""); setNome(""); setAssunto(""); setTexto(""); setMotivo(""); setObs("");
    setAba("enviados");
    void carregar();
  };

  // ---------- Modelos ----------
  const [mModelo, setMModelo] = useState<ModeloAuto>("boas_vindas");
  const [mIdioma, setMIdioma] = useState<IdiomaEmail>("pt-BR");
  const [mTexto, setMTexto] = useState<TextoModelo>(padrao("boas_vindas", "pt-BR"));
  const [salvando, setSalvando] = useState(false);
  const mAtual = modelos?.find((x) => x.modelo === mModelo && x.idioma === mIdioma);
  useEffect(() => { setMTexto(textoModelo(mModelo, mIdioma)); }, [mModelo, mIdioma, textoModelo]);
  const previaModelo = useMemo(() => montarEmail({ ...mTexto, ...exemploDados(mModelo, mIdioma) } as ConteudoEnvio, mIdioma, { nome: "Maria", email: "maria@exemplo.com", link: appUrl, suporteEmail: status?.responderPara }), [mTexto, mModelo, mIdioma, appUrl, status?.responderPara]);

  const salvarModelo = async (restaurar = false) => {
    setSalvando(true);
    const r = await chamar(base(restaurar ? "restaurar_modelo" : "salvar_modelo", { modelo: mModelo, idioma: mIdioma, ...mTexto }));
    setSalvando(false);
    if (!r.ok) { tratarErro(r.erro); return; }
    toast.success(restaurar ? "Texto padrão restaurado." : "Modelo salvo.");
    await carregarModelos();
  };
  const alternarAutomatico = async (m: ModeloAuto, ativo: boolean) => {
    const r = await chamar(base("automatico", { modelo: m, ativo }));
    if (!r.ok) { tratarErro(r.erro); return; }
    toast.success(ativo ? `${NOME_MODELO[m]}: envio automático ligado.` : `${NOME_MODELO[m]}: envio automático desligado.`);
    void carregar();
  };

  // ---------- Tela ----------
  const cota = status?.cota;
  const lista = envios ?? [];

  return (
    <div className="adm-mail">
      {/* Situação e limites */}
      {statusErro ? (
        <Vazio tipo="erro" titulo="A caixa de e-mail ainda não está ligada" texto={msgErro(statusErro)} />
      ) : !status ? (
        <Esqueleto linhas={2} />
      ) : (
        <>
          <div className="adm-kpis">
            <CotaBarra rotulo="Enviados hoje" usados={cota!.dia} limite={cota!.limiteDia} />
            <CotaBarra rotulo="Enviados no mês" usados={cota!.mes} limite={cota!.limiteMes} />
          </div>
          {(nivelCota(cota!.dia, COTA.dia) !== "ok" || nivelCota(cota!.mes, COTA.mes) !== "ok") && (
            <p className="adm-mail-alerta" role="alert"><AlertTriangle aria-hidden="true" />Perto do limite do plano do Resend (100 por dia, 3.000 por mês). Os e-mails das vendas têm prioridade: evite envios manuais hoje.</p>
          )}
          {!status.configurado && <p className="adm-mail-alerta" role="alert"><AlertTriangle aria-hidden="true" />{ERROS.sem_chave} Os e-mails das vendas ficam na fila e saem quando a chave entrar.</p>}
          {status.fila > 0 && <p className="adm-mail-info"><Clock aria-hidden="true" />{status.fila} e-mail(s) na fila para nova tentativa.</p>}
          <p className="adm-mail-info">
            <Mail aria-hidden="true" />
            <span>Sai de <b>{status.remetente.replace(/^.*<|>$/g, "")}</b>. Respostas dos clientes chegam em <b>{status.responderPara}</b>.</span>
          </p>
        </>
      )}

      <div className="adm-chips adm-mail-abas" role="tablist" aria-label="Partes da caixa de e-mail">
        {([["enviados", "Enviados", Send], ["escrever", "Escrever", PenLine], ["modelos", "Modelos", FileText]] as const).map(([id, rotulo, Icone]) => (
          <button key={id} type="button" role="tab" aria-selected={aba === id} className="adm-chip" aria-pressed={aba === id} onClick={() => setAba(id)}>
            <Icone aria-hidden="true" className="h-5 w-5" />{rotulo}
          </button>
        ))}
      </div>

      {aba === "enviados" && (
        <section aria-label="E-mails enviados">
          <div className="adm-mail-legenda" aria-label="O que os tiques significam">
            <Tiques status="enviado" /><Tiques status="entregue" /><Tiques status="aberto" /><Tiques status="devolvido" /><Tiques status="spam" />
          </div>
          <p className="adm-mail-nota">
            {status?.webhook ? "Entrega e abertura chegam sozinhas pelo aviso do Resend." : "Para ver entrega e abertura na hora, falta ligar o aviso (webhook) do Resend. Até lá, toque em \"Atualizar status\"."}
            {" "}A abertura não é 100% confiável: o Apple Mail abre as imagens sozinho (conta como aberto sem a pessoa ler) e quem bloqueia imagens não aparece como aberto.
          </p>

          <form className="adm-mail-busca" role="search" onSubmit={(e) => { e.preventDefault(); setBuscaAplicada(busca.trim()); }}>
            <label className="sr-only" htmlFor="mail-busca">Buscar por e-mail</label>
            <input id="mail-busca" type="search" className="adm-field" placeholder="Buscar por e-mail do cliente" value={busca} onChange={(e) => setBusca(e.target.value)} />
            <button type="submit" className="adm-btn adm-btn-sec" aria-label="Buscar"><Search className="h-5 w-5" aria-hidden="true" /></button>
          </form>
          <div className="adm-chips" role="group" aria-label="Filtro">
            {([["todos", "Todos"], ["venda", "Vendas"], ["manual", "Manuais"], ["problema", "Com problema"]] as const).map(([v, r]) => (
              <button key={v} type="button" className="adm-chip" aria-pressed={filtro === v} onClick={() => setFiltro(v)}>{r}</button>
            ))}
            <button type="button" className="adm-chip" onClick={() => void atualizarStatus()} disabled={atualizando}>
              {atualizando ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-5 w-5" aria-hidden="true" />}Atualizar status
            </button>
          </div>

          {envios === null ? <Esqueleto linhas={4} altura={48} /> : lista.length === 0 ? (
            buscaAplicada || filtro !== "todos"
              ? <Vazio tipo="busca" titulo="Nenhum e-mail com esse filtro" />
              : <Vazio titulo="Nenhum e-mail enviado ainda" texto="Os e-mails das vendas aparecem aqui sozinhos. Para mandar um agora, use Escrever." />
          ) : (
            <ul className="adm-list adm-mail-lista">
              {lista.map((e) => (
                <li key={e.id} className={`adm-mail-item${e.status === "spam" ? " adm-mail-item-spam" : e.status === "devolvido" || e.status === "falhou" ? " adm-mail-item-bad" : ""}`}>
                  <div className="adm-mail-item-top">
                    <Tiques status={e.status} />
                    <span className="adm-mail-quando">{quando(e.criado_em)} · {new Date(e.criado_em).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" })}</span>
                  </div>
                  <p className="adm-mail-para">{e.para}</p>
                  <p className="adm-mail-assunto">{e.assunto}</p>
                  <p className="adm-mail-meta">
                    <span className={`adm-pill${e.origem === "venda" ? " adm-pill-ok" : ""}`}>{ORIGEM_ROTULO[e.origem] ?? e.origem}</span>
                    <span>{NOME_MODELO[e.tipo] ?? e.tipo} · {NOME_IDIOMA_EMAIL[e.idioma as IdiomaEmail] ?? e.idioma}</span>
                  </p>
                  {e.erro && e.status !== "enviado" && <p className="adm-mail-erro">{msgErro(e.erro)}</p>}
                  <div className="adm-mail-acoes">
                    <button type="button" className="adm-btn adm-btn-sec" onClick={() => void abrirDetalhe(e.id)}><Eye className="h-5 w-5" aria-hidden="true" />Detalhes</button>
                    <button type="button" className="adm-btn adm-btn-sec" onClick={() => { setReenvioObs(""); setReenviar(e); }} disabled={!status?.configurado}>
                      <RotateCcw className="h-5 w-5" aria-hidden="true" />Reenviar
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {aba === "escrever" && (
        <section className="adm-mail-grade" aria-label="Escrever e-mail">
          <form className="adm-card adm-mail-form" onSubmit={(e) => { e.preventDefault(); if (podeEnviar) setConfirmarEnvio(true); }}>
            <p className="adm-mail-aviso"><ShieldAlert aria-hidden="true" />Só para atendimento de quem comprou ou pediu ajuda. Não use para propaganda. O e-mail sai com o aviso "mensagem de atendimento, não é propaganda" e fica guardado no registro com o motivo.</p>
            <div>
              <label className="adm-label" htmlFor="mail-para">E-mail do cliente</label>
              <input id="mail-para" type="email" inputMode="email" autoComplete="off" className="adm-field" value={para} onChange={(e) => setPara(e.target.value)} placeholder="cliente@exemplo.com" />
              {cliente && (
                <div className="adm-mail-cliente">
                  {cliente.encontrado
                    ? <p>Assinante: plano {cliente.plano ?? "—"}{cliente.validade ? `, válido até ${new Date(cliente.validade).toLocaleDateString("pt-BR")}` : ""}{cliente.bloqueado ? " (bloqueado)" : ""}.</p>
                    : <p>Este e-mail não tem acesso ao app.</p>}
                  {cliente.spam && <p className="adm-mail-erro"><ShieldAlert aria-hidden="true" className="inline h-5 w-5" /> Marcou um e-mail nosso como spam{cliente.spamEm ? ` em ${new Date(cliente.spamEm).toLocaleDateString("pt-BR")}` : ""}. Só envie se a pessoa pediu.</p>}
                  {cliente.devolvido && !cliente.spam && <p className="adm-mail-erro">Um e-mail anterior para este endereço não foi entregue. Confira se o e-mail está certo.</p>}
                </div>
              )}
            </div>
            <div className="adm-mail-duas">
              <div>
                <label className="adm-label" htmlFor="mail-nome">Nome (opcional)</label>
                <input id="mail-nome" className="adm-field" value={nome} maxLength={80} onChange={(e) => setNome(e.target.value)} placeholder="Maria" />
              </div>
              <div>
                <label className="adm-label" htmlFor="mail-idioma">Idioma</label>
                <select id="mail-idioma" className="adm-field" value={idioma} onChange={(e) => setIdioma(e.target.value as IdiomaEmail)}>
                  {IDIOMAS_EMAIL.map((l) => <option key={l} value={l}>{NOME_IDIOMA_EMAIL[l]}</option>)}
                </select>
              </div>
            </div>
            <div>
              <label className="adm-label" htmlFor="mail-tipo">O que enviar</label>
              <select id="mail-tipo" className="adm-field" value={tipo} onChange={(e) => setTipo(e.target.value as Modelo)}>
                <option value="livre">Mensagem escrita agora</option>
                {MODELOS.map((m) => <option key={m} value={m}>Modelo: {NOME_MODELO[m]}</option>)}
              </select>
            </div>
            {tipo === "livre" ? (
              <>
                <div>
                  <label className="adm-label" htmlFor="mail-assunto">Assunto</label>
                  <input id="mail-assunto" className="adm-field" value={assunto} maxLength={LIMITES_MODELO.assunto} onChange={(e) => setAssunto(e.target.value)} placeholder="Ex.: Seu acesso ao app" />
                </div>
                <div>
                  <label className="adm-label" htmlFor="mail-texto">Mensagem</label>
                  <textarea id="mail-texto" className="adm-field adm-area" rows={7} value={texto} maxLength={LIMITES_MODELO.texto} onChange={(e) => setTexto(e.target.value)}
                    placeholder={"{saudacao}\n\nEscreva aqui. Uma linha em branco separa os parágrafos."} />
                  <p className="adm-mail-nota">Pode usar {"{saudacao}"}, {"{nome}"}, {"{email}"} e {"{link}"}.</p>
                </div>
                <label className="adm-mail-check"><input type="checkbox" checked={comBotao} onChange={(e) => setComBotao(e.target.checked)} />Incluir o botão "Abrir o app"</label>
              </>
            ) : (
              <p className="adm-mail-nota">Sai o texto atual do modelo (edite em Modelos). Veja a prévia.</p>
            )}
            <div>
              <label className="adm-label" htmlFor="mail-motivo">Motivo do envio (fica no registro)</label>
              <select id="mail-motivo" className="adm-field" value={motivo} onChange={(e) => setMotivo(e.target.value)}>
                <option value="">Escolha…</option>
                {MOTIVOS_MANUAIS.map((m) => <option key={m.id} value={m.id}>{m.rotulo}</option>)}
              </select>
            </div>
            <div>
              <label className="adm-label" htmlFor="mail-obs">{motivo === "outro" ? "Descreva o motivo" : "Observação (opcional, só no registro)"}</label>
              <input id="mail-obs" className="adm-field" value={obs} maxLength={200} onChange={(e) => setObs(e.target.value)} placeholder="Ex.: pediu pelo WhatsApp em 23/12" />
            </div>
            <button type="submit" className="adm-btn" disabled={!podeEnviar}><Send className="h-5 w-5" aria-hidden="true" />Revisar e enviar</button>
            {!status?.configurado && status && <p className="adm-mail-nota">{ERROS.sem_chave}</p>}
          </form>
          <div className="adm-mail-previa">
            <p className="adm-sec">Prévia · {previaEscrita.assunto || "(sem assunto)"}</p>
            <Previa html={previaEscrita.html} titulo="Prévia do e-mail" />
          </div>
        </section>
      )}

      {aba === "modelos" && (
        <section className="adm-mail-grade" aria-label="Modelos de e-mail">
          <div className="adm-card adm-mail-form">
            <p className="adm-sec" style={{ marginTop: 0 }}>Envio automático da venda</p>
            {MODELOS_VENDA.map((m) => (
              <label key={m} className="adm-mail-check">
                <input type="checkbox" checked={!!status?.automaticos?.[m]} disabled={!status} onChange={(e) => void alternarAutomatico(m, e.target.checked)} />
                {NOME_MODELO[m]} ({QUANDO_MODELO[m]})
              </label>
            ))}
            <p className="adm-mail-nota">O idioma sai pelo plano e pelo país da compra. Se o e-mail falhar, o acesso continua liberado e o e-mail tenta de novo sozinho.</p>
            <p className="adm-mail-nota">
              Avisos antes da exclusão (15, 7 e 1 dia): {status?.limpeza ? (status.limpeza.avisos ? "ligados" : "desligados") : "—"}.
              Exclusão de quem não renovou ({status?.limpeza?.dias ?? 30} dias após vencer): {status?.limpeza ? (status.limpeza.apagar ? "ligada" : "desligada (só simulação)") : "—"}.
              Ligar só com o ok do dono.
            </p>
            <hr className="adm-mail-hr" />
            <div className="adm-mail-duas">
              <div>
                <label className="adm-label" htmlFor="mod-modelo">Modelo</label>
                <select id="mod-modelo" className="adm-field" value={mModelo} onChange={(e) => setMModelo(e.target.value as ModeloAuto)}>
                  {MODELOS.map((m) => <option key={m} value={m}>{NOME_MODELO[m]}</option>)}
                </select>
              </div>
              <div>
                <label className="adm-label" htmlFor="mod-idioma">Idioma</label>
                <select id="mod-idioma" className="adm-field" value={mIdioma} onChange={(e) => setMIdioma(e.target.value as IdiomaEmail)}>
                  {IDIOMAS_EMAIL.map((l) => <option key={l} value={l}>{NOME_IDIOMA_EMAIL[l]}</option>)}
                </select>
              </div>
            </div>
            {modelos === null ? <Esqueleto linhas={3} /> : (
              <>
                <p className="adm-mail-nota">{mAtual?.editado ? `Editado ${quando(mAtual.atualizado_em)}.` : "Texto padrão."}</p>
                {(["assunto", "titulo", "botao"] as const).map((k) => (
                  <div key={k}>
                    <label className="adm-label" htmlFor={`mod-${k}`}>{k === "assunto" ? "Assunto" : k === "titulo" ? "Título" : "Texto do botão"}</label>
                    <input id={`mod-${k}`} className="adm-field" value={mTexto[k]} maxLength={LIMITES_MODELO[k]} onChange={(e) => setMTexto({ ...mTexto, [k]: e.target.value })} />
                  </div>
                ))}
                <div>
                  <label className="adm-label" htmlFor="mod-texto">Texto</label>
                  <textarea id="mod-texto" className="adm-field adm-area" rows={9} value={mTexto.texto} maxLength={LIMITES_MODELO.texto} onChange={(e) => setMTexto({ ...mTexto, texto: e.target.value })} />
                  <p className="adm-mail-nota">Marcadores: {"{saudacao}"} {"{nome}"} {"{email}"} {"{link}"} {"{whatsapp}"} {"{suporte_email}"} {"{marca}"}. O rodapé com WhatsApp e e-mail de suporte é fixo.</p>
                </div>
                <div className="adm-mail-acoes">
                  <button type="button" className="adm-btn" disabled={salvando} onClick={() => void salvarModelo()}>{salvando ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <Check className="h-5 w-5" aria-hidden="true" />}Salvar</button>
                  <button type="button" className="adm-btn adm-btn-sec" disabled={salvando || !mAtual?.editado} onClick={() => void salvarModelo(true)}><RotateCcw className="h-5 w-5" aria-hidden="true" />Voltar ao padrão</button>
                </div>
              </>
            )}
          </div>
          <div className="adm-mail-previa">
            <p className="adm-sec">Prévia · {previaModelo.assunto}</p>
            <Previa html={previaModelo.html} titulo="Prévia do modelo" />
          </div>
        </section>
      )}

      {/* Detalhe: registro de prova */}
      <Dialog open={detalheId !== null} onOpenChange={(o) => { if (!o) setDetalheId(null); }}>
        <DialogContent className="adm-mail-dialog">
          <DialogHeader>
            <DialogTitle>Registro do e-mail nº {detalheId}</DialogTitle>
            <DialogDescription>Tudo o que aconteceu com este e-mail, com data e hora (horário de Brasília). Só admins veem.</DialogDescription>
          </DialogHeader>
          {!detalhe ? <Esqueleto linhas={5} /> : (
            <div className="adm-mail-detalhe">
              {detalhe.endereco.spam && <p className="adm-mail-alerta" role="alert"><ShieldAlert aria-hidden="true" />Este endereço marcou um e-mail nosso como spam. Envio manual só com confirmação.</p>}
              <div className="adm-mail-status-grande"><Tiques status={detalhe.envio.status} /></div>
              <dl className="adm-mail-dl">
                <dt>Para</dt><dd>{detalhe.envio.para}{detalhe.envio.nome ? ` (${detalhe.envio.nome})` : ""}</dd>
                <dt>Assunto</dt><dd>{detalhe.envio.assunto_enviado ?? detalhe.envio.assunto}</dd>
                <dt>Motivo</dt><dd>{detalhe.envio.motivo ?? "—"}</dd>
                {detalhe.envio.referencia && <><dt>Referência</dt><dd>{detalhe.envio.referencia}</dd></>}
                <dt>Tipo</dt><dd>{ORIGEM_ROTULO[detalhe.envio.origem] ?? detalhe.envio.origem} · {NOME_MODELO[detalhe.envio.tipo] ?? detalhe.envio.tipo} · {NOME_IDIOMA_EMAIL[detalhe.envio.idioma as IdiomaEmail] ?? detalhe.envio.idioma}</dd>
                <dt>De</dt><dd>{detalhe.envio.remetente ?? "—"}</dd>
                <dt>Respostas para</dt><dd>{detalhe.envio.responder_para ?? "—"}</dd>
                {detalhe.envio.criado_por && detalhe.envio.criado_por !== "venda" && <><dt>Enviado por</dt><dd>{detalhe.envio.criado_por}</dd></>}
                {detalhe.envio.confirmou_spam && <><dt>Atenção</dt><dd>Enviado com confirmação, mesmo marcado como spam antes.</dd></>}
                <dt>Id no Resend</dt><dd className="adm-mail-mono">{(detalhe.envio as unknown as { resendId?: string }).resendId ?? "—"}</dd>
              </dl>
              <p className="adm-sec">Linha do tempo</p>
              {detalhe.eventos.length === 0 ? <p className="adm-mail-nota">Sem eventos registrados.</p> : (
                <ol className="adm-mail-tempo">
                  {detalhe.eventos.map((ev) => (
                    <li key={ev.id}>
                      <b>{nomeEvento(ev.tipo)}</b>
                      <span>{dataHoraCompleta(ev.ocorreu_em)}{ev.origem === "resend" ? " · aviso do Resend" : ev.origem === "consulta" ? " · consulta ao Resend" : ""}</span>
                      {ev.detalhe && <DetalheEvento d={ev.detalhe} />}
                    </li>
                  ))}
                </ol>
              )}
              <p className="adm-sec">{htmlDetalhe?.exato ? "Conteúdo exato que foi enviado" : "Prévia (ainda não saiu)"}</p>
              {htmlDetalhe ? <Previa html={htmlDetalhe.html} titulo="E-mail enviado" /> : <Esqueleto linhas={2} />}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Reenviar */}
      <Dialog open={reenviar !== null && !spamConfirma} onOpenChange={(o) => { if (!o) setReenviar(null); }}>
        <DialogContent className="adm-mail-dialog">
          <DialogHeader>
            <DialogTitle>Reenviar este e-mail?</DialogTitle>
            <DialogDescription>
              Vai para <b>{reenviar?.para}</b>. {reenviar && reenviar.tipo !== "livre" ? "Sai com o texto atual do modelo." : "Sai com a mesma mensagem."} Fica registrado como reenvio feito por você.
            </DialogDescription>
          </DialogHeader>
          <label className="adm-label" htmlFor="reenvio-obs">Observação (opcional, só no registro)</label>
          <input id="reenvio-obs" className="adm-field" value={reenvioObs} maxLength={200} onChange={(e) => setReenvioObs(e.target.value)} placeholder="Ex.: cliente disse que não recebeu" />
          <div className="adm-mail-acoes">
            <button type="button" className="adm-btn adm-btn-sec" onClick={() => setReenviar(null)}>Cancelar</button>
            <button type="button" className="adm-btn" disabled={reenviando} onClick={() => void fazerReenvio()}>{reenviando ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <Send className="h-5 w-5" aria-hidden="true" />}Reenviar</button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Confirmar envio escrito */}
      <Dialog open={confirmarEnvio} onOpenChange={setConfirmarEnvio}>
        <DialogContent className="adm-mail-dialog">
          <DialogHeader>
            <DialogTitle>Enviar agora?</DialogTitle>
            <DialogDescription>Para <b>{paraLimpo}</b> · {previaEscrita.assunto}</DialogDescription>
          </DialogHeader>
          <p className="adm-mail-nota">Motivo: {MOTIVOS_MANUAIS.find((m) => m.id === motivo)?.rotulo}{obs.trim() ? ` — ${obs.trim()}` : ""}</p>
          <div className="adm-mail-acoes">
            <button type="button" className="adm-btn adm-btn-sec" onClick={() => setConfirmarEnvio(false)}>Voltar</button>
            <button type="button" className="adm-btn" disabled={enviando} onClick={() => void fazerEnvio()}>{enviando ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <Send className="h-5 w-5" aria-hidden="true" />}Enviar</button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Endereço marcado como spam: confirmação explícita */}
      <Dialog open={spamConfirma !== null} onOpenChange={(o) => { if (!o) setSpamConfirma(null); }}>
        <DialogContent className="adm-mail-dialog">
          <DialogHeader>
            <DialogTitle>Esta pessoa marcou um e-mail nosso como spam</DialogTitle>
            <DialogDescription>
              {spamConfirma?.spamEm ? `Foi em ${new Date(spamConfirma.spamEm).toLocaleDateString("pt-BR")}. ` : ""}
              Mandar de novo sem ela pedir pode gerar denúncia e prejudicar a entrega de todos os e-mails do FC.
            </DialogDescription>
          </DialogHeader>
          <label className="adm-mail-check"><input type="checkbox" checked={spamCiente} onChange={(e) => setSpamCiente(e.target.checked)} />A pessoa pediu este e-mail (fica registrado)</label>
          <div className="adm-mail-acoes">
            <button type="button" className="adm-btn adm-btn-sec" onClick={() => setSpamConfirma(null)}>Não enviar</button>
            <button type="button" className="adm-btn adm-btn-perigo" disabled={!spamCiente || enviando || reenviando}
              onClick={() => void (spamConfirma?.acao === "reenviar" ? fazerReenvio(true) : fazerEnvio(true))}>Enviar mesmo assim</button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
};

const DetalheEvento = ({ d }: { d: Record<string, unknown> }) => {
  const partes: string[] = [];
  const o = (k: string) => (d[k] && typeof d[k] === "object" ? (d[k] as Record<string, unknown>) : null);
  if (typeof d.motivo === "string") partes.push(d.motivo);
  if (typeof d.erro === "string") partes.push(ERRO_ENVIO[d.erro] ?? d.erro);
  if (o("clique")?.link) partes.push(`Link: ${o("clique")!.link}`);
  if (o("bounce")) partes.push(`Motivo: ${[o("bounce")!.tipo, o("bounce")!.subtipo, o("bounce")!.mensagem].filter(Boolean).join(" · ")}`);
  if (o("falha")?.motivo) partes.push(`Motivo: ${o("falha")!.motivo}`);
  if (typeof d.por === "string" && d.por !== "venda") partes.push(`Por: ${d.por}`);
  if (typeof d.resend_id === "string") partes.push(`Id Resend: ${d.resend_id}`);
  if (!partes.length) return null;
  return <small>{partes.join(" · ")}</small>;
};

export default EmailSection;
