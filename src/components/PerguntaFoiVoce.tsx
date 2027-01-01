import { useTranslation } from "react-i18next";
import { nomeDoDispositivo, type Dispositivo } from "@/lib/aparelho";
import { quando } from "@/components/ListaDispositivos";
import "@/pages/MeuPerfil.css";

/** "Foi você que entrou?": a mesma pergunta dentro do app e na página do link. */
export function PerguntaFoiVoce({ aparelho, em, email, ocupado, titulo: T = "h2", onResposta }: {
  aparelho: Dispositivo; em: string; email?: string; ocupado: boolean; titulo?: "h1" | "h2"; onResposta: (r: "sim" | "nao") => void;
}) {
  const { t, i18n } = useTranslation();
  return (
    <section className="massin-cartao fv" aria-labelledby="fv-titulo">
      <T id="fv-titulo">{t("dispositivos.foiVoce")}</T>
      <p>{t("dispositivos.novo")}</p>
      <p className="fv-nome">{nomeDoDispositivo(aparelho, t)}</p>
      <p>{t("dispositivos.entrouEm", { quando: quando(em, i18n.resolvedLanguage || i18n.language) })}</p>
      {email && <p className="massin-dica">{t("dispositivos.contaDe", { email })}</p>}
      <div className="fv-botoes">
        <button type="button" className="ed-btn ed-btn-primary massin-cheio" disabled={ocupado} onClick={() => onResposta("sim")}>{t("dispositivos.sim")}</button>
        <button type="button" className="ed-btn ed-btn-ghost massin-cheio fv-nao" disabled={ocupado} onClick={() => onResposta("nao")}>{t("dispositivos.nao")}</button>
      </div>
      <p className="massin-dica">{t("dispositivos.naoExplica")}</p>
    </section>
  );
}

/** O que acontece depois da resposta. */
export function RespostaFoiVoce({ resposta }: { resposta: "sim" | "nao" }) {
  const { t } = useTranslation();
  return (
    <div className="massin-cartao" role="status">
      <p className="fv-nome">{t(resposta === "sim" ? "dispositivos.respSim" : "dispositivos.respNao")}</p>
      {resposta === "nao" && <><p>{t("dispositivos.senhaEmail")}</p><p className="massin-dica">{t("dispositivos.engano")}</p></>}
    </div>
  );
}
