import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { BotaoCerteza, LinhaDispositivo } from "@/components/ListaDispositivos";
import { PerguntaFoiVoce, RespostaFoiVoce } from "@/components/PerguntaFoiVoce";
import { desbloquear, desconectar, lerDispositivos, nomeDoDispositivo, responderAviso, type MeusDispositivos as Dados } from "@/lib/aparelho";

/** Aba Meus dispositivos. Só abre com a chave confirmada (código do e-mail): o servidor nunca lista pelo e-mail. */
export function MeusDispositivos({ email, aoPerderSessao, aoMudar, aoSair }: { email: string; aoPerderSessao: () => void; aoMudar: () => void; aoSair: () => void }) {
  const { t, i18n } = useTranslation();
  const idioma = i18n.resolvedLanguage || i18n.language;
  const [dados, setDados] = useState<Dados | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [feito, setFeito] = useState<string | null>(null);
  const [resposta, setResposta] = useState<"sim" | "nao" | null>(null);
  const vivo = useRef(true);

  const carregar = useCallback(async () => {
    try {
      const d = await lerDispositivos(email);
      if (!vivo.current) return;
      if (!d) { aoPerderSessao(); return; }
      setDados(d); setFalhou(false);
    } catch { if (vivo.current) setFalhou(true); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [email]);
  useEffect(() => { vivo.current = true; void carregar(); return () => { vivo.current = false; }; }, [carregar]);

  const fazer = async (acao: () => Promise<void>, depois: string | null) => {
    setOcupado(true); setFeito(null); setFalhou(false); setResposta(null);
    try { await acao(); if (vivo.current) setFeito(depois); await carregar(); aoMudar(); return true; }
    catch { if (vivo.current) setFalhou(true); return false; }
    finally { if (vivo.current) setOcupado(false); }
  };

  if (!dados) {
    return falhou
      ? <div className="massin-cartao"><p>{t("dispositivos.erro")}</p><button type="button" className="ed-btn ed-btn-primary massin-cheio" onClick={() => { setFalhou(false); void carregar(); }}>{t("assinatura.tentar")}</button></div>
      : <p className="massin-aviso" role="status"><Loader2 className="animate-spin" aria-hidden="true" />{t("dispositivos.carregando")}</p>;
  }
  const grupos = (["celular", "computador"] as const).map((g) => ({ g, lista: dados.aparelhos.filter((a) => a.grupo === g) }));
  const umGrupo = grupos.filter(({ lista }) => lista.length > 0).length === 1;
  const passou = grupos.some(({ g, lista }) => lista.length > dados.max[g]);
  const iphone = dados.aparelhos.some((a) => a.sistema === "iphone" || a.sistema === "ipad");

  return (
    <>
      {dados.avisos.slice(0, 1).map((v) => <PerguntaFoiVoce key={v.id} aparelho={v.aparelho} em={v.em} ocupado={ocupado}
        onResposta={(r) => void fazer(() => responderAviso(email, v.id, r), null).then((ok) => { if (ok) setResposta(r); })} />)}
      {resposta && <RespostaFoiVoce resposta={resposta} />}
      <div role="status" className={feito ? "massin-aviso is-ok" : "sr-only"}>{feito}</div>
      {falhou && <p className="massin-erro" role="alert">{t("dispositivos.erro")}</p>}
      <p>{t("dispositivos.resumo", { celular: dados.max.celular, computador: dados.max.computador, count: dados.max.computador })}</p>
      {passou && <p className="massin-soma">{t("dispositivos.excedente")}</p>}
      {grupos.filter(({ lista }) => lista.length > 0).map(({ g, lista }) => (
        <section key={g} className={`disp-grupo${umGrupo ? " is-unico" : ""}`} aria-labelledby={`disp-${g}`}>
          <div className="disp-titulo"><h2 id={`disp-${g}`}>{t(g === "celular" ? "dispositivos.celulares" : "dispositivos.computadores")}</h2><span>{t("dispositivos.conta", { n: lista.length, max: dados.max[g] })}</span></div>
          <ul className="disp-lista">
            {lista.map((d) => (
              <LinhaDispositivo key={d.id} d={d}>
                <BotaoCerteza texto={t("dispositivos.desconectar")} certeza={t("dispositivos.certeza")} rotulo={nomeDoDispositivo(d, t)} ocupado={ocupado}
                  onSim={() => { if (d.este) aoSair(); else void fazer(() => desconectar(email, d.id), t("dispositivos.saiu")); }} />
              </LinhaDispositivo>
            ))}
          </ul>
        </section>
      ))}
      <p className="massin-dica">{t("dispositivos.regraUso", { dias: dados.dias_computador })}</p>
      {dados.aparelhos.length > 1 && <BotaoCerteza texto={t("dispositivos.outros")} certeza={t("dispositivos.outrosCerteza")} ocupado={ocupado} onSim={() => void fazer(() => desconectar(email, null), t("dispositivos.saiu"))} />}
      {iphone && <p className="massin-dica">{t("dispositivos.iphone")}</p>}
      {dados.bloqueados.length > 0 && (
        <section aria-labelledby="disp-bloq">
          <h2 id="disp-bloq">{t("dispositivos.bloqueados")}</h2>
          <ul className="disp-lista">
            {dados.bloqueados.map((d) => (
              <LinhaDispositivo key={d.id} d={d} nota={t("dispositivos.bloqueadoEm", { data: new Intl.DateTimeFormat(idioma, { day: "numeric", month: "long" }).format(new Date(d.bloqueado_em!)) })}>
                <button type="button" className="ed-btn ed-btn-ghost massin-cheio" disabled={ocupado} aria-label={`${t("dispositivos.desbloquear")}: ${nomeDoDispositivo(d, t)}`}
                  onClick={() => void fazer(() => desbloquear(email, d.id), t("dispositivos.desbloqueado"))}>{t("dispositivos.desbloquear")}</button>
              </LinhaDispositivo>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
