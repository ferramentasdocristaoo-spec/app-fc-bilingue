import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight, Plus, RefreshCw } from "lucide-react";
import { Esqueleto, Vazio, fmt } from "../admin-ui";
import { AvisoSemSql, ErroCartao, LinhaCotacao, Pill, Total, type SubReceita } from "./ReceitaComum";
import { lerAssinantes, lerCotacao, lerDuplicadas, lerFinanceiro, lerResumo, type Creds, type Falha } from "./receita-dados";
import { dataBr, diasDesde, dinheiro, fraseDoDia, nomeForma, quantoDeve, type Assinante, type Resumo } from "./receita-util";
import {
  colunas, emReais, emRisco, entradasDoMes, gastosDoMes, menos, mesDe, mesesDoResumo, nomeMes, preverCobrancas, quantias, quantiasEmRisco, somarMesesAoMes,
  type Cotacao, type Duplicada, type Financeiro, type Previsto, type Quantia,
} from "./financeiro-util";
import { GraficoMeses } from "./GraficoMeses";
import { ResumoDetalhes } from "./ResumoDetalhes";
import { falhaDe, Pessoa } from "./ReceitaListas";

interface Props { creds: Creds; onUnauthorized: () => void; abrirCliente: (e: string) => void; onIr: (s: SubReceita) => void }
type Dados = { r: Resumo; lista: Assinante[]; f: Financeiro | null; dup: Duplicada[] | null };
/** undefined = ainda buscando. */
type Cot = Cotacao | null | undefined;

const plural = (n: number, um: string, varios: string) => `${fmt(n)} ${n === 1 ? um : varios}`;
const periodo = (m: number) => (m === 1 ? "mensal" : `${m} meses`);
const maiuscula = (s: string) => s.replace(/^./, (c) => c.toUpperCase());

/** Tela principal: este mês, mês que vem, próximos meses e quem precisa de atenção (nesta ordem). */
export function FinanceiroView({ creds, onUnauthorized, abrirCliente, onIr }: Props) {
  const [d, setD] = useState<Dados | null>(null);
  const [cot, setCot] = useState<Cot>(undefined);
  const [falha, setFalha] = useState<Falha | null>(null);
  const [tentativa, setTentativa] = useState(0);
  const [mais, setMais] = useState(false);

  useEffect(() => {
    let vivo = true;
    setFalha(null);
    // À parte: cotação lenta não segura a tela.
    void lerCotacao().then((c) => { if (vivo) setCot(c); });
    // A primeira leitura troca a senha pela chave temporária; as outras aproveitam a mesma.
    Promise.all([lerResumo(creds), lerAssinantes(creds, tentativa > 0), lerFinanceiro(creds), lerDuplicadas(creds)])
      .then(([r, lista, f, dup]) => { if (vivo) setD({ r, lista, f, dup }); })
      .catch((e) => { if (vivo) setFalha(falhaDe(e, onUnauthorized)); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tentativa]);

  return (
    <div className="adm-fin">
      <header className="adm-head"><h1 className="adm-h1">Financeiro</h1></header>
      {falha ? <ErroCartao falha={falha} onTentar={() => setTentativa((n) => n + 1)} />
        : !d ? <div className="adm-card"><Esqueleto linhas={6} altura={26} label="Carregando o Financeiro" /></div>
          : !d.r.tem_dados && !d.f?.gastos.length ? <div className="adm-card"><Vazio titulo="Ainda não há dados de pagamento" texto="Os pagamentos aparecem aqui quando a KawaiPay avisar a primeira venda. Nenhum número desta tela é inventado." /></div>
            : <>
              <Corpo d={d} cotacao={cot} abrirCliente={abrirCliente} onIr={onIr} />
              <details className="adm-fin-mais" onToggle={(e) => setMais(e.currentTarget.open)}>
                <summary>Mais números<small>Por dia, por plano, por produto, novas e canceladas</small><ChevronDown aria-hidden="true" /></summary>
                {mais && <ResumoDetalhes r={d.r} onIr={onIr} />}
              </details>
              <button type="button" className="adm-chip adm-fin-chip" onClick={() => setTentativa((n) => n + 1)}><RefreshCw aria-hidden="true" />Atualizar números</button>
            </>}
    </div>
  );
}

function Corpo({ d, cotacao, abrirCliente, onIr }: { d: Dados; cotacao: Cot; abrirCliente: (e: string) => void; onIr: (s: SubReceita) => void }) {
  const { r, lista, f } = d;
  const cot = cotacao ?? null;
  const hoje = r.hoje;
  const mes = mesDe(hoje);
  const proximo = somarMesesAoMes(mes, 1);
  const c = useMemo(() => {
    const meses = f?.meses ?? mesesDoResumo(r);
    const previsto = preverCobrancas(lista, f?.assinaturas ?? [], hoje, somarMesesAoMes(mes, 3));
    const doProximo = previsto.filter((p) => mesDe(p.dia) === proximo);
    const ent = entradasDoMes(meses, mes);
    const gastos = f ? gastosDoMes(f, mes) : null;
    const fixos = f ? quantias(gastosDoMes({ ...f, anuncios: [], ia: [] }, proximo).lancados.filter((g) => g.todo_mes)) : [];
    return { meses, previsto, doProximo, ent, gastos, fixos, risco: emRisco(lista) };
  }, [f, r, lista, hoje, mes, proximo]);

  const { ent, gastos } = c;
  const temGasto = !!gastos?.total.length;
  const sobrou = menos(ent.entrou, gastos?.total ?? []);
  const total = quantias(c.doProximo);
  const sozinhos = c.doProximo.filter((p) => p.sozinho);
  const dependem = c.doProximo.filter((p) => !p.sozinho);
  const frase = fraseDoDia(r);
  const semAviso = (diasDesde(r.ultimo_aviso) ?? 99) >= 3;

  // Gráfico: tudo em reais quando há cotação; sem ela, um gráfico por moeda (nunca somar moedas diferentes).
  const moedas = [...new Set([...c.meses.map((m) => m.moeda), ...c.previsto.map((p) => p.moeda)])].filter((m): m is string => !!m);
  const junto = moedas.every((m) => m === "BRL") || !!cot;
  const graficos = junto
    ? [{ moeda: "BRL", valor: (l: Quantia[]) => emReais(l.filter((x) => x.moeda), cot) ?? 0 }]
    : moedas.map((m) => ({ moeda: m, valor: (l: Quantia[]) => l.find((x) => x.moeda === m)?.valor ?? 0 }));

  return (
    <>
      {!f && <AvisoSemSql>Falta uma etapa no banco (o SQL do Financeiro). Até lá, os gastos não podem ser lançados e o gráfico só mostra este mês e o passado. O resto já vale.</AvisoSemSql>}
      {r.tem_dados && semAviso && <AvisoSemSql>{frase.texto}</AvisoSemSql>}

      <section className="adm-card adm-fin-card" aria-labelledby="fin-mes">
        <h2 id="fin-mes">Este mês <span>{nomeMes(mes)}</span></h2>
        <dl className="adm-fin-tres">
          <div><dt>Entrou</dt><dd><Total lista={ent.entrou} cot={cot} />
            {ent.devolvido.length > 0 && <small>já sem {ent.devolvido.map((x) => dinheiro(x.valor, x.moeda)).join(" · ")} de reembolso ou contestação</small>}</dd></div>
          <div><dt>Gastou</dt><dd>{temGasto ? <Total lista={gastos!.total} cot={cot} /> : <span className="adm-fin-nada">{f ? "nada lançado" : "—"}</span>}
            {gastos?.iaConta && <small>inclui {dinheiro(gastos.iaUsd, "USD")} de IA (estimativa)</small>}</dd></div>
          <div className="adm-fin-sobra"><dt>Sobrou</dt><dd><Total lista={sobrou} cot={cot} classe="adm-fin-num adm-fin-hero" />
            {!temGasto && <small>sem descontar gastos: nenhum foi lançado</small>}</dd></div>
        </dl>
        {f && <button type="button" className="adm-btn adm-fin-cheio" onClick={() => onIr("receita-gastos")}><Plus aria-hidden="true" />{temGasto ? "Ver e lançar gastos" : "Lançar gasto"}</button>}
        <LinhaCotacao cot={cotacao} moedas={[...ent.recebido, ...(gastos?.total ?? []), ...total].map((x) => x.moeda)} />
        {gastos?.anuncioDobrado && <p className="adm-rc-nota"><b>Confira o anúncio:</b> há gasto lançado à mão e também o automático neste mês. Pode estar contado duas vezes.</p>}
        <p className="adm-rc-nota">Valores antes da taxa da adquirente, que a KawaiPay não informa. Lance a taxa em Gastos quando souber.</p>
      </section>

      <section className="adm-card adm-fin-card" aria-labelledby="fin-prox">
        <h2 id="fin-prox">Mês que vem <span>{nomeMes(proximo)}</span></h2>
        <p className="adm-fin-deve">Deve entrar</p>
        <Total lista={total} cot={cot} classe="adm-fin-num adm-fin-hero" />
        <p className="adm-rc-nota">É o que já está contratado. Venda nova não entra nesta conta.</p>
        <div className="adm-fin-grupos">
        <Grupo cor="c-soz" titulo="Renova sozinho" dica="Assinatura no cartão, cobrada sem o cliente fazer nada." itens={sozinhos} cot={cot} abrirCliente={abrirCliente} />
        <Grupo cor="c-dep" titulo="Depende de o cliente renovar" dica="Pix e outras formas: o plano vence e a pessoa precisa pagar de novo." itens={dependem} cot={cot} abrirCliente={abrirCliente} />
        {c.risco.length > 0 && (
          <Dobra titulo="Em risco" sub={`${plural(c.risco.length, "pessoa atrasada ou suspensa", "pessoas atrasadas ou suspensas")}. Fora da conta acima.`} valor={<Total lista={quantiasEmRisco(c.risco)} cot={cot} classe="adm-fin-val" />} risco>
            {c.risco.map((a) => { const q = quantoDeve(a); return (
              <Linha key={a.email} a={a} abrir={abrirCliente} valor={q.valor != null ? dinheiro(q.valor, q.moeda) : "—"} sub={a.dias_atraso != null ? `${plural(a.dias_atraso, "dia", "dias")} de atraso` : "atrasado"} />
            ); })}
          </Dobra>
        )}
        </div>
        {c.fixos.length > 0 && (
          <div className="adm-fin-fixos"><span>Gastos de todo mês já lançados</span><Total lista={c.fixos} cot={cot} classe="adm-fin-val" /></div>
        )}
      </section>

      <section className="adm-card adm-fin-card" aria-labelledby="fin-graf">
        <h2 id="fin-graf">Próximos meses</h2>
        <p className="adm-rc-nota">{junto && moedas.some((m) => m !== "BRL") ? "Tudo em reais, pela cotação de hoje. " : ""}Toque num mês para ver os valores.</p>
        {graficos.map((g) => (
          <div key={g.moeda}>
            {!junto && <h3 className="adm-fin-moeda">Em {g.moeda}</h3>}
            <GraficoMeses dados={colunas(c.meses, c.previsto, hoje, f ? r.historico_desde : `${somarMesesAoMes(mes, -1)}-01T12:00:00Z`, g.valor)} moeda={g.moeda} aprox={junto && moedas.some((m) => m !== "BRL")} atual={mes} />
          </div>
        ))}
      </section>

      <Atencao d={d} abrirCliente={abrirCliente} onIr={onIr} />
    </>
  );
}

function Dobra({ titulo, sub, valor, cor, risco, children }: { titulo: string; sub: string; valor: ReactNode; cor?: string; risco?: boolean; children: ReactNode }) {
  return (
    <details className={`adm-fin-dobra${risco ? " is-risco" : ""}`}>
      <summary>
        <span className="adm-fin-dt">{cor && <i className={cor} aria-hidden="true" />}{titulo}<ChevronDown aria-hidden="true" /></span>
        {valor}
        <small>{sub}</small>
      </summary>
      <ul className="adm-fin-lista">{children}</ul>
    </details>
  );
}

function Linha({ a, abrir, valor, sub, tag }: { a: { email: string; nome: string | null }; abrir: (e: string) => void; valor: string; sub: string; tag?: ReactNode }) {
  return <li><Pessoa a={{ email: a.nome || a.email, nome: null }} onAbrir={() => abrir(a.email)} /><span className="adm-fin-ld"><b>{valor}</b><small>{sub}</small>{tag}</span></li>;
}

function Grupo({ titulo, dica, itens, cot, cor, abrirCliente }: { titulo: string; dica: string; itens: Previsto[]; cot: Cotacao | null; cor: string; abrirCliente: (e: string) => void }) {
  const pessoas = new Set(itens.map((i) => i.email)).size;
  if (!itens.length) return <div className="adm-fin-dobra is-vazia"><span className="adm-fin-dt"><i className={cor} aria-hidden="true" />{titulo}</span><b className="adm-fin-val">ninguém</b><small>{dica}</small></div>;
  return (
    <Dobra titulo={titulo} cor={cor} sub={`${plural(pessoas, "pessoa", "pessoas")}. ${dica}`} valor={<Total lista={quantias(itens)} cot={cot} classe="adm-fin-val" />}>
      {itens.map((p) => <Linha key={`${p.email}-${p.dia}`} a={p} abrir={abrirCliente} valor={dinheiro(p.valor, p.moeda)} sub={`${dataBr(p.dia).slice(0, 5)} · ${periodo(p.meses)} · ${nomeForma(p.forma)}`} />)}
    </Dobra>
  );
}

const PRIMEIROS = 5;
function Atencao({ d: { lista, f, dup }, abrirCliente, onIr }: { d: Dados; abrirCliente: (e: string) => void; onIr: (s: SubReceita) => void }) {
  const vencem = lista.filter((a) => a.situacao === "vence_logo" && a.origem_acesso === "pago").sort((x, y) => String(x.expires_at).localeCompare(String(y.expires_at)));
  const atrasados = emRisco(lista).sort((x, y) => (y.dias_atraso ?? 0) - (x.dias_atraso ?? 0));
  const recusadas = f?.recusadas ?? [];
  const bloco = (titulo: string, n: number, linhas: ReactNode[], nenhum: string, ir: SubReceita) => (
    <div className="adm-fin-at">
      <h3>{titulo} <span>{fmt(n)}</span></h3>
      {n === 0 ? <p className="adm-rc-nota">{nenhum}</p> : <ul className="adm-fin-lista">{linhas.slice(0, PRIMEIROS)}</ul>}
      {n > PRIMEIROS && <button type="button" className="adm-chip adm-fin-chip" onClick={() => onIr(ir)}>Ver todos ({fmt(n)})<ChevronRight aria-hidden="true" /></button>}
    </div>
  );
  return (
    <section className="adm-card adm-fin-card" aria-labelledby="fin-at">
      <h2 id="fin-at">Quem precisa de atenção</h2>
      <div className="adm-fin-ats">
        {dup && dup.length > 0 && (
          <div className="adm-fin-at">
            <h3>Duas assinaturas <span>{fmt(dup.length)}</span></h3>
            <p className="adm-rc-nota"><b>Cancele a antiga no KawaiPay</b>, senão a pessoa paga as duas.</p>
            <ul className="adm-fin-lista">
              {dup.map((x) => { const a = x.assinaturas[0]; return (
                <Linha key={x.email} a={x} abrir={abrirCliente} valor={a.valor != null ? dinheiro(a.valor, a.moeda) : "—"}
                  sub={`antiga: ${a.meses ? periodo(a.meses) : "plano"} de ${dataBr(a.desde).slice(0, 5)}${a.pedido ? ` · pedido ${a.pedido}` : ""}`} tag={<Pill tom="bad">cancele a antiga no KawaiPay</Pill>} />
              ); })}
            </ul>
          </div>
        )}
        {dup === null && <p className="adm-rc-nota">Ainda não dá para ver quem está com duas assinaturas: falta uma etapa no banco (o SQL de Minha assinatura) ou a conferência falhou.</p>}
        {bloco("Vencem em 7 dias", vencem.length, vencem.map((a) => <Linha key={a.email} a={a} abrir={abrirCliente} valor={a.ultimo_valor != null ? dinheiro(a.ultimo_valor, a.ultima_moeda) : "—"} sub={`${dataBr(a.expires_at).slice(0, 5)} · ${nomeForma(a.ultima_forma)}`} />), "Ninguém vence nos próximos 7 dias.", "receita-clientes")}
        {bloco("Atrasados", atrasados.length, atrasados.map((a) => { const q = quantoDeve(a); return <Linha key={a.email} a={a} abrir={abrirCliente} valor={q.valor != null ? dinheiro(q.valor, q.moeda) : "—"} sub={a.dias_atraso != null ? `há ${plural(a.dias_atraso, "dia", "dias")}` : ""} tag={a.situacao === "suspenso" ? <Pill tom="bad">acesso pausado</Pill> : undefined} />; }), "Ninguém atrasado.", "receita-inadimplentes")}
        {f && bloco("Pagamento recusado (30 dias)", recusadas.length, recusadas.map((x) => <Linha key={x.email} a={x} abrir={abrirCliente} valor={dinheiro(x.valor, x.moeda)} sub={dataBr(x.quando).slice(0, 5)} />), "Nenhum recusado sem pagar depois.", "receita-faturas")}
      </div>
    </section>
  );
}
