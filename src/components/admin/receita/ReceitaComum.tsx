import type { ReactNode } from "react";
import { Activity, CalendarClock, Receipt, TriangleAlert, UserRound, Wallet } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Vazio } from "../admin-ui";
import { dinheiro, NOME_MOEDA } from "./receita-util";
import { textoDaFalha, type Falha } from "./receita-dados";

export type SubReceita = "receita" | "receita-faturas" | "receita-mensalidades" | "receita-inadimplentes" | "receita-uso" | "receita-cliente";

export const SUBS: { id: SubReceita; label: string; icon: LucideIcon; titulo: string; lede: string }[] = [
  { id: "receita", label: "Resumo", icon: Wallet, titulo: "Receita", lede: "" },
  { id: "receita-faturas", label: "Faturas", icon: Receipt, titulo: "Faturas", lede: "Todas as cobranças: pagas, em aberto, vencidas, recusadas, reembolsadas e contestadas." },
  { id: "receita-mensalidades", label: "Mensalidades", icon: CalendarClock, titulo: "Mensalidades", lede: "Cada assinante, quanto paga e quando é a próxima cobrança." },
  { id: "receita-inadimplentes", label: "Inadimplentes", icon: TriangleAlert, titulo: "Inadimplentes", lede: "Quem está com o pagamento atrasado, quanto deve e um texto pronto para cobrar. Nada é enviado sozinho." },
  { id: "receita-uso", label: "Uso do app", icon: Activity, titulo: "Quem paga e usa", lede: "Quem paga e entra no app, e quem paga mas sumiu (risco de cancelar)." },
  { id: "receita-cliente", label: "Ficha do cliente", icon: UserRound, titulo: "Ficha do cliente", lede: "Tudo de uma pessoa numa tela só." },
];

/** Sub-opções no topo (celular e tablet; no computador elas ficam na lateral). */
export const SubNav = ({ atual, onIr }: { atual: SubReceita; onIr: (s: SubReceita) => void }) => (
  <nav className="adm-rc-sub overflow-x-auto" aria-label="Receita">
    {SUBS.map((s) => (
      <button key={s.id} type="button" className="adm-chip" aria-current={atual === s.id ? "page" : undefined} onClick={() => onIr(s.id)}>
        <s.icon aria-hidden="true" />{s.label}
      </button>
    ))}
  </nav>
);

export const Pill = ({ tom, children }: { tom: "ok" | "warn" | "bad" | ""; children: ReactNode }) => (
  <span className={`adm-pill${tom ? ` adm-pill-${tom}` : ""}`}>{children}</span>
);

/** Valor em cada moeda, um embaixo do outro (o real em destaque). Nunca soma moedas. */
export const Valores = ({ lista, grande }: { lista: { moeda: string | null; valor: number }[]; grande?: boolean }) => {
  if (!lista.length) return <span className={grande ? "adm-kpi-value" : "adm-rc-val"}>R$ 0,00</span>;
  const [primeiro, ...resto] = lista;
  return (
    <span className="adm-rc-vals">
      <span className={grande ? "adm-kpi-value" : "adm-rc-val"} title={primeiro.moeda ? NOME_MOEDA[primeiro.moeda] : "moeda não identificada"}>{dinheiro(primeiro.valor, primeiro.moeda)}</span>
      {resto.map((x) => <span key={x.moeda ?? "?"} className="adm-rc-val2">{dinheiro(x.valor, x.moeda)}</span>)}
    </span>
  );
};

export const ErroCartao = ({ falha, onTentar }: { falha: Falha; onTentar: () => void }) => (
  <div className="adm-card">
    <Vazio tipo="erro" titulo={falha === "sem_sql" ? "Setor Receita ainda não publicado" : "Não deu para carregar"} texto={textoDaFalha(falha)}
      acao={falha === "acesso" ? undefined : <button type="button" className="adm-chip" onClick={onTentar}>Tentar de novo</button>} />
  </div>
);

export const AvisoBruto = () => (
  <p className="adm-rc-nota">Valores <b>brutos</b> (o que o cliente pagou). A KawaiPay não informa a taxa da adquirente, então nada foi descontado. Moedas diferentes nunca são somadas.</p>
);
