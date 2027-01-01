import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

/** Dono (01/01/2027): 1 min 30 s com a bolinha rodando antes de poder pedir outro código. O código segue valendo 15 min. */
export const ESPERA_REENVIO_MS = 90_000;
const VOLTA = 2 * Math.PI * 20;

/** `ate` é a hora em que libera: a conta continua certa se a pessoa sair para ler o e-mail e voltar. */
export function Reenviar({ ate, ocupado, aoReenviar }: { ate: number; ocupado: boolean; aoReenviar: () => void }) {
  const { t } = useTranslation();
  const [agora, setAgora] = useState(() => Date.now());
  useEffect(() => {
    setAgora(Date.now());
    if (ate <= Date.now()) return;
    const atualizar = () => { setAgora(Date.now()); if (Date.now() >= ate) clearInterval(relogio); };
    const relogio = setInterval(atualizar, 250);
    document.addEventListener("visibilitychange", atualizar);
    return () => { clearInterval(relogio); document.removeEventListener("visibilitychange", atualizar); };
  }, [ate]);

  const falta = Math.min(ESPERA_REENVIO_MS, Math.max(0, ate - agora));
  if (falta === 0) return <button type="button" disabled={ocupado} onClick={aoReenviar}>{t("login.reenviar")}</button>;
  const s = Math.ceil(falta / 1000);
  return (
    <div className="entrada-espera" role="timer" aria-live="off">
      <span className="entrada-bolinha">
        <svg viewBox="0 0 48 48" aria-hidden="true">
          <circle cx="24" cy="24" r="20" /><circle cx="24" cy="24" r="20" strokeDasharray={VOLTA} strokeDashoffset={VOLTA * (1 - falta / ESPERA_REENVIO_MS)} />
        </svg>
        <b>{Math.floor(s / 60)}:{String(s % 60).padStart(2, "0")}</b>
      </span>
      <span>{t("login.reenviarEm")}</span>
    </div>
  );
}
