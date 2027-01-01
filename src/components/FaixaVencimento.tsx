import { useEffect, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CalendarClock, X } from "lucide-react";
import { useAuth } from "@/hooks/use-auth";
import { lerAvisoVencimento, type AvisoVencimento } from "@/lib/minha-assinatura";

const FECHADA = "fc-vencimento-fechado";
/** Plano de 3, 6 ou 12 meses perto do fim (o servidor liga, desliga e decide as etapas). Fechar esconde até a próxima etapa. */
export function FaixaVencimento() {
  const { t, i18n } = useTranslation();
  const { email } = useAuth();
  const { pathname } = useLocation();
  const [aviso, setAviso] = useState<AvisoVencimento | null>(null);
  useEffect(() => {
    let vivo = true;
    setAviso(null);
    if (email) void lerAvisoVencimento(email).then((a) => { if (vivo) setAviso(a); }).catch(() => { /* sem rede: sem faixa */ });
    return () => { vivo = false; };
  }, [email]);
  const marca = aviso ? `${aviso.data}:${aviso.etapa}` : "";
  let fechada = false;
  try { fechada = localStorage.getItem(FECHADA) === marca; } catch { /* modo privado */ }
  if (!aviso || fechada || pathname === "/meu-perfil/planos") return null;
  const data = new Intl.DateTimeFormat(i18n.resolvedLanguage || i18n.language, { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${aviso.data}T12:00:00Z`));
  return (
    <div className="faixa-aviso faixa-vencimento">
      <CalendarClock aria-hidden="true" />
      <span>{t(`assinatura.faixa_${aviso.tipo}`, { count: aviso.dias, data })} <Link to="/meu-perfil/planos">{t("assinatura.faixaVer")}</Link></span>
      <button type="button" aria-label={t("assinatura.faixaFechar")} onClick={() => { try { localStorage.setItem(FECHADA, marca); } catch { /* modo privado */ } setAviso(null); }}><X aria-hidden="true" /></button>
    </div>
  );
}
