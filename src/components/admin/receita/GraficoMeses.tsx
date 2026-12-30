import { useState } from "react";
import { dinheiro } from "./receita-util";
import { nomeMes, nomeMesAno, topoRedondo, type Coluna } from "./financeiro-util";

const eixo = (n: number) => (n >= 1000 ? `${(n / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 1 })} mil` : n.toLocaleString("pt-BR", { maximumFractionDigits: 1 }));

/** Recebido (6 meses para trás e o atual) e previsto (o que falta deste mês e 3 para a frente). Toque num mês mostra os valores. */
export function GraficoMeses({ dados, moeda, aprox, atual }: { dados: Coluna[]; moeda: string; aprox: boolean; atual: string }) {
  const [sel, setSel] = useState(atual);
  const topo = topoRedondo(Math.max(...dados.map((d) => d.recebido + d.sozinho + d.depende)));
  const v = (n: number) => `${aprox && n ? "≈ " : ""}${dinheiro(n, moeda)}`.replace(/ /g, "\u00a0");
  const alt = (n: number) => ({ height: `${n > 0 ? Math.max((n / topo) * 100, 1.5) : 0}%` });
  const d = dados.find((x) => x.mes === sel) ?? dados[6];
  const previsto = d.sozinho + d.depende;
  const texto = (x: Coluna) => {
    if (x.semHistorico) return "sem registro (o histórico começou depois)";
    const p = x.sozinho + x.depende;
    if (x.mes < atual) return `recebido ${v(x.recebido)}`;
    if (x.mes === atual) return `recebido ${v(x.recebido)}${p ? `, ainda previsto ${v(p)}` : ""}`;
    return `previsto ${v(p)}`;
  };
  return (
    <figure className="adm-fin-graf">
      <ul className="adm-fin-leg">
        <li><i className="c-rec" />Recebido</li><li><i className="c-soz" />Previsto: renova sozinho</li><li><i className="c-dep" />Previsto: depende do cliente</li>
      </ul>
      <div className="adm-fin-plot">
        <div className="adm-fin-eixo" aria-hidden="true"><span>{eixo(topo)}</span><span>{eixo(topo / 2)}</span><span>0</span></div>
        <div className="adm-fin-cols">
          {dados.map((x) => (
            <button key={x.mes} type="button" className="adm-fin-col" aria-pressed={sel === x.mes} aria-label={`${nomeMesAno(x.mes)}: ${texto(x)}`}
              onClick={() => setSel(x.mes)} onMouseEnter={() => setSel(x.mes)} onFocus={() => setSel(x.mes)}>
              <span className="adm-fin-pilha">
                {x.depende > 0 && <i className="c-dep" style={alt(x.depende)} />}
                {x.sozinho > 0 && <i className="c-soz" style={alt(x.sozinho)} />}
                {x.recebido > 0 && <i className="c-rec" style={alt(x.recebido)} />}
              </span>
              <span className="adm-fin-mes">{nomeMes(x.mes).slice(0, 3)}</span>
            </button>
          ))}
        </div>
      </div>
      <figcaption aria-live="polite">
        <b>{nomeMesAno(d.mes).replace(/^./, (c) => c.toUpperCase())}</b>
        {d.semHistorico ? <span>Sem registro: o histórico começou depois.</span> : <>
          {d.mes <= atual && <span>Recebido: <b>{v(d.recebido)}</b></span>}
          {d.mes >= atual && <span>{d.mes === atual ? "Ainda previsto" : "Previsto"}: <b>{v(previsto)}</b></span>}
          {previsto > 0 && <span>{v(d.sozinho)} renova sozinho · {v(d.depende)} depende do cliente</span>}
        </>}
      </figcaption>
      <details className="adm-fin-det">
        <summary>Ver em tabela</summary>
        <ul className="adm-fin-tab">{dados.map((x) => <li key={x.mes}><span>{nomeMesAno(x.mes)}</span><b>{texto(x)}</b></li>)}</ul>
      </details>
    </figure>
  );
}
