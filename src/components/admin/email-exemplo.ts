// Dados de exemplo para a prévia dos modelos no Admin (24/12/2026): o e-mail real sai com os dados da pessoa.
import type { ConteudoEnvio, IdiomaEmail, Modelo } from "../../../supabase/functions/_shared/email/modelos";
import { formatarData, linkRenovar, resumoPagamento } from "../../../supabase/functions/_shared/email/renovar";

const DIA = 86_400_000;

export function exemploDados(modelo: Modelo, idioma: IdiomaEmail, agora: Date = new Date()): Pick<ConteudoEnvio, "link" | "dados" | "resumo"> {
  const br = idioma === "pt-BR";
  const plano = br ? "br_12m" : "intl_12m";
  const moeda = br ? "BRL" : idioma === "en" || idioma === "es" ? "USD" : "EUR";
  const valor = br ? 159.9 : 108;
  if (modelo === "renovacao" || modelo === "reativada") {
    const ate = new Date(agora.getTime() + 365 * DIA).toISOString();
    return {
      resumo: resumoPagamento({ meses: 12, valor, moeda, pagoEm: agora.toISOString(), validoAte: ate }, idioma),
      dados: { valido_ate: formatarData(ate, idioma) },
    };
  }
  // O real usa a fatura que já está aberta na adquirente (payment_url da KawaiPay) ou, sem ela, o WhatsApp do
  // suporte. Nunca o checkout (abriria uma 2ª assinatura).
  if (modelo === "suspensa" || modelo === "atrasada") return { link: "https://www.asaas.com/i/exemplo0000001" };
  if (modelo === "aviso_exclusao_15" || modelo === "aviso_exclusao_7" || modelo === "aviso_exclusao_1") {
    const falta = modelo === "aviso_exclusao_15" ? 15 : modelo === "aviso_exclusao_7" ? 7 : 1;
    const exclusao = new Date(agora.getTime() + falta * DIA);
    const venceu = new Date(exclusao.getTime() - 30 * DIA);
    return { link: linkRenovar(null, plano, idioma), dados: { valido_ate: formatarData(venceu, idioma), data_exclusao: formatarData(exclusao, idioma) } };
  }
  return {};
}
