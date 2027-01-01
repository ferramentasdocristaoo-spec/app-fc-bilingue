import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Laptop, Smartphone, Tablet } from "lucide-react";
import { nomeDoDispositivo, type Dispositivo } from "@/lib/aparelho";
import "@/pages/MeuPerfil.css";

/** Dia e hora no idioma e no fuso de quem está olhando. */
export const quando = (iso: string, idioma: string) => new Intl.DateTimeFormat(idioma, { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

export function LinhaDispositivo({ d, children, nota }: { d: Dispositivo; children?: ReactNode; nota?: string }) {
  const { t, i18n } = useTranslation();
  const idioma = i18n.resolvedLanguage || i18n.language;
  const Icone = d.tipo === "computador" ? Laptop : d.tipo === "tablet" ? Tablet : Smartphone;
  return (
    <li className={`disp${d.este ? " is-este" : ""}`}>
      <Icone aria-hidden="true" />
      <div>
        <p className="disp-nome">{nomeDoDispositivo(d, t)}</p>
        {d.este && <p className="disp-este">{t("dispositivos.este")}</p>}
        <p className="disp-uso">{nota ?? (d.este ? t("dispositivos.agora") : t("dispositivos.uso", { quando: quando(d.ultimo_uso, idioma) }))}</p>
        {d.temporario && <p className="disp-uso">{t("dispositivos.emprestado")}</p>}
      </div>
      {children}
    </li>
  );
}

/** Botão que pede um segundo toque: ninguém desconecta sem querer. */
export function BotaoCerteza({ texto, certeza, rotulo, ocupado, onSim }: { texto: string; certeza: string; rotulo?: string; ocupado: boolean; onSim: () => void }) {
  const [perguntou, setPerguntou] = useState(false);
  return (
    <button type="button" className={`ed-btn ed-btn-ghost massin-cheio${perguntou ? " is-certeza" : ""}`} disabled={ocupado} aria-label={rotulo ? `${perguntou ? certeza : texto}: ${rotulo}` : undefined}
      onBlur={() => setPerguntou(false)} onClick={() => { if (perguntou) { setPerguntou(false); onSim(); } else setPerguntou(true); }}>
      {perguntou ? certeza : texto}
    </button>
  );
}
