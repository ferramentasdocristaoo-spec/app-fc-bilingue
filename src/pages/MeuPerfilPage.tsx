import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Camera, Check, CheckCircle2, ImagePlus, Loader2, Trash2 } from "lucide-react";
import EditorFoto from "@/components/EditorFoto";
import FotoPerfil from "@/components/FotoPerfil";
import { CampoCodigo } from "@/components/CampoCodigo";
import { MeusDispositivos } from "@/components/MeusDispositivos";
import PageShell from "@/components/PageShell";
import { useAuth } from "@/hooks/use-auth";
import { getPlanoAtual, idiomasLiberados } from "@/i18n/app-languages";
import { codigoLigado, confirmarAqui } from "@/lib/aparelho";
import { comEmail } from "@/lib/planos";
import { ehIdioma, WHATSAPP_PADRAO } from "../../supabase/functions/_shared/email/modelos";
import { linkRenovar, mesesDoPlano } from "../../supabase/functions/_shared/email/renovar";
import {
  checkoutAberto, diaBrasilia, diasAte, garantirChave, lerAcesso, lerDatas, lerDetalhe, lerTroca, limparCheckout, marcarCheckout, mudou, oferta, pedirCodigo,
  type Acesso, type Datas, type Detalhe, type ErroCodigo, type Troca,
} from "@/lib/minha-assinatura";
import { FalhaPerfil, lerPerfil, nomeDoEmail, salvarFoto, salvarNome, tirarFoto, type ErroPerfil, type Perfil } from "@/lib/perfil";
import { abrirFoto, exportar, FotoRecusada, soltarFoto, type Recorte } from "@/lib/recorte";
import { NOME_MAX, nomeValido } from "../../supabase/functions/_shared/perfil";
import "./MeuPerfil.css";

/** Depois de voltar do checkout, pergunta de novo a cada 5 s por até 3 min (o aviso do pagamento leva alguns segundos). */
const INTERVALO_MS = 5_000;
const VEZES = 36;

type Aba = "perfil" | "planos" | "dispositivos";

/**
 * Meu perfil em abas: Perfil (foto, nome, e-mail), Planos (validade, renovação e mudança no checkout do KawaiPay) e Meus dispositivos.
 * /minha-assinatura e /meu-perfil#plano continuam abrindo em Planos. Quem está conectado edita direto, sem código
 * (dono, 01/01/2027): o código é só na entrada. Meus dispositivos só aparece com o login por código ligado no servidor.
 */
const MeuPerfilPage = () => {
  const { t, i18n } = useTranslation();
  const { aba: naRota } = useParams();
  const { hash } = useLocation();
  const { email, dispositivos, reconferir, signOut } = useAuth();
  const idioma = i18n.resolvedLanguage || i18n.language || "pt-BR";
  const comDispositivos = !!dispositivos || codigoLigado();
  const aba: Aba = hash === "#plano" || naRota === "planos" ? "planos" : naRota === "dispositivos" && comDispositivos ? "dispositivos" : "perfil";
  const [acesso, setAcesso] = useState<Acesso | null>(null);
  const [detalhe, setDetalhe] = useState<Detalhe | null>(null);
  const [datas, setDatas] = useState<Datas | null>(null);
  const [troca, setTroca] = useState<Troca | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [espera, setEspera] = useState(false);
  const [novo, setNovo] = useState(false);
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [semPerfil, setSemPerfil] = useState(false);
  const [confirmou, setConfirmou] = useState<boolean | null>(null);
  const vivo = useRef(true);
  const timer = useRef<number>();
  const rodada = useRef(0);

  const carregar = useCallback(async (minha: number): Promise<boolean> => {
    if (!email) return true;
    try {
      await garantirChave(email).catch(() => false);
      const [a, d, tr, dt] = await Promise.all([lerAcesso(email), lerDetalhe(email).catch(() => undefined), lerTroca(), lerDatas(email)]);
      // Resposta atrasada de uma rodada antiga não cobre a mais nova.
      if (!vivo.current || minha !== rodada.current) return true;
      setAcesso(a);
      setTroca(tr);
      if (d !== undefined) { setDetalhe(d); setDatas(d ? dt : null); }
      setFalhou(false);
      const antes = checkoutAberto(email);
      if (antes && mudou(antes, a)) { limparCheckout(); setNovo(true); return true; }
      return !antes;
    } catch {
      if (vivo.current && minha === rodada.current) setFalhou(true);
      return false;
    }
  }, [email]);

  // Uma rodada de cada vez: a volta ao app recomeça a contagem e derruba a anterior.
  const acompanhar = useCallback(async () => {
    const minha = ++rodada.current;
    window.clearTimeout(timer.current);
    for (let i = 0; i < VEZES; i++) {
      const pronto = await carregar(minha);
      if (!vivo.current || minha !== rodada.current) return;
      if (pronto || !email || !checkoutAberto(email)) break;
      setEspera(true);
      await new Promise<void>((ok) => { timer.current = window.setTimeout(ok, INTERVALO_MS); });
      if (!vivo.current || minha !== rodada.current || document.visibilityState !== "visible") return;
    }
    setEspera(false);
  }, [carregar, email]);

  useEffect(() => {
    vivo.current = true;
    void acompanhar();
    const voltou = () => { if (document.visibilityState === "visible") void acompanhar(); };
    document.addEventListener("visibilitychange", voltou);
    window.addEventListener("pageshow", voltou);
    return () => {
      vivo.current = false;
      window.clearTimeout(timer.current);
      document.removeEventListener("visibilitychange", voltou);
      window.removeEventListener("pageshow", voltou);
    };
  }, [acompanhar]);

  const abrirPerfil = useCallback(async () => {
    if (!email) return;
    setSemPerfil(false);
    // Chave vencida ou derrubada: abre outra e tenta mais uma vez, sem a pessoa perceber.
    for (let vez = 0; vez < 2; vez++) {
      try {
        if (!(await garantirChave(email))) break;
        const p = await lerPerfil(email);
        if (vivo.current) setPerfil(p);
        return;
      } catch (e) { if (!(e instanceof FalhaPerfil && e.motivo === "sessao")) break; }
    }
    if (vivo.current) setSemPerfil(true);
  }, [email]);
  useEffect(() => { void abrirPerfil(); }, [abrirPerfil]);

  if (!email) return null;
  // Ver e desconectar os dispositivos dos outros é a única coisa que pede código, e só a quem entrou antes de ele existir.
  const veDispositivos = confirmou ?? dispositivos?.confirmado ?? true;

  return (
    <PageShell title={t("perfil.titulo")}>
      {/* Cada aba tem endereço próprio: o voltar do celular funciona e os avisos abrem no lugar certo. */}
      <nav className="mperfil-abas" aria-label={t("dispositivos.abas")}>
        {(["perfil", "planos", ...(comDispositivos ? ["dispositivos" as const] : [])] as Aba[]).map((a) => (
          <Link key={a} to={a === "perfil" ? "/meu-perfil" : `/meu-perfil/${a}`} aria-current={a === aba ? "page" : undefined}>{t(a === "dispositivos" ? "dispositivos.titulo" : `dispositivos.aba_${a}`)}</Link>
        ))}
      </nav>
      <div className={`massin mperfil-tela is-${aba}`} key={aba}>
        {aba === "perfil" && (
          <>
            {perfil && <FotoENome key={email} email={email} perfil={perfil} aoMudar={(m) => setPerfil((p) => (p ? { ...p, ...m } : p))} aoPerderSessao={() => { setPerfil(null); void abrirPerfil(); }} />}
            {!perfil && (
              <section className="mperfil-topo" aria-label={t("perfil.foto")}>
                <FotoPerfil foto={null} nome={nomeDoEmail(email)} className="mperfil-foto" />
                {!semPerfil && <p className="massin-aviso" role="status"><Loader2 className="animate-spin" aria-hidden="true" />{t("perfil.carregando")}</p>}
                {semPerfil && (
                  <div className="massin-cartao"><p>{t("perfil.semServidor")}</p><button type="button" className="ed-btn ed-btn-ghost massin-cheio" onClick={() => void abrirPerfil()}>{t("assinatura.tentar")}</button></div>
                )}
              </section>
            )}
            <section className="mperfil-conta" aria-labelledby="mperfil-email">
              <h2 id="mperfil-email">{t("perfil.email")}</h2>
              <p className="mperfil-email">{email}</p>
              <p className="massin-dica">{t("perfil.emailAjuda")}</p>
            </section>
          </>
        )}
        {aba === "planos" && (
          <>
            <div aria-live="polite">
              {novo && <p className="massin-aviso is-ok"><CheckCircle2 aria-hidden="true" />{t("assinatura.pronto")}</p>}
              {espera && !novo && <p className="massin-aviso"><Loader2 className="animate-spin" aria-hidden="true" />{t("assinatura.esperando")}</p>}
            </div>
            <MeuPlano email={email} idioma={idioma} acesso={acesso} detalhe={detalhe} datas={datas} troca={troca} falhou={falhou}
              aoTentar={() => void acompanhar()} aoComprar={() => { setNovo(false); if (acesso) marcarCheckout(email, acesso); }} />
          </>
        )}
        {aba === "dispositivos" && (veDispositivos
          ? <MeusDispositivos email={email} aoPerderSessao={() => { setConfirmou(false); reconferir(); }} aoMudar={reconferir} aoSair={signOut} />
          : <Confirmar email={email} idioma={idioma} texto={t("dispositivos.confirmar")} aoConfirmar={() => { setConfirmou(true); reconferir(); }} />)}
      </div>
    </PageShell>
  );
};

/** As ferramentas que todo plano abre (os nomes são os do menu). A Livraria fica de fora: depende de outra compra. */
const INCLUIDO = ["oficina", "esbocos", "pulpito", "raioX", "nomes", "garimpo", "devocional", "mural", "voz"];

/** Aba Planos: o plano de hoje, com datas; o que inclui; renovar ou mudar. */
function MeuPlano({ email, idioma, acesso, detalhe, datas, troca, falhou, aoTentar, aoComprar }: {
  email: string; idioma: string; acesso: Acesso | null; detalhe: Detalhe | null; datas: Datas | null; troca: Troca | null; falhou: boolean;
  aoTentar: () => void; aoComprar: () => void;
}) {
  const { t } = useTranslation();
  const dinheiro = (v: number, moeda: string) => new Intl.NumberFormat(idioma, { style: "currency", currency: moeda }).format(v);
  const dia = (d: string) => new Intl.DateTimeFormat(idioma, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${d}T12:00:00Z`));
  if (!acesso) {
    return falhou
      ? <div className="massin-cartao"><p>{t("assinatura.semRede")}</p><button type="button" className="ed-btn ed-btn-primary massin-cheio" onClick={aoTentar}>{t("assinatura.tentar")}</button></div>
      : <p className="massin-aviso" role="status"><Loader2 className="animate-spin" aria-hidden="true" />{t("assinatura.carregando")}</p>;
  }
  const of = troca ? oferta(acesso, detalhe, troca, email) : null;
  const meses = mesesDoPlano(acesso.plano) ?? detalhe?.meses ?? null;
  const nomeDoPlano = meses && [1, 3, 6, 12].includes(meses) ? t(`assinatura.plano${meses}`) : t("assinatura.planoOutro");
  const cancelada = detalhe?.renova === "nao";
  const fim = acesso.expiresAt ? diaBrasilia(acesso.expiresAt) : null, faltam = fim ? Math.max(0, diasAte(fim)) : 0;
  // As datas do servidor só valem se forem do mesmo período que o login acabou de ler.
  const d = datas && datas.fim === fim ? datas : null;
  const total = d?.inicio && fim ? diasAte(fim, d.inicio) : 0, passou = total > 0 ? Math.min(100, Math.max(0, Math.round(((total - faltam) / total) * 100))) : null;
  const idiomas = idiomasLiberados(getPlanoAtual()).map((l) => new Intl.DisplayNames([idioma], { type: "language" }).of(l) ?? l);

  return (
    <>
      <section id="plano" className="mperfil-plano" aria-labelledby="massin-atual">
        <h2 id="massin-atual">{t("perfil.plano")}</h2>
        <div className="massin-cartao">
          <p className="massin-plano">{d?.bonus ? t("assinatura.comBonus", { plano: nomeDoPlano, count: d.bonus }) : nomeDoPlano}</p>
          {d?.bonus ? <p className="massin-dica plano-bonus">{t("assinatura.bonusExplica")}</p> : null}
          {!fim ? <p>{t("assinatura.semFim")}</p> : (
            <>
              <p className="plano-faltam">{faltam ? t("assinatura.faltam", { count: faltam }) : t("assinatura.ultimoDia")}</p>
              {passou !== null && <div className="plano-barra" role="progressbar" aria-label={t("assinatura.barra")} aria-valuenow={passou} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${Math.max(2, passou)}%` }} /></div>}
              <dl className="plano-datas">
                {d?.inicio && <div><dt>{t("assinatura.inicio")}</dt><dd>{dia(d.inicio)}</dd></div>}
                <div><dt>{t("assinatura.vence")}</dt><dd>{dia(fim)}</dd></div>
                {d?.cobranca && <div><dt>{t("assinatura.cobranca")}</dt><dd>{dia(d.cobranca)}</dd></div>}
              </dl>
              {detalhe && <p>{t(`assinatura.renova_${of?.tipo === "planos" && of.semCobranca ? "nao" : detalhe.renova}`)}</p>}
            </>
          )}
          {cancelada && fim && <a className="ed-btn ed-btn-primary massin-cheio" target="_blank" rel="noopener noreferrer" onClick={aoComprar}
            href={comEmail(linkRenovar(detalhe?.sku, acesso.plano, ehIdioma(idioma) ? idioma : "en"), email)}>{t("assinatura.renovar")}</a>}
        </div>
      </section>
      {of?.tipo === "planos" && (
        <section aria-labelledby="massin-mudar">
          <h2 id="massin-mudar">{t("assinatura.mudar")}</h2>
          <p className="massin-soma">{t("assinatura.soma")}</p>
          <ul className="massin-planos">
            {[1, 3, 6, 12].map((m) => {
              const o = of.lista.find((x) => x.meses === m);
              if (!o) return m === of.atual && <li key={m} className="is-atual"><span className="massin-nome">{t(`assinatura.plano${m}`)}</span><span className="massin-seu"><Check aria-hidden="true" />{t("assinatura.seuPlano")}</span></li>;
              return (
                <li key={m}>
                  <a href={o.url} target="_blank" rel="noopener noreferrer" onClick={aoComprar}>
                    <span className="massin-nome">{m === 1 ? t("assinatura.mudarMensal") : t("assinatura.mudarPara", { meses: m })}</span>
                    <span className="massin-preco">{dinheiro(o.valor, o.moeda)}</span>
                    {m > 1 && <span className="massin-mes">{t("assinatura.porMes", { valor: dinheiro(o.porMes, o.moeda) })}</span>}
                  </a>
                </li>
              );
            })}
          </ul>
          {!cancelada && !of.semCobranca && <p>{t("assinatura.encerra")}</p>}
          <p className="massin-linha">{t(cancelada || of.semCobranca ? "assinatura.checkoutCancelada" : "assinatura.checkout")}</p>
        </section>
      )}
      {of?.tipo === "whatsapp" && (
        <section aria-labelledby="massin-mudar">
          <h2 id="massin-mudar">{t("assinatura.mudar")}</h2>
          <p>{t("assinatura.peloWhats")}</p>
          <Whats forte texto={t("assinatura.queroMudar")} mensagem={t("assinatura.mensagem", { email, plano: nomeDoPlano, interpolation: { escapeValue: false } })} />
        </section>
      )}
      <section className="plano-inclui-sec" aria-labelledby="massin-inclui">
        <h2 id="massin-inclui">{t("assinatura.inclui")}</h2>
        <ul className="plano-inclui">
          <li><Check aria-hidden="true" />{t("journey.title")}</li>
          {INCLUIDO.map((k) => <li key={k}><Check aria-hidden="true" />{t(`sidebar.${k}.title`)}</li>)}
        </ul>
        <p className="massin-dica">{t("assinatura.idiomas", { lista: idiomas.join(", ") })}</p>
      </section>
      {of?.tipo !== "whatsapp" && <Whats texto={t("assinatura.ajuda")} />}
    </>
  );
}

/** WhatsApp do suporte oficial, com a mensagem pronta quando houver. Só abre a conversa: quem envia é a pessoa. */
const Whats = ({ texto, mensagem, forte }: { texto: string; mensagem?: string; forte?: boolean }) => (
  <a className={`ed-btn ${forte ? "ed-btn-primary" : "ed-btn-ghost"} massin-cheio`} target="_blank" rel="noopener noreferrer"
    href={mensagem ? `${WHATSAPP_PADRAO}?text=${encodeURIComponent(mensagem)}` : WHATSAPP_PADRAO}>{texto}</a>
);

/** Só em Meus dispositivos, para quem já estava conectado antes do login por código: código de 6 números no e-mail da conta. */
function Confirmar({ email, idioma, texto, aoConfirmar }: { email: string; idioma: string; texto: string; aoConfirmar: () => void }) {
  const { t } = useTranslation();
  const [mandado, setMandado] = useState(false);
  const [codigo, setCodigo] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<ErroCodigo | null>(null);

  const pedir = async () => {
    setOcupado(true); setErro(null);
    const e = await pedirCodigo(email, idioma);
    setOcupado(false); setErro(e); setCodigo("");
    if (!e) setMandado(true);
  };
  const enviar = async (ev: FormEvent) => {
    ev.preventDefault();
    if (codigo.length !== 6 || ocupado) return;
    setOcupado(true); setErro(null);
    const e = await confirmarAqui(email, codigo, idioma);
    setOcupado(false); setErro(e);
    if (!e) aoConfirmar();
  };

  return (
    <section className="massin-cartao" aria-labelledby="massin-conf">
      <h2 id="massin-conf">{t("assinatura.confirmar")}</h2>
      <p>{texto}</p>
      {!mandado ? (
        <button type="button" className="ed-btn ed-btn-primary massin-cheio" disabled={ocupado} onClick={() => void pedir()}>{t("assinatura.enviarCodigo")}</button>
      ) : (
        <form onSubmit={(e) => void enviar(e)}>
          <p>{t("assinatura.enviado", { email })}</p>
          <label htmlFor="massin-codigo">{t("assinatura.codigo")}</label>
          <CampoCodigo id="massin-codigo" valor={codigo} aoMudar={setCodigo} erroId={erro ? "massin-erro" : undefined} />
          <button type="submit" className="ed-btn ed-btn-primary massin-cheio" disabled={ocupado || codigo.length !== 6}>{t("assinatura.confirmarBotao")}</button>
          <button type="button" className="ed-btn ed-btn-ghost massin-cheio" disabled={ocupado} onClick={() => void pedir()}>{t("assinatura.outroCodigo")}</button>
        </form>
      )}
      {erro && <p id="massin-erro" className="massin-erro" role="alert">{t(`assinatura.erro_${erro}`)}</p>}
    </section>
  );
}

/** Foto e nome de exibição. Só a própria pessoa vê (e o suporte, no Admin). */
function FotoENome({ email, perfil, aoMudar, aoPerderSessao }: { email: string; perfil: Perfil; aoMudar: (m: Partial<Perfil>) => void; aoPerderSessao: () => void }) {
  const { t } = useTranslation();
  const [nome, setNome] = useState(perfil.nome ?? perfil.sugestao);
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [ocupado, setOcupado] = useState<"foto" | "nome" | null>(null);
  const [erroFoto, setErroFoto] = useState<string | null>(null);
  const [erroNome, setErroNome] = useState<string | null>(null);
  const [feito, setFeito] = useState<"foto" | "nome" | "tirada" | null>(null);
  const campoFoto = useRef<HTMLInputElement>(null);
  const [certeza, setCerteza] = useState(false);
  const mudou = nome.trim() !== (perfil.nome ?? "");

  const motivo = (e: unknown): ErroPerfil => (e instanceof FalhaPerfil ? e.motivo : "envio");
  const falhar = (e: unknown, mostrar: (s: string) => void) => { const m = motivo(e); if (m === "sessao") aoPerderSessao(); else mostrar(t(`perfil.erro_${m}`)); };
  const fechar = () => { if (img) soltarFoto(img); setImg(null); setErroFoto(null); };

  const escolher = async (ev: ChangeEvent<HTMLInputElement>) => {
    const f = ev.target.files?.[0]; ev.target.value = ""; // a mesma foto pode ser escolhida de novo
    if (!f) return;
    setErroFoto(null); setFeito(null); setCerteza(false);
    try { setImg(await abrirFoto(f)); }
    catch (e) { setErroFoto(t(e instanceof FotoRecusada && e.motivo === "tipo" ? "perfil.erro_tipo" : "perfil.erro_abrir")); }
  };
  const usar = async (r: Recorte) => {
    if (!img) return;
    setOcupado("foto"); setErroFoto(null);
    try {
      const { base64, mini } = exportar(img, r);
      const foto = await salvarFoto(email, base64, mini);
      aoMudar({ foto: foto ?? mini }); setFeito("foto"); soltarFoto(img); setImg(null);
    } catch (e) { falhar(e, setErroFoto); } finally { setOcupado(null); }
  };
  const tirar = async () => {
    if (!certeza) { setCerteza(true); return; }
    setOcupado("foto"); setErroFoto(null); setFeito(null);
    try { await tirarFoto(email); aoMudar({ foto: null }); setFeito("tirada"); }
    catch (e) { falhar(e, setErroFoto); } finally { setOcupado(null); setCerteza(false); }
  };
  const salvar = async (ev: FormEvent) => {
    ev.preventDefault(); setFeito(null);
    const limpo = nomeValido(nome);
    if (!limpo) { setErroNome(t("perfil.erro_nome")); return; }
    setOcupado("nome"); setErroNome(null);
    try { const n = await salvarNome(email, limpo); setNome(n); aoMudar({ nome: n, sugestao: "" }); setFeito("nome"); }
    catch (e) { falhar(e, setErroNome); } finally { setOcupado(null); }
  };

  return (
    <>
      <section className="mperfil-topo" aria-label={t("perfil.foto")}>
        <FotoPerfil foto={perfil.foto} nome={perfil.nome || nome || nomeDoEmail(email)} className="mperfil-foto" />
        <div className="mperfil-botoes">
          <label className="ed-btn ed-btn-primary"><ImagePlus aria-hidden="true" />{t(perfil.foto ? "perfil.trocarFoto" : "perfil.escolherFoto")}
            <input ref={campoFoto} type="file" className="sr-only" accept="image/*" disabled={!!ocupado} onChange={(e) => void escolher(e)} /></label>
          <label className="ed-btn ed-btn-ghost mperfil-camera"><Camera aria-hidden="true" />{t("perfil.tirarFoto")}
            <input type="file" className="sr-only" accept="image/*" capture="user" disabled={!!ocupado} onChange={(e) => void escolher(e)} /></label>
          {perfil.foto && <button type="button" className={`ed-btn ed-btn-ghost${certeza ? " is-certeza" : ""}`} disabled={!!ocupado} onClick={() => void tirar()}><Trash2 aria-hidden="true" />{t(certeza ? "perfil.removerCerteza" : "perfil.removerFoto")}</button>}
        </div>
        <p role="status" className={feito === "foto" || feito === "tirada" ? "mperfil-feito" : "sr-only"}>{feito === "foto" ? t("perfil.fotoSalva") : feito === "tirada" ? t("perfil.fotoRemovida") : ""}</p>
        {erroFoto && !img && <p className="massin-erro" role="alert">{erroFoto}</p>}
      </section>

      <div className="mperfil-dados">
        <h2><label htmlFor="mperfil-nome">{t("perfil.nome")}</label></h2>
        <form onSubmit={(e) => void salvar(e)} noValidate>
          <input id="mperfil-nome" autoComplete="name" maxLength={NOME_MAX} value={nome} disabled={ocupado === "nome"} aria-invalid={!!erroNome} aria-describedby="mperfil-nome-dica"
            onChange={(e) => { setNome(e.target.value); setErroNome(null); setFeito(null); }} />
          <p id="mperfil-nome-dica" className="massin-dica">{t(!perfil.nome && perfil.sugestao ? "perfil.nomeDaCompra" : "perfil.nomeAjuda")}</p>
          {erroNome && <p className="massin-erro" role="alert">{erroNome}</p>}
          {(mudou || !perfil.nome) && <button type="submit" className="ed-btn ed-btn-primary massin-cheio" disabled={ocupado === "nome"}>{t(!perfil.nome && perfil.sugestao === nome ? "perfil.confirmarNome" : "perfil.salvarNome")}</button>}
          <p role="status" className={feito === "nome" ? "mperfil-feito" : "sr-only"}>{feito === "nome" ? t("perfil.nomeSalvo") : ""}</p>
        </form>
      </div>

      {img && <EditorFoto img={img} ocupado={ocupado === "foto"} erro={erroFoto} onSalvar={(r) => void usar(r)} onFechar={fechar} aoDevolverFoco={() => campoFoto.current?.focus()} />}
    </>
  );
}

export default MeuPerfilPage;
