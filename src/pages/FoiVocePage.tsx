import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Loader2 } from "lucide-react";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { PerguntaFoiVoce, RespostaFoiVoce } from "@/components/PerguntaFoiVoce";
import { avisoDoLink, type AvisoDoLink } from "@/lib/aparelho";
import { appLogo } from "@/lib/branding";

/**
 * Link do e-mail ou da notificação (/foi-voce#t=...). Funciona sem estar conectado. Abrir não muda nada: só o toque em um dos
 * botões responde. O token vem depois do # e por isso não chega a servidor nenhum junto com o endereço da página.
 */
const FoiVocePage = () => {
  const { t, i18n } = useTranslation();
  const { hash } = useLocation();
  const navegar = useNavigate();
  const token = /^#t=([0-9a-f]{64})$/.exec(hash)?.[1] ?? "";
  const [aviso, setAviso] = useState<AvisoDoLink | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [vez, setVez] = useState(0);

  useEffect(() => {
    let vivo = true;
    setFalhou(false); setAviso(null);
    if (!token) { setAviso({ status: "vencido" }); return; }
    avisoDoLink(token).then((a) => { if (vivo) setAviso(a); }).catch(() => { if (vivo) setFalhou(true); });
    return () => { vivo = false; };
  }, [token, vez]);

  const responder = async (r: "sim" | "nao") => {
    setOcupado(true); setFalhou(false);
    try { setAviso(await avisoDoLink(token, r)); } catch { setFalhou(true); } finally { setOcupado(false); }
  };

  return (
    <div className="min-h-screen bg-paper px-5 py-10">
      <main className="massin fv-pagina">
        <img src={appLogo(i18n.resolvedLanguage || i18n.language)} alt={t("appName")} className="w-20 h-20 object-contain mx-auto" />
        {!aviso && !falhou && <p className="massin-aviso" role="status"><Loader2 className="animate-spin" aria-hidden="true" />{t("dispositivos.carregando")}</p>}
        {aviso?.status === "aberto" && <PerguntaFoiVoce titulo="h1" aparelho={aviso.aparelho} em={aviso.em} email={aviso.email} ocupado={ocupado} onResposta={(r) => void responder(r)} />}
        {aviso?.status === "respondido" && <RespostaFoiVoce resposta={aviso.resposta} />}
        {aviso?.status === "vencido" && <div className="massin-cartao"><p>{t("dispositivos.vencido")}</p></div>}
        {falhou && <p className="massin-erro" role="alert">{t("dispositivos.erro")}</p>}
        {falhou && !aviso && <button type="button" className="ed-btn ed-btn-primary massin-cheio" onClick={() => setVez((n) => n + 1)}>{t("assinatura.tentar")}</button>}
        {aviso && aviso.status !== "aberto" && <button type="button" className="ed-btn ed-btn-primary massin-cheio" onClick={() => navegar("/meu-perfil/dispositivos", { replace: true })}>{t("dispositivos.verDispositivos")}</button>}
        <LanguageSwitcher className="justify-center" variant="horizontal" />
      </main>
    </div>
  );
};

export default FoiVocePage;
