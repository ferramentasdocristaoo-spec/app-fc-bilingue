import { Component, type ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import i18n from "@/i18n";

/**
 * Rede de segurança: se uma tela não abrir (ex.: o pedaço dela era de uma versão que já saiu do ar), mostra um aviso com
 * "atualizar" em vez de deixar o app em branco.
 */
export class FalhaTela extends Component<{ children: ReactNode }, { falhou: boolean }> {
  state = { falhou: false };
  static getDerivedStateFromError() { return { falhou: true }; }
  componentDidCatch(e: unknown) { console.error("Tela não abriu:", e); }
  render() {
    if (!this.state.falhou) return this.props.children;
    return (
      <div role="alert" className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-background px-6 text-center">
        <p className="max-w-[32ch] text-[1.125rem] leading-relaxed text-foreground">{i18n.t("update.failed")}</p>
        <button type="button" onClick={() => window.location.reload()} className="inline-flex min-h-[52px] items-center gap-2 rounded-2xl bg-foreground px-6 text-[1.0625rem] font-semibold text-background">
          <RefreshCw className="h-5 w-5" aria-hidden="true" />{i18n.t("update.reload")}
        </button>
      </div>
    );
  }
}
