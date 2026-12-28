import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { Esqueleto, Kpi, Vazio, fmt } from "../admin-ui";
import { ErroCartao, Pill, Valores } from "./ReceitaComum";
import { ErroReceita, lerFicha, type Creds, type Falha, type Ficha } from "./receita-dados";
import { dataBr, dinheiro, haQuanto, nomeForma, nomePlano, porMoeda, ROTULO_SITUACAO, ROTULO_STATUS, ROTULO_TIPO, TOM_SITUACAO, TOM_STATUS } from "./receita-util";

const EVENTO: Record<string, string> = {
  compra_aprovada: "Compra aprovada", assinatura_renovada: "Renovação paga", reembolso: "Reembolso", chargeback: "Contestação (chargeback)",
  compra_recusada: "Cartão recusado", pix_gerado: "Pix gerado", boleto_gerado: "Boleto gerado", pix_expirado: "Pix expirou sem pagar",
  paypal_pendente: "PayPal pendente", paypal_expirado: "PayPal expirou", assinatura_atrasada: "Mensalidade atrasada",
  assinatura_suspensa: "Acesso pausado (suspensa)", assinatura_reativada: "Reativada", assinatura_cancelada: "Assinatura cancelada",
};
const IDIOMA: Record<string, string> = { en: "Inglês", es: "Espanhol", fr: "Francês", de: "Alemão", it: "Italiano", "pt-PT": "Português de Portugal" };
const EMAIL: Record<string, string> = { boas_vindas: "Boas-vindas (acesso)", renovacao: "Renovação", cancelamento: "Cancelamento", suspensa: "Acesso pausado", reativada: "Reativada", atrasada: "Pagamento atrasado", livre: "Mensagem do painel" };

export function FichaView({ creds, onUnauthorized, abrirCliente, email }: { creds: Creds; onUnauthorized: () => void; abrirCliente: (e: string) => void; email: string }) {
  const [busca, setBusca] = useState(email);
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const [falha, setFalha] = useState<Falha | null>(null);
  const [carregando, setCarregando] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  useEffect(() => { setBusca(email); }, [email]);
  useEffect(() => {
    if (!email) { setFicha(null); return; }
    let vivo = true;
    setCarregando(true); setFalha(null);
    lerFicha(creds, email).then((f) => { if (vivo) { setFicha(f); setCarregando(false); } }).catch((e) => {
      if (!vivo) return;
      const t = e instanceof ErroReceita ? e.tipo : "rede";
      if (t === "acesso") onUnauthorized();
      setFalha(t); setCarregando(false);
    });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [email, tentativa]);

  const a = ficha?.assinante ?? null;
  const pagas = (ficha?.cobrancas ?? []).filter((c) => c.status === "paga" || c.status === "reembolsada" || c.status === "contestada");
  const totais = porMoeda(Object.values(pagas.filter((c) => c.status === "paga").reduce<Record<string, { moeda: string | null; v: number }>>((acc, c) => {
    const k = c.moeda ?? "?"; acc[k] = { moeda: c.moeda, v: (acc[k]?.v ?? 0) + Number(c.valor ?? 0) }; return acc;
  }, {})), (x) => x.v);
  const nome = ficha?.cobrancas.find((c) => c.nome)?.nome ?? a?.nome ?? null;
  const telefone = ficha?.cobrancas.find((c) => c.telefone)?.telefone ?? a?.telefone ?? null;
  const idiomas = a ? (a.idiomas_liberados ? ["todos os idiomas"] : (a.idiomas_extras ?? []).map((i) => IDIOMA[i] ?? i)) : [];

  return (
    <div>
      <form className="adm-rc-linha" onSubmit={(e) => { e.preventDefault(); const v = busca.trim().toLowerCase(); if (v.includes("@")) abrirCliente(v); }}>
        <label className="adm-rc-busca"><Search aria-hidden="true" /><span className="sr-only">E-mail do cliente</span>
          <input type="email" inputMode="email" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="E-mail do cliente" autoComplete="off" />
        </label>
        <button type="submit" className="adm-btn adm-rc-btn">Abrir ficha</button>
      </form>

      {!email ? <div className="adm-card"><Vazio titulo="Escolha uma pessoa" texto="Digite o e-mail acima ou toque no nome de alguém em Faturas, Mensalidades, Inadimplentes ou Uso." /></div>
        : carregando ? <div className="adm-card"><Esqueleto linhas={6} /></div>
          : falha ? <ErroCartao falha={falha} onTentar={() => setTentativa((n) => n + 1)} />
            : ficha && !a && ficha.cobrancas.length === 0 ? <div className="adm-card"><Vazio tipo="busca" titulo="Nada encontrado" texto="Esse e-mail não tem acesso nem pagamento registrado." /></div>
              : ficha && (
                <>
                  <section className="adm-card adm-rc-ficha-topo">
                    <h2>{nome || ficha.email}</h2>
                    {nome && <p>{ficha.email}</p>}
                    {telefone && <p>Telefone: {telefone}</p>}
                    {a && <p><Pill tom={TOM_SITUACAO[a.situacao]}>{ROTULO_SITUACAO[a.situacao]}</Pill> {a.dias_atraso ? <span>· {fmt(a.dias_atraso)} dias</span> : null}</p>}
                  </section>

                  <div className="adm-kpis" style={{ marginTop: 14 }}>
                    <Kpi label="Plano e valor" value={a?.ultimo_valor != null ? dinheiro(a.ultimo_valor, a.ultima_moeda) : "—"}
                      hint={<>{nomePlano(a?.plano, a?.ultimo_periodo)}{a?.ultima_forma ? ` · ${nomeForma(a.ultima_forma)}` : ""}<br />
                        {a?.situacao === "cancelado" ? `Acesso até ${dataBr(a.expires_at)}` : a?.expires_at ? `Próxima cobrança / validade: ${dataBr(a.expires_at)}` : "Sem validade"}</>} />
                    <Kpi label="Já pagou" hint={`${fmt(a?.pagas ?? 0)} ${a?.pagas === 1 ? "mensalidade" : "mensalidades/planos"} · cliente desde ${dataBr(a?.primeira_paga_em ?? a?.desde)}`}><Valores grande lista={totais} /></Kpi>
                    <Kpi label="Uso do app" value={a?.ultimo_uso ? haQuanto(a.ultimo_uso) : "nunca entrou"}
                      hint={`Último acesso${a?.ultimo_uso ? ` ${dataBr(a.ultimo_uso, true)}` : ": —"} · ${fmt(a?.dias_ativos_30d ?? 0)} dias ativos e ${fmt(a?.usos_30d ?? 0)} usos em 30 dias`} />
                    <Kpi label="Idiomas e aparelhos" value={idiomas.length ? idiomas.join(", ") : "Só o do plano"}
                      hint={ficha.aparelhos_push == null ? "Notificações: —" : `${fmt(ficha.aparelhos_push)} ${ficha.aparelhos_push === 1 ? "aparelho" : "aparelhos"} com notificação`} />
                  </div>

                  {a?.pend_link && <p className="adm-rc-nota">Fatura em aberto desta pessoa: <a className="adm-rc-link" href={a.pend_link} target="_blank" rel="noopener noreferrer">abrir a fatura</a></p>}

                  <h2 className="adm-sec">Pagamentos e faturas</h2>
                  {ficha.cobrancas.length === 0 ? <div className="adm-card"><Vazio titulo="Nenhum pagamento registrado" texto="Acesso liberado à mão ou pago antes do histórico começar." /></div> : (
                    <div className="adm-list">
                      <table className="adm-table adm-rc-tabela">
                        <thead><tr><th>Data</th><th>O quê</th><th>Valor</th><th>Situação</th><th>Forma</th></tr></thead>
                        <tbody>{ficha.cobrancas.map((c) => (
                          <tr key={c.id}>
                            <td className="adm-td-main">{dataBr(c.paga_em ?? c.criada_em, true)}</td>
                            <td data-label="O quê">{nomePlano(c.plano, c.periodo_meses)} <small className="adm-rc-sub2">{ROTULO_TIPO[c.tipo]}{c.pedido ? ` · ${c.pedido}` : ""}</small></td>
                            <td data-label="Valor" className="adm-rc-num">{dinheiro(c.valor, c.moeda)}</td>
                            <td data-label="Situação"><Pill tom={TOM_STATUS[c.status]}>{ROTULO_STATUS[c.status]}</Pill>{c.motivo_recusa && <small className="adm-rc-sub2">Motivo: {c.motivo_recusa}</small>}</td>
                            <td data-label="Forma">{nomeForma(c.forma)}</td>
                          </tr>))}
                        </tbody>
                      </table>
                    </div>
                  )}

                  <div className="adm-grid2">
                    <section>
                      <h2 className="adm-sec">Ferramentas que usa (90 dias)</h2>
                      <div className="adm-list">{ficha.ferramentas.length === 0 ? <Vazio titulo="Sem uso no período" /> : ficha.ferramentas.map((f) => (
                        <div key={f.ferramenta} className="adm-row"><div className="adm-row-main"><b>{f.ferramenta}</b><small>última vez {haQuanto(f.ultimo)}</small></div><span className="adm-row-num">{fmt(f.usos)}</span></div>
                      ))}</div>
                    </section>
                    <section>
                      <h2 className="adm-sec">E-mails enviados</h2>
                      <div className="adm-list">{ficha.emails.length === 0 ? <Vazio titulo="Nenhum e-mail enviado" /> : ficha.emails.map((e, i) => (
                        <div key={i} className="adm-row"><div className="adm-row-main"><b>{EMAIL[e.tipo] ?? e.tipo}</b><small>{dataBr(e.criado_em, true)} · {e.status}</small></div></div>
                      ))}</div>
                    </section>
                  </div>

                  <h2 className="adm-sec">Histórico de avisos da KawaiPay</h2>
                  <div className="adm-list">{ficha.eventos.length === 0 ? <Vazio titulo="Nenhum aviso registrado" /> : ficha.eventos.map((e, i) => (
                    <div key={i} className="adm-row"><div className="adm-row-main"><b>{EVENTO[e.evento] ?? (e.evento.startsWith("importacao") ? "Importado do histórico" : e.evento)}</b><small>{dataBr(e.ocorreu_em, true)}{e.origem === "importacao" ? " · importado" : ""}</small></div></div>
                  ))}</div>
                </>
              )}
    </div>
  );
}
