import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Flag } from "@/components/flags/Flag";
import { AUTH_KEY } from "@/hooks/use-auth";
import { idiomaLiberado, usePlanoAtual } from "@/i18n/app-languages";
import { fecharLiberarIdioma, marcarCheckoutIdiomaAberto, nomeDoIdioma, useLiberarIdioma } from "@/lib/liberar-idioma";
import { CHECKOUT_TODOS_IDIOMAS, PRECO_IDIOMA, PRECO_TODOS_IDIOMAS, checkoutIdiomaUrl, comEmail } from "@/lib/planos";
import "./LiberarIdiomaDialog.css";

function emailDaConta(): string | null {
  try { return localStorage.getItem(AUTH_KEY); } catch { return null; }
}

/**
 * Janela "Liberar este idioma" (24/12/2026): plano brasileiro, idioma com cadeado. Pagamento único na KawaiPay:
 * o idioma tocado (R$ 29,90) ou o atalho "Todos os 6 idiomas" (R$ 99,90). O checkout abre em outra aba com o
 * e-mail da conta; ao voltar, o login confere o plano de novo e o idioma aparece.
 * Legibilidade do FC: texto ≥ 17 px, alvos ≥ 48 px.
 */
export const LiberarIdiomaDialog = () => {
  const { t, i18n } = useTranslation();
  const pedido = useLiberarIdioma();
  const plano = usePlanoAtual();
  // Comprou e voltou: o login conferiu o plano e o idioma já está liberado — a janela some (sem convite a pagar 2x).
  const code = pedido && !idiomaLiberado(pedido, plano) ? pedido : null;
  useEffect(() => { if (pedido && !code) fecharLiberarIdioma(); }, [pedido, code]);
  const tela = i18n.resolvedLanguage || i18n.language || "pt-BR";
  const umIdioma = code ? checkoutIdiomaUrl(code, emailDaConta()) : null;
  const nome = code ? nomeDoIdioma(code, tela, true) : "";
  const nomeNaFrase = code ? nomeDoIdioma(code, tela) : "";

  return (
    <Dialog open={!!code && !!umIdioma} onOpenChange={(aberta) => { if (!aberta) fecharLiberarIdioma(); }}>
      <DialogContent className="liberar-idioma" data-testid="liberar-idioma">
        {code && umIdioma && (
          <>
            <div className="liberar-idioma__topo">
              <Flag code={code} className="liberar-idioma__bandeira" />
              <DialogTitle className="liberar-idioma__titulo">{t("languages.unlockTitle", { language: nome })}</DialogTitle>
            </div>
            <DialogDescription className="liberar-idioma__texto">{t("languages.unlockBody", { language: nomeNaFrase })}</DialogDescription>

            <a
              className="liberar-idioma__btn liberar-idioma__btn--principal"
              href={umIdioma}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => marcarCheckoutIdiomaAberto()}
            >
              <span>{t("languages.unlockOne", { language: nome })}</span>
              <span className="liberar-idioma__preco">{PRECO_IDIOMA}</span>
            </a>

            <a
              className="liberar-idioma__btn liberar-idioma__btn--todos"
              href={comEmail(CHECKOUT_TODOS_IDIOMAS, emailDaConta())}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => marcarCheckoutIdiomaAberto()}
            >
              <span>
                {t("languages.unlockAll")}
                <small className="liberar-idioma__dica">{t("languages.unlockAllHint")}</small>
              </span>
              <span className="liberar-idioma__preco">{PRECO_TODOS_IDIOMAS}</span>
            </a>

            <p className="liberar-idioma__nota">{t("languages.unlockOneTime")}</p>
            <p className="liberar-idioma__nota">{t("languages.unlockAfter")}</p>

            <button type="button" className="liberar-idioma__btn liberar-idioma__btn--fechar" onClick={fecharLiberarIdioma}>
              {t("languages.unlockLater")}
            </button>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
};
