import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Camera, CheckCircle2, ImagePlus, Loader2, Trash2 } from "lucide-react";
import EditorFoto from "@/components/EditorFoto";
import FotoPerfil from "@/components/FotoPerfil";
import PageShell from "@/components/PageShell";
import { useAuth } from "@/hooks/use-auth";
import { WHATSAPP_PADRAO } from "../../supabase/functions/_shared/email/modelos";
import { mesesDoPlano } from "../../supabase/functions/_shared/email/renovar";
import {
  chaveDoAparelho, checkoutAberto, confirmarCodigo, lerAcesso, lerDetalhe, lerTroca, limparCheckout, marcarCheckout, mudou, oferta, pedirCodigo,
  type Acesso, type Detalhe, type ErroCodigo, type Troca,
} from "@/lib/minha-assinatura";
import { FalhaPerfil, lerPerfil, nomeDoEmail, salvarFoto, salvarNome, tirarFoto, type ErroPerfil, type Perfil } from "@/lib/perfil";
import { abrirFoto, exportar, FotoRecusada, soltarFoto, type Recorte } from "@/lib/recorte";
import { NOME_MAX, nomeValido } from "../../supabase/functions/_shared/perfil";
import "./MeuPerfil.css";

/** Depois de voltar do checkout, pergunta de novo a cada 5 s por até 3 min (o aviso do pagamento leva alguns segundos). */
const INTERVALO_MS = 5_000;
const VEZES = 36;

/**
 * Meu perfil: foto, nome, e-mail e Meu plano (validade, renovação e mudança para um plano mais longo no checkout do KawaiPay).
 * /minha-assinatura e /meu-perfil#plano abrem direto no plano. Foto e nome só com a chave do aparelho (código do e-mail).
 */
const MeuPerfilPage = () => {
  const { t, i18n } = useTranslation();
  const { pathname, hash } = useLocation();
  const { email } = useAuth();
  const idioma = i18n.resolvedLanguage || i18n.language || "pt-BR";
  const [acesso, setAcesso] = useState<Acesso | null>(null);
  const [detalhe, setDetalhe] = useState<Detalhe | null>(null);
  const [troca, setTroca] = useState<Troca | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [espera, setEspera] = useState(false);
  const [novo, setNovo] = useState(false);
  const [perfil, setPerfil] = useState<Perfil | null>(null);
  const [semPerfil, setSemPerfil] = useState(false);
  const [comChave, setComChave] = useState(() => !!email && !!chaveDoAparelho(email));
  const plano = useRef<HTMLElement>(null);
  const vivo = useRef(true);
  const timer = useRef<number>();
  const rodada = useRef(0);

  const carregar = useCallback(async (minha: number): Promise<boolean> => {
    if (!email) return true;
    try {
      const [a, d, tr] = await Promise.all([lerAcesso(email), lerDetalhe(email).catch(() => undefined), lerTroca()]);
      // Resposta atrasada de uma rodada antiga não cobre a mais nova.
      if (!vivo.current || minha !== rodada.current) return true;
      setAcesso(a);
      setTroca(tr);
      if (d !== undefined) setDetalhe(d);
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
    if (!email || !chaveDoAparelho(email)) { setComChave(false); return; }
    setComChave(true); setSemPerfil(false);
    try { const p = await lerPerfil(email); if (vivo.current) setPerfil(p); }
    catch (e) {
      if (!vivo.current) return;
      if (e instanceof FalhaPerfil && e.motivo === "sessao") setComChave(false); else setSemPerfil(true);
    }
  }, [email]);
  useEffect(() => { void abrirPerfil(); }, [abrirPerfil]);

  // Link direto para o plano: desce até ele uma vez, quando tudo o que fica acima já tem altura.
  const irAoPlano = pathname === "/minha-assinatura" || hash === "#plano";
  const pronto = !!acesso && (!comChave || !!perfil || semPerfil);
  useEffect(() => { if (irAoPlano && pronto) plano.current?.scrollIntoView?.({ block: "start" }); }, [irAoPlano, pronto]);

  const data = (iso: string) => new Intl.DateTimeFormat(idioma, { day: "numeric", month: "long", year: "numeric", timeZone: "America/Sao_Paulo" }).format(new Date(iso));
  const dinheiro = (v: number, moeda: string) => new Intl.NumberFormat(idioma, { style: "currency", currency: moeda }).format(v);

  if (!email) return null;
  const of = acesso && troca ? oferta(acesso, detalhe, troca, email) : null;
  const meses = mesesDoPlano(acesso?.plano) ?? detalhe?.meses ?? null;
  const nomeDoPlano = meses && [1, 3, 6, 12].includes(meses) ? t(`assinatura.plano${meses}`) : t("assinatura.planoOutro");
  const cancelada = detalhe?.renova === "nao";

  return (
    <PageShell title={t("perfil.titulo")}>
      <div className="massin">
        {comChave && perfil && <FotoENome key={email} email={email} perfil={perfil} aoMudar={(m) => setPerfil((p) => (p ? { ...p, ...m } : p))} aoPerderSessao={() => setComChave(false)} />}
        {!(comChave && perfil) && (
          <section className="mperfil-topo" aria-label={t("perfil.foto")}>
            <FotoPerfil foto={null} nome={nomeDoEmail(email)} className="mperfil-foto" />
            {comChave && !semPerfil && <p className="massin-aviso" role="status"><Loader2 className="animate-spin" aria-hidden="true" />{t("perfil.carregando")}</p>}
            {comChave && semPerfil && (
              <div className="massin-cartao"><p>{t("perfil.semServidor")}</p><button type="button" className="ed-btn ed-btn-ghost massin-cheio" onClick={() => void abrirPerfil()}>{t("assinatura.tentar")}</button></div>
            )}
          </section>
        )}
        <section aria-labelledby="mperfil-email">
          <h2 id="mperfil-email">{t("perfil.email")}</h2>
          <p className="mperfil-email">{email}</p>
          <p className="massin-dica">{t("perfil.emailAjuda")}</p>
        </section>
        {!comChave && troca?.pronto && <Confirmar email={email} idioma={idioma} aoConfirmar={() => { void abrirPerfil(); void acompanhar(); }} />}
        {troca && !troca.pronto && <p className="massin-aviso">{t("assinatura.semBanco")}</p>}

        <section ref={plano} id="plano" className="mperfil-plano" aria-labelledby="massin-atual">
          <h2 id="massin-atual">{t("perfil.plano")}</h2>
          <div aria-live="polite">
            {novo && <p className="massin-aviso is-ok"><CheckCircle2 aria-hidden="true" />{t("assinatura.pronto")}</p>}
            {espera && !novo && <p className="massin-aviso"><Loader2 className="animate-spin" aria-hidden="true" />{t("assinatura.esperando")}</p>}
          </div>
          {!acesso ? (
            falhou ? (
              <div className="massin-cartao">
                <p>{t("assinatura.semRede")}</p>
                <button type="button" className="ed-btn ed-btn-primary massin-cheio" onClick={() => void acompanhar()}>{t("assinatura.tentar")}</button>
              </div>
            ) : <p className="massin-aviso" role="status"><Loader2 className="animate-spin" aria-hidden="true" />{t("assinatura.carregando")}</p>
          ) : (
            <div className="massin-cartao">
              <p className="massin-plano">{nomeDoPlano}</p>
              <p>{acesso.expiresAt ? t("assinatura.ate", { data: data(acesso.expiresAt) }) : t("assinatura.semFim")}</p>
              {detalhe && acesso.expiresAt && <p>{t(`assinatura.renova_${detalhe.renova}`)}</p>}
            </div>
          )}
        </section>

        {acesso && (
          <>
            {of?.tipo === "planos" && (
              <section aria-labelledby="massin-mudar">
                <h2 id="massin-mudar">{t("assinatura.mudar")}</h2>
                <p className="massin-soma">{t("assinatura.soma")}</p>
                <ul className="massin-planos">
                  {of.lista.map((o) => (
                    <li key={o.meses}>
                      <a href={o.url} target="_blank" rel="noopener noreferrer" onClick={() => { setNovo(false); marcarCheckout(email, acesso); }}>
                        <span className="massin-nome">{t("assinatura.mudarPara", { meses: o.meses })}</span>
                        <span className="massin-preco">{dinheiro(o.valor, o.moeda)}</span>
                        <span className="massin-mes">{t("assinatura.porMes", { valor: dinheiro(o.porMes, o.moeda) })}</span>
                      </a>
                    </li>
                  ))}
                </ul>
                {!cancelada && <p>{t("assinatura.encerra")}</p>}
                <p className="massin-linha">{t(cancelada ? "assinatura.checkoutCancelada" : "assinatura.checkout")}</p>
              </section>
            )}
            {of?.tipo === "maior" && <p>{t("assinatura.maisLongo")}</p>}
            {of?.tipo === "whatsapp" && (
              <section aria-labelledby="massin-mudar">
                <h2 id="massin-mudar">{t("assinatura.mudar")}</h2>
                <p>{t("assinatura.peloWhats")}</p>
                <Whats forte texto={t("assinatura.queroMudar")} mensagem={t("assinatura.mensagem", { email, plano: nomeDoPlano, interpolation: { escapeValue: false } })} />
              </section>
            )}
            {of?.tipo === "confirmar" && !comChave && <p className="massin-dica">{t("perfil.planosDepois")}</p>}
            {of?.tipo !== "whatsapp" && <Whats texto={t("assinatura.ajuda")} />}
          </>
        )}
      </div>
    </PageShell>
  );
};

/** WhatsApp do suporte oficial, com a mensagem pronta quando houver. Só abre a conversa: quem envia é a pessoa. */
const Whats = ({ texto, mensagem, forte }: { texto: string; mensagem?: string; forte?: boolean }) => (
  <a className={`ed-btn ${forte ? "ed-btn-primary" : "ed-btn-ghost"} massin-cheio`} target="_blank" rel="noopener noreferrer"
    href={mensagem ? `${WHATSAPP_PADRAO}?text=${encodeURIComponent(mensagem)}` : WHATSAPP_PADRAO}>{texto}</a>
);

/** Prova de que é a própria pessoa: código de 6 números no e-mail da conta. Uma vez por aparelho. */
function Confirmar({ email, idioma, aoConfirmar }: { email: string; idioma: string; aoConfirmar: () => void }) {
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
    const e = await confirmarCodigo(email, codigo);
    setOcupado(false); setErro(e);
    if (!e) aoConfirmar();
  };

  return (
    <section className="massin-cartao" aria-labelledby="massin-conf">
      <h2 id="massin-conf">{t("assinatura.confirmar")}</h2>
      <p>{t("perfil.confirmar")}</p>
      {!mandado ? (
        <button type="button" className="ed-btn ed-btn-primary massin-cheio" disabled={ocupado} onClick={() => void pedir()}>{t("assinatura.enviarCodigo")}</button>
      ) : (
        <form onSubmit={(e) => void enviar(e)}>
          <p>{t("assinatura.enviado", { email })}</p>
          <label htmlFor="massin-codigo">{t("assinatura.codigo")}</label>
          <input id="massin-codigo" className="massin-codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codigo} aria-describedby={erro ? "massin-erro" : undefined}
            onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6))} />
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

      <div>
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
