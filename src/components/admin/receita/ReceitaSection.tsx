import { useEffect, useState } from "react";
import { CalendarClock, RefreshCw, TriangleAlert, TrendingUp, Users, Wallet } from "lucide-react";
import { EsqueletoKpis, Kpi, SectionHead, Vazio, fmt } from "../admin-ui";
import { AvisoBruto, ErroCartao, Pill, SUBS, SubNav, Valores, type SubReceita } from "./ReceitaComum";
import { lerResumo, ErroReceita, type Creds, type Falha } from "./receita-dados";
import { dataBr, dinheiro, fraseDoDia, haQuanto, nomeForma, nomePlano, nomeProduto, porMoeda, type Divisao, type MoedaResumo, type Resumo } from "./receita-util";
import { FaturasView, InadimplentesView, MensalidadesView, UsoView } from "./ReceitaListas";
import { FichaView } from "./ReceitaFicha";
import "./Receita.css";

interface Props {
  creds: Creds;
  sub: SubReceita;
  onIr: (s: SubReceita) => void;
  onUnauthorized: () => void;
  clienteEmail: string;
  abrirCliente: (email: string) => void;
  /** Entrou pela conta de admin do app (sessão conferida no servidor). O login antigo por senha não abre a Receita. */
  sessao: boolean;
}

/** Setor Receita do Admin (27/12/2026, Jafé). Resposta antes do detalhe; número grande; linguagem simples. */
const ReceitaSection = (p: Props) => {
  const info = SUBS.find((s) => s.id === p.sub)!;
  const comum = { creds: p.creds, onUnauthorized: p.onUnauthorized, abrirCliente: p.abrirCliente };
  if (!p.sessao) {
    return (
      <div className="adm-rc">
        <SectionHead eyebrow="Receita" title="Receita" />
        <div className="adm-card"><Vazio titulo="Entre pela conta de admin do app" texto="A Receita mostra nomes, telefones e valores dos clientes, por isso só abre quando você entra no app com a sua conta de admin (não com a senha antiga do painel). Abra o app, entre com a sua conta e toque em Admin." /></div>
      </div>
    );
  }
  return (
    <div className="adm-rc">
      <SubNav atual={p.sub} onIr={p.onIr} />
      {p.sub !== "receita" && <SectionHead eyebrow="Receita" title={info.titulo} lede={info.lede} />}
      {p.sub === "receita" && <ResumoView {...comum} onIr={p.onIr} />}
      {p.sub === "receita-faturas" && <FaturasView {...comum} />}
      {p.sub === "receita-mensalidades" && <MensalidadesView {...comum} />}
      {p.sub === "receita-inadimplentes" && <InadimplentesView {...comum} />}
      {p.sub === "receita-uso" && <UsoView {...comum} />}
      {p.sub === "receita-cliente" && <FichaView {...comum} email={p.clienteEmail} />}
    </div>
  );
};

export default ReceitaSection;

// ---------------------------------------------------------------------------------------------------
// Resumo
// ---------------------------------------------------------------------------------------------------

const hojeExtenso = () => new Date().toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long" }).replace(/^./, (c) => c.toUpperCase());

function ResumoView({ creds, onUnauthorized, onIr }: { creds: Creds; onUnauthorized: () => void; onIr: (s: SubReceita) => void }) {
  const [r, setR] = useState<Resumo | null>(null);
  const [falha, setFalha] = useState<Falha | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => {
    let vivo = true;
    setCarregando(true); setFalha(null);
    lerResumo(creds).then((d) => { if (vivo) { setR(d); setCarregando(false); } }).catch((e) => {
      if (!vivo) return;
      const f = e instanceof ErroReceita ? e.tipo : "rede";
      if (f === "acesso") onUnauthorized();
      setFalha(f); setCarregando(false);
    });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tentativa]);

  const frase = fraseDoDia(r);
  const m = r?.moedas ?? [];
  const lista = (f: (x: MoedaResumo) => number) => porMoeda(m, f);

  return (
    <div>
      <header className="adm-head">
        <span className="adm-eyebrow">{hojeExtenso()}</span>
        <h1 className="adm-h1">Receita</h1>
      </header>

      {carregando ? <EsqueletoKpis n={5} /> : falha ? <ErroCartao falha={falha} onTentar={() => setTentativa((n) => n + 1)} /> : (
        <>
          {/* A resposta antes do detalhe. */}
          <section className={`adm-card adm-rc-frase adm-rc-frase-${frase.tom}`} aria-labelledby="rc-frase">
            <span className="adm-kpi-label">Está tudo em dia?</span>
            <h2 id="rc-frase">{frase.titulo}</h2>
            <p>{frase.texto}</p>
            {r && r.tem_dados && (r.assinantes.atrasados + r.assinantes.suspensos + r.assinantes.vencidos) > 0 && (
              <button type="button" className="adm-btn adm-rc-btn" onClick={() => onIr("receita-inadimplentes")}><TriangleAlert aria-hidden="true" />Ver inadimplentes</button>
            )}
          </section>

          {r && r.tem_dados && (
            <>
              <div className="adm-kpis adm-rc-kpis">
                <Kpi icon={Wallet} label="Recebido neste mês" wide>
                  <Valores grande lista={lista((x) => x.mes)} />
                  <span className="adm-kpi-hint">
                    Hoje: <b>{lista((x) => x.hoje).map((x) => dinheiro(x.valor, x.moeda)).join(" · ") || "R$ 0,00"}</b><br />
                    Mês passado até o mesmo dia: {lista((x) => x.mes_passado_ate_hoje).map((x) => dinheiro(x.valor, x.moeda)).join(" · ") || "R$ 0,00"}<br />
                    Mês passado inteiro: {lista((x) => x.mes_passado).map((x) => dinheiro(x.valor, x.moeda)).join(" · ") || "R$ 0,00"}
                    {m.some((x) => x.devolvido_mes > 0) && <><br />Devolvido neste mês (reembolso/contestação): {lista((x) => x.devolvido_mes).map((x) => dinheiro(x.valor, x.moeda)).join(" · ")}</>}
                  </span>
                </Kpi>
                <Kpi icon={TrendingUp} label="Receita mensal recorrente">
                  <Valores grande lista={lista((x) => x.mrr)} />
                  <span className="adm-kpi-hint">Quanto entra por mês, em média, se todo mundo renovar. Planos de 3, 6 e 12 meses entram divididos pelos meses (anual de R$ 159,90 conta R$ 13,33 por mês).</span>
                </Kpi>
                <Kpi icon={Users} label="Assinantes pagando" value={fmt(r.assinantes.ativos)} onClick={() => onIr("receita-mensalidades")}
                  hint={`${fmt(r.assinantes.em_dia)} em dia · ${fmt(r.assinantes.vence_logo)} vencem em 7 dias`} />
                <Kpi icon={TriangleAlert} label="Em atraso" value={fmt(r.assinantes.atrasados + r.assinantes.suspensos)} onClick={() => onIr("receita-inadimplentes")}
                  hint={<>Faltam {lista((x) => x.atraso_valor).map((x) => dinheiro(x.valor, x.moeda)).join(" · ") || "R$ 0,00"}{r.assinantes.suspensos ? <><br />{fmt(r.assinantes.suspensos)} com acesso pausado</> : null}</>} />
                <Kpi icon={CalendarClock} label="Previsto para receber">
                  <span className="adm-rc-prev"><span>Próximos 7 dias</span><Valores lista={lista((x) => x.previsto_7)} /></span>
                  <span className="adm-rc-prev"><span>Próximos 30 dias</span><Valores lista={lista((x) => x.previsto_30)} /></span>
                  <span className="adm-kpi-hint">Renovações que vencem no período, se todos pagarem.</span>
                </Kpi>
              </div>

              <h2 className="adm-sec">Neste mês</h2>
              <div className="adm-rc-conta">
                <div><b>{fmt(r.mes.novas)}</b><span>assinaturas novas</span></div>
                <div><b>{fmt(r.mes.renovacoes)}</b><span>renovações</span></div>
                <div><b>{fmt(r.mes.canceladas)}</b><span>canceladas</span></div>
                <div><b>{fmt(r.mes.pacotes)}</b><span>idiomas e extras</span></div>
                <div><b>{fmt(r.mes.reembolsos)}</b><span>reembolsos</span></div>
                <div><b>{fmt(r.mes.recusadas)}</b><span>cartões recusados</span></div>
              </div>

              <h2 className="adm-sec">Recebido por dia (últimos 30 dias)</h2>
              {m.filter((x) => x.serie.some((d) => d.valor > 0)).map((x) => <Grafico key={x.moeda ?? "?"} moeda={x} />)}
              {!m.some((x) => x.serie.some((d) => d.valor > 0)) && <p className="adm-rc-nota">Nenhum pagamento nos últimos 30 dias.</p>}

              <div className="adm-grid2">
                <Divisoes titulo="Por plano (30 dias)" itens={r.por_plano} nome={(k) => nomePlano(k)} />
                <Divisoes titulo="Por forma de pagamento (30 dias)" itens={r.por_forma} nome={nomeForma} />
              </div>
              <Divisoes titulo="Por produto e idioma (30 dias)" itens={r.por_produto} nome={nomeProduto} />

              <h2 className="adm-sec">Fora da receita (aparecem separados)</h2>
              <div className="adm-list">
                <div className="adm-row"><div className="adm-row-main"><b>Acesso sem pagamento registrado</b><small>Liberados à mão ou pagos antes do histórico começar.</small></div><span className="adm-row-num">{fmt(r.assinantes.sem_registro)}</span></div>
                <div className="adm-row"><div className="adm-row-main"><b>Sem validade (lista antiga / vitalícios)</b><small>Não pagam mensalidade.</small></div><span className="adm-row-num">{fmt(r.assinantes.vitalicios)}</span></div>
                <div className="adm-row"><div className="adm-row-main"><b>Contas de teste e do dono</b><small>{fmt(r.teste_cobrancas)} cobranças de teste não contam nos valores.</small></div><span className="adm-row-num">{fmt(r.assinantes.teste)}</span></div>
              </div>

              <AvisoBruto />
              <p className="adm-rc-nota">Histórico desde {dataBr(r.historico_desde)}{r.ultimo_aviso ? ` · último aviso da KawaiPay ${haQuanto(r.ultimo_aviso)} (${dataBr(r.ultimo_aviso, true)})` : ""}. Datas no horário de Brasília.</p>
              <button type="button" className="adm-chip" onClick={() => setTentativa((n) => n + 1)}><RefreshCw aria-hidden="true" className="adm-rc-ico" />Atualizar</button>
            </>
          )}
        </>
      )}
    </div>
  );
}

function Grafico({ moeda }: { moeda: MoedaResumo }) {
  const serie = moeda.serie;
  const max = Math.max(...serie.map((d) => d.valor), 0.01);
  const total = serie.reduce((a, d) => a + d.valor, 0);
  const melhor = serie.reduce((a, d) => (d.valor > a.valor ? d : a), serie[0]);
  const resumo = `${dinheiro(total, moeda.moeda)} em 30 dias; melhor dia ${dataBr(melhor?.dia)} com ${dinheiro(melhor?.valor ?? 0, moeda.moeda)}.`;
  return (
    <figure className="adm-card adm-rc-graf">
      <figcaption><b>{moeda.moeda ? dinheiro(total, moeda.moeda) : "Sem moeda"}</b> <span>em 30 dias · melhor dia {dataBr(melhor?.dia)}</span></figcaption>
      <div className="adm-rc-barras" role="img" aria-label={`Recebido por dia em ${moeda.moeda ?? "moeda não identificada"}: ${resumo}`}>
        {serie.map((d) => (
          <span key={d.dia} className="adm-rc-barra" title={`${dataBr(d.dia)}: ${dinheiro(d.valor, moeda.moeda)}`}>
            <i style={{ height: `${Math.max((d.valor / max) * 100, d.valor > 0 ? 4 : 0)}%` }} />
          </span>
        ))}
      </div>
      <div className="adm-rc-eixo" aria-hidden="true"><span>{dataBr(serie[0]?.dia).slice(0, 5)}</span><span>hoje</span></div>
    </figure>
  );
}

function Divisoes({ titulo, itens, nome }: { titulo: string; itens: Divisao[]; nome: (k: string) => string }) {
  // A barra compara só com a mesma moeda (real com real, euro com euro).
  const maxPor = new Map<string, number>();
  for (const i of itens) maxPor.set(i.moeda ?? "?", Math.max(maxPor.get(i.moeda ?? "?") ?? 0.01, Number(i.valor) || 0));
  return (
    <section>
      <h2 className="adm-sec">{titulo}</h2>
      <div className="adm-list">
        {itens.length === 0 ? <div className="adm-row"><div className="adm-row-main"><small>Nenhum pagamento no período.</small></div></div> : itens.slice(0, 10).map((i) => (
          <div key={`${i.chave}-${i.moeda}`} className="adm-row adm-rc-div">
            <div className="adm-row-main"><b>{nome(i.chave)}</b><small>{fmt(i.qtd)} {i.qtd === 1 ? "pagamento" : "pagamentos"}{i.moeda && i.moeda !== "BRL" ? <> · <Pill tom="">{i.moeda}</Pill></> : null}</small>
              <span className="adm-bar" aria-hidden="true"><i style={{ width: `${((Number(i.valor) || 0) / (maxPor.get(i.moeda ?? "?") ?? 1)) * 100}%` }} /></span></div>
            <span className="adm-row-num">{dinheiro(i.valor, i.moeda)}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
