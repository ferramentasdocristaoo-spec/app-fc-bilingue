import { useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { RefreshCw, X } from "lucide-react";
import { atualizarAgora, lerEstadoVersao, ouvirVersao } from "@/lib/atualizacao";
import "./AvisoVersao.css";

/** Aviso discreto "Nova versão: atualizar" (só aparece quando recarregar sozinho atrapalharia a pessoa). */
export const AvisoVersao = () => {
  const { t } = useTranslation();
  const { nova, aplicando } = useSyncExternalStore(ouvirVersao, lerEstadoVersao);
  const [fechado, setFechado] = useState(false);
  if (!nova || fechado) return null;
  return (
    <div className="aviso-versao" role="status">
      <button type="button" className="aviso-versao-ir" onClick={atualizarAgora} disabled={aplicando}>
        <RefreshCw aria-hidden="true" className={aplicando ? "animate-spin" : undefined} />
        <span>{t(aplicando ? "update.updating" : "update.available")}</span>
      </button>
      {!aplicando && <button type="button" className="aviso-versao-x" onClick={() => setFechado(true)} aria-label={t("common.close")}><X aria-hidden="true" /></button>}
    </div>
  );
};
