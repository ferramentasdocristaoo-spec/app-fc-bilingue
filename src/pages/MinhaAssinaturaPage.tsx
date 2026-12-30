import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { CheckCircle2, Loader2 } from "lucide-react";
import PageShell from "@/components/PageShell";
import { useAuth } from "@/hooks/use-auth";
import { WHATSAPP_PADRAO } from "../../supabase/functions/_shared/email/modelos";
import { mesesDoPlano } from "../../supabase/functions/_shared/email/renovar";
import {
  checkoutAberto, confirmarCodigo, lerAcesso, lerDetalhe, limparCheckout, marcarCheckout, mudou, opcoes, pedirCodigo,
  type Acesso, type Detalhe, type ErroCodigo,
} from "@/lib/minha-assinatura";
import "./MinhaAssinatura.css";

/** Depois de voltar do checkout, pergunta de novo a cada 5 s por até 3 min (o aviso do pagamento leva alguns segundos). */
const INTERVALO_MS = 5_000;
const VEZES = 36;

/** Plano atual, validade, se renova sozinho e a mudança para um plano mais longo (checkout do KawaiPay). */
const MinhaAssinaturaPage = () => {
  const { t, i18n } = useTranslation();
  const { email } = useAuth();
  const idioma = i18n.resolvedLanguage || i18n.language || "pt-BR";
  const [acesso, setAcesso] = useState<Acesso | null>(null);
  const [detalhe, setDetalhe] = useState<Detalhe | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [espera, setEspera] = useState(false);
  const [novo, setNovo] = useState(false);
  const vivo = useRef(true);
  const timer = useRef<number>();
  const rodada = useRef(0);

  const carregar = useCallback(async (minha: number): Promise<boolean> => {
    if (!email) return true;
    try {
      const [a, d] = await Promise.all([lerAcesso(email), lerDetalhe(email).catch(() => undefined)]);
      // Resposta atrasada de uma rodada antiga não cobre a mais nova.
      if (!vivo.current || minha !== rodada.current) return true;
      setAcesso(a);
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

  const data = (iso: string) => new Intl.DateTimeFormat(idioma, { day: "numeric", month: "long", year: "numeric", timeZone: "America/Sao_Paulo" }).format(new Date(iso));
  const dinheiro = (v: number, moeda: string) => new Intl.NumberFormat(idioma, { style: "currency", currency: moeda }).format(v);

  if (!email) return null;
  const lista = acesso ? opcoes(acesso, detalhe, email) : null;
  const meses = mesesDoPlano(acesso?.plano);
  const ajuda = <a className="ed-btn ed-btn-ghost massin-cheio" href={WHATSAPP_PADRAO} target="_blank" rel="noopener noreferrer">{t("assinatura.ajuda")}</a>;

  return (
    <PageShell title={t("assinatura.titulo")}>
      <div className="massin">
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
          <>
            <section className="massin-cartao" aria-labelledby="massin-atual">
              <h2 id="massin-atual">{t("assinatura.atual")}</h2>
              <p className="massin-plano">{meses ? t(`assinatura.plano${meses}`) : t("assinatura.planoOutro")}</p>
              <p>{acesso.expiresAt ? t("assinatura.ate", { data: data(acesso.expiresAt) }) : t("assinatura.semFim")}</p>
              {detalhe && acesso.expiresAt && <p>{t(`assinatura.renova_${detalhe.renova}`)}</p>}
            </section>

            {lista && lista.length > 0 && (
              <section aria-labelledby="massin-mudar">
                <h2 id="massin-mudar">{t("assinatura.mudar")}</h2>
                <p className="massin-soma">{t("assinatura.soma")}</p>
                <ul className="massin-planos">
                  {lista.map((o) => (
                    <li key={o.meses}>
                      <a href={o.url} target="_blank" rel="noopener noreferrer" onClick={() => { setNovo(false); marcarCheckout(email, acesso); }}>
                        <span className="massin-nome">{t("assinatura.mudarPara", { meses: o.meses })}</span>
                        <span className="massin-preco">{dinheiro(o.valor, o.moeda)}</span>
                        <span className="massin-mes">{t("assinatura.porMes", { valor: dinheiro(o.porMes, o.moeda) })}</span>
                      </a>
                    </li>
                  ))}
                </ul>
                <p>{t("assinatura.checkout")}</p>
              </section>
            )}
            {acesso.expiresAt && lista?.length === 0 && <p>{t("assinatura.maisLongo")}</p>}
            {detalhe && lista === null && <p>{t("assinatura.semProduto")}</p>}
            {/* Fora do Brasil a lista só aparece depois disto; no Brasil, fica depois dos planos. */}
            {acesso.expiresAt && !detalhe && <Confirmar email={email} idioma={idioma} precisa={lista === null} aoConfirmar={() => void acompanhar()} />}
            {ajuda}
          </>
        )}
      </div>
    </PageShell>
  );
};

/** Prova de que é a própria pessoa: código de 6 números no e-mail da conta. Uma vez por aparelho. */
function Confirmar({ email, idioma, precisa, aoConfirmar }: { email: string; idioma: string; precisa: boolean; aoConfirmar: () => void }) {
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
      <p>{t(precisa ? "assinatura.confirmarPlanos" : "assinatura.confirmarRenova")}</p>
      {!mandado ? (
        <button type="button" className="ed-btn ed-btn-ghost massin-cheio" disabled={ocupado} onClick={() => void pedir()}>{t("assinatura.enviarCodigo")}</button>
      ) : (
        <form onSubmit={(e) => void enviar(e)}>
          <p>{t("assinatura.enviado", { email })}</p>
          <label htmlFor="massin-codigo">{t("assinatura.codigo")}</label>
          <input id="massin-codigo" inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={codigo} aria-describedby={erro ? "massin-erro" : undefined}
            onChange={(e) => setCodigo(e.target.value.replace(/\D/g, "").slice(0, 6))} />
          <button type="submit" className="ed-btn ed-btn-primary massin-cheio" disabled={ocupado || codigo.length !== 6}>{t("assinatura.confirmarBotao")}</button>
          <button type="button" className="ed-btn ed-btn-ghost massin-cheio" disabled={ocupado} onClick={() => void pedir()}>{t("assinatura.outroCodigo")}</button>
        </form>
      )}
      {erro && <p id="massin-erro" className="massin-erro" role="alert">{t(`assinatura.erro_${erro}`)}</p>}
    </section>
  );
}

export default MinhaAssinaturaPage;
