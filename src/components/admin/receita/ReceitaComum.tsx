import type { ReactNode } from "react";
import { Activity, Receipt, TrendingDown, UserRound, Users, Wallet } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Vazio } from "../admin-ui";
import { dataBr, dinheiro, NOME_MOEDA } from "./receita-util";
import { emReais, type Cotacao, type Quantia } from "./financeiro-util";
import { textoDaFalha, type Falha } from "./receita-dados";

export type SubReceita = "receita" | "receita-faturas" | "receita-clientes" | "receita-gastos" | "receita-uso"
  // Endereços antigos que continuam abrindo (dentro de Clientes).
  | "receita-mensalidades" | "receita-inadimplentes" | "receita-cliente";

const CLIENTES = { icon: Users, titulo: "Clientes", lede: "" };
/** `menu` = aparece no menu. Os outros são endereços antigos, que abrem dentro de Clientes. */
export const SUBS: { id: SubReceita; menu?: string; icon: LucideIcon; titulo: string; lede: string }[] = [
  { id: "receita", menu: "Resumo", icon: Wallet, titulo: "Financeiro", lede: "" },
  { id: "receita-faturas", menu: "Faturas", icon: Receipt, titulo: "Faturas", lede: "Todas as cobranças: pagas, em aberto, vencidas, recusadas, reembolsadas e contestadas." },
  { id: "receita-clientes", menu: "Clientes", ...CLIENTES },
  { id: "receita-gastos", menu: "Gastos", icon: TrendingDown, titulo: "Gastos", lede: "" },
  { id: "receita-uso", menu: "Uso", icon: Activity, titulo: "Quem paga e usa", lede: "Quem paga e entra no app, e quem paga mas sumiu (risco de cancelar)." },
  { id: "receita-mensalidades", ...CLIENTES },
  { id: "receita-inadimplentes", ...CLIENTES },
  { id: "receita-cliente", icon: UserRound, titulo: "Ficha do cliente", lede: "Tudo de uma pessoa numa tela só." },
];
/** Item do menu que fica aceso (os endereços antigos acendem Clientes). */
export const menuDe = (s: SubReceita): SubReceita => (SUBS.find((x) => x.id === s)?.menu ? s : "receita-clientes");

/** Menu do Financeiro no topo (celular e tablet; no computador fica na lateral). Os 5 cabem sem rolar para o lado. */
export const SubNav = ({ atual, onIr }: { atual: SubReceita; onIr: (s: SubReceita) => void }) => (
  <nav className="adm-fin-nav" aria-label="Financeiro">
    {SUBS.filter((s) => s.menu).map((s) => (
      <button key={s.id} type="button" aria-current={menuDe(atual) === s.id ? "page" : undefined} onClick={() => onIr(s.id)}>{s.menu}</button>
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

/**
 * Total de várias moedas: em reais (aproximado, com ≈) e, embaixo, cada moeda separada. Sem cotação, só as moedas.
 * Valor sem moeda conhecida nunca entra no total: aparece à parte.
 */
export const Total = ({ lista, cot, classe = "adm-fin-num" }: { lista: Quantia[]; cot: Cotacao | null; classe?: string }) => {
  const conhecidas = lista.filter((x) => x.moeda);
  const semMoeda = lista.filter((x) => !x.moeda);
  const soReal = conhecidas.every((x) => x.moeda === "BRL");
  const total = emReais(conhecidas, cot);
  return (
    <span className="adm-fin-total">
      {total !== null
        ? <b className={classe}>{soReal ? "" : "≈ "}{dinheiro(total, "BRL")}</b>
        : conhecidas.map((x) => <b key={x.moeda} className={classe}>{dinheiro(x.valor, x.moeda)}</b>)}
      {total !== null && !soReal && <small>{conhecidas.map((x) => dinheiro(x.valor, x.moeda).replace(/ /g, "\u00a0")).join(" · ")}</small>}
      {semMoeda.map((x) => <small key="?">e mais {dinheiro(x.valor, null)}, fora do total</small>)}
    </span>
  );
};

export const LinhaCotacao = ({ cot, moedas }: { cot: Cotacao | null | undefined; moedas: (string | null)[] }) => {
  const fora = [...new Set(moedas)].filter((m): m is string => !!m && m !== "BRL");
  if (!fora.length) return null;
  return (
    <p className="adm-rc-nota">
      {cot
        ? <>≈ valor aproximado em reais. Cotação de {dataBr(cot.data)}: {fora.filter((m) => cot.emReais[m]).map((m) => `${dinheiro(1, m)} = ${dinheiro(cot.emReais[m], "BRL")}`).join(" · ")} (Banco Central Europeu).</>
        : cot === undefined ? "Buscando a cotação…" : "Não deu para buscar a cotação agora: os valores aparecem separados por moeda, sem somar."}
    </p>
  );
};

export const AvisoSemSql = ({ children }: { children: ReactNode }) => <p className="adm-fin-aviso" role="status">{children}</p>;
