import { useEffect, useMemo, useRef, useState } from "react";
import { Copy, Download, ExternalLink, Mail, MessageCircle, Search, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Esqueleto, Kpi, Vazio, fmt } from "../admin-ui";
import { AvisoBruto, ErroCartao, Pill, Valores, type SubReceita } from "./ReceitaComum";
import { ErroReceita, lerAssinantes, lerFaturas, lerUso, type Creds, type Falha, type FiltroFaturas, type PaginaFaturas } from "./receita-dados";
import {
  csvDasFaturas, dataBr, diaBr, dinheiro, ehBrasil, ehInadimplente, faixaDeUso, haQuanto, linkParaPagar, linkWhatsapp, nomeForma, nomePlano, pagaAgora, porMoeda,
  quantoDeve, ROTULO_FAIXA, ROTULO_SITUACAO, ROTULO_STATUS, ROTULO_TIPO, textoCobranca, TOM_SITUACAO, TOM_STATUS,
  type Assinante, type Cobranca, type FaixaUso,
} from "./receita-util";

type Comum = { creds: Creds; onUnauthorized: () => void; abrirCliente: (email: string) => void };

export const falhaDe = (e: unknown, onUnauthorized: () => void): Falha => {
  const f = e instanceof ErroReceita ? e.tipo : "rede";
  if (f === "acesso") onUnauthorized();
  return f;
};

async function copiar(texto: string, aviso: string) {
  try { await navigator.clipboard.writeText(texto); toast.success(aviso); }
  catch { toast.error("Não deu para copiar. Toque e segure no texto para copiar à mão."); }
}

/** Lista de assinantes (Mensalidades, Inadimplentes e Uso leem a mesma, guardada 2 min). */
export function useAssinantes({ creds, onUnauthorized }: Comum) {
  const [lista, setLista] = useState<Assinante[] | null>(null);
  const [falha, setFalha] = useState<Falha | null>(null);
  const [tentativa, setTentativa] = useState(0);
  useEffect(() => {
    let vivo = true;
    setFalha(null); setLista(null);
    lerAssinantes(creds, tentativa > 0).then((d) => vivo && setLista(d)).catch((e) => vivo && setFalha(falhaDe(e, onUnauthorized)));
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tentativa]);
  return { lista, falha, recarregar: () => setTentativa((n) => n + 1) };
}

const Busca = ({ valor, onChange, rotulo }: { valor: string; onChange: (v: string) => void; rotulo: string }) => (
  <label className="adm-rc-busca">
    <Search aria-hidden="true" />
    <span className="sr-only">{rotulo}</span>
    <input type="search" value={valor} onChange={(e) => onChange(e.target.value)} placeholder={rotulo} autoComplete="off" />
  </label>
);

export const Pessoa = ({ a, onAbrir }: { a: { email: string; nome: string | null }; onAbrir: () => void }) => (
  <button type="button" className="adm-rc-pessoa" onClick={onAbrir} aria-label={`Abrir a ficha de ${a.nome || a.email}`}>
    <b>{a.nome || a.email}</b>{a.nome && <small>{a.email}</small>}
  </button>
);

// ---------------------------------------------------------------------------------------------------
// Faturas
// ---------------------------------------------------------------------------------------------------

const FILTROS_STATUS: [string, string][] = [
  ["todas", "Todas"], ["paga", "Pagas"], ["em_aberto", "Em aberto"], ["vencida", "Mensalidade vencida"], ["expirada", "Pix/PayPal não pago"], ["recusada", "Recusadas"], ["reembolsada", "Reembolsadas"], ["contestada", "Contestadas"],
];
const PERIODOS: [string, string][] = [["30", "Últimos 30 dias"], ["7", "Últimos 7 dias"], ["mes", "Este mês"], ["mes_passado", "Mês passado"], ["90", "Últimos 90 dias"], ["tudo", "Tudo"]];

function datasDoPeriodo(p: string): { de: string | null; ate: string | null } {
  const hoje = diaBr();
  const menos = (n: number) => diaBr(new Date(Date.now() - n * 86_400_000));
  if (p === "tudo") return { de: null, ate: null };
  if (p === "mes") return { de: `${hoje.slice(0, 7)}-01`, ate: hoje };
  if (p === "mes_passado") {
    const [a, m] = hoje.split("-").map(Number);
    const ini = new Date(Date.UTC(m === 1 ? a - 1 : a, m === 1 ? 11 : m - 2, 1));
    const fim = new Date(Date.UTC(a, m - 1, 0));
    return { de: ini.toISOString().slice(0, 10), ate: fim.toISOString().slice(0, 10) };
  }
  return { de: menos(Number(p) - 1), ate: hoje };
}

const PAGINA = 50;

export function FaturasView(c: Comum) {
  const [status, setStatus] = useState("todas");
  const [periodo, setPeriodo] = useState("30");
  const [moeda, setMoeda] = useState("");
  const [busca, setBusca] = useState("");
  const [buscaFeita, setBuscaFeita] = useState("");
  const [pag, setPag] = useState<PaginaFaturas | null>(null);
  const [mais, setMais] = useState<Cobranca[]>([]);
  const [falha, setFalha] = useState<Falha | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [exportando, setExportando] = useState(false);
  const [buscandoMais, setBuscandoMais] = useState(false);
  const [tentativa, setTentativa] = useState(0);

  // A busca espera a pessoa parar de digitar.
  useEffect(() => { const t = setTimeout(() => setBuscaFeita(busca), 400); return () => clearTimeout(t); }, [busca]);
  const filtro: FiltroFaturas = useMemo(() => ({ status, ...datasDoPeriodo(periodo), moeda: moeda || null, busca: buscaFeita }), [status, periodo, moeda, buscaFeita]);
  const filtroAtual = useRef(filtro);
  filtroAtual.current = filtro;

  useEffect(() => {
    let vivo = true;
    setCarregando(true); setFalha(null); setMais([]);
    lerFaturas(c.creds, filtro, PAGINA, 0).then((d) => { if (vivo) { setPag(d); setCarregando(false); } })
      .catch((e) => { if (vivo) { setFalha(falhaDe(e, c.onUnauthorized)); setCarregando(false); } });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filtro, tentativa]);

  // Sem repetir linha (toque duplo no "Mostrar mais") e sem misturar resposta de um filtro antigo.
  const linhas = [...new Map([...(pag?.linhas ?? []), ...mais].map((l) => [l.id, l])).values()];
  const carregarMais = async () => {
    if (buscandoMais) return;
    setBuscandoMais(true);
    const doFiltro = filtro;
    try {
      const d = await lerFaturas(c.creds, doFiltro, PAGINA, linhas.length);
      setMais((m) => (doFiltro === filtroAtual.current ? [...m, ...d.linhas] : m));
    } catch (e) { setFalha(falhaDe(e, c.onUnauthorized)); }
    finally { setBuscandoMais(false); }
  };

  const exportar = async () => {
    setExportando(true);
    try {
      const todas: Cobranca[] = [];
      for (let i = 0; i < 10; i++) {
        const d = await lerFaturas(c.creds, filtro, 1000, i * 1000);
        todas.push(...d.linhas);
        if (d.linhas.length < 1000) break;
      }
      const blob = new Blob([csvDasFaturas(todas)], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `faturas-fc-${diaBr()}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      toast.success(`${fmt(todas.length)} faturas exportadas`);
    } catch (e) { toast.error("Não deu para exportar agora."); setFalha(falhaDe(e, c.onUnauthorized)); }
    finally { setExportando(false); }
  };

  const somas = porMoeda((pag?.somas ?? []).map((s) => ({ moeda: s.moeda, v: Number(s.pago) || 0 })), (x) => x.v);

  return (
    <div>
      <div className="adm-rc-linha">
        <label className="adm-rc-sel"><span>Situação</span>
          <select value={status} onChange={(e) => setStatus(e.target.value)}>{FILTROS_STATUS.map(([k, r]) => <option key={k} value={k}>{r}</option>)}</select>
        </label>
        <label className="adm-rc-sel"><span>Período</span>
          <select value={periodo} onChange={(e) => setPeriodo(e.target.value)}>{PERIODOS.map(([k, r]) => <option key={k} value={k}>{r}</option>)}</select>
        </label>
        <label className="adm-rc-sel"><span>Moeda</span>
          <select value={moeda} onChange={(e) => setMoeda(e.target.value)}>
            <option value="">Todas (separadas)</option><option value="BRL">Real (R$)</option><option value="USD">Dólar (US$)</option><option value="EUR">Euro (€)</option><option value="GBP">Libra (£)</option>
          </select>
        </label>
        <Busca valor={busca} onChange={setBusca} rotulo="Buscar por nome, e-mail ou pedido" />
        <button type="button" className="adm-btn adm-rc-btn" onClick={exportar} disabled={exportando || !pag?.total}><Download aria-hidden="true" />{exportando ? "Exportando…" : "Exportar CSV"}</button>
      </div>

      {carregando ? <div className="adm-card"><Esqueleto linhas={5} /></div> : falha ? <ErroCartao falha={falha} onTentar={() => setTentativa((n) => n + 1)} /> : !pag || pag.total === 0 ? (
        <div className="adm-card"><Vazio tipo={buscaFeita || status !== "todas" || periodo !== "tudo" ? "busca" : "sem-dados"}
          titulo={buscaFeita || status !== "todas" ? "Nenhuma fatura com esse filtro" : "Ainda não há faturas"}
          texto={buscaFeita || status !== "todas" ? "Troque o filtro ou o período." : "As cobranças aparecem aqui quando a KawaiPay avisar o primeiro pagamento (ou depois da importação das vendas antigas)."} /></div>
      ) : (
        <>
          <p className="adm-rc-total"><b>{fmt(pag.total)}</b> {pag.total === 1 ? "fatura" : "faturas"}{somas.some((s) => s.valor > 0) && <> · pago (bruto): <b>{somas.map((s) => dinheiro(s.valor, s.moeda)).join(" · ")}</b></>}</p>
          <div className="adm-list">
            <table className="adm-table adm-rc-tabela">
              <thead><tr><th>Cliente</th><th>O quê</th><th>Valor</th><th>Situação</th><th>Data</th><th>Forma</th></tr></thead>
              <tbody>
                {linhas.map((f) => (
                  <tr key={f.id}>
                    <td className="adm-td-main"><Pessoa a={f} onAbrir={() => c.abrirCliente(f.email)} />{f.teste && <Pill tom="">conta de teste</Pill>}</td>
                    <td data-label="O quê">{nomePlano(f.plano, f.periodo_meses) !== "Sem plano" ? nomePlano(f.plano, f.periodo_meses) : f.produto_nome ?? "—"} <small className="adm-rc-sub2">{ROTULO_TIPO[f.tipo]}{f.pedido ? ` · ${f.pedido}` : ""}</small></td>
                    <td data-label="Valor" className="adm-rc-num">{dinheiro(f.valor, f.moeda)}</td>
                    <td data-label="Situação"><Pill tom={TOM_STATUS[f.status]}>{f.tipo === "pendencia" && f.situacao_assinatura === "suspensa" && f.status === "vencida" ? "Vencida · acesso pausado" : ROTULO_STATUS[f.status]}</Pill>
                      {f.motivo_recusa && <small className="adm-rc-sub2">Motivo: {f.motivo_recusa}</small>}
                      {f.link_pagamento && f.status === "vencida" && <button type="button" className="adm-rc-link" onClick={() => copiar(f.link_pagamento!, "Link da fatura copiado")}><Copy aria-hidden="true" />Copiar link da fatura</button>}
                    </td>
                    <td data-label="Data">{dataBr(f.paga_em ?? f.criada_em, true)}{f.vence_em && f.status !== "paga" ? <small className="adm-rc-sub2">vence {dataBr(f.vence_em)}</small> : null}</td>
                    <td data-label="Forma">{nomeForma(f.forma)}{f.adquirente ? ` · ${f.adquirente}` : ""}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {linhas.length < pag.total && <button type="button" className="adm-chip adm-rc-mais" onClick={carregarMais} disabled={buscandoMais}>{buscandoMais ? "Carregando…" : "Mostrar mais"} ({fmt(pag.total - linhas.length)} restantes)</button>}
          <AvisoBruto />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------
// Clientes (mensalidades + inadimplentes, com filtro)
// ---------------------------------------------------------------------------------------------------

export function ClientesView({ devendo, onIr, ...c }: Comum & { devendo: boolean; onIr: (s: SubReceita) => void }) {
  return (
    <div>
      <div className="adm-fin-duas" role="group" aria-label="Quais clientes">
        <button type="button" aria-pressed={!devendo} onClick={() => onIr("receita-clientes")}>Mensalidades</button>
        <button type="button" aria-pressed={devendo} onClick={() => onIr("receita-inadimplentes")}>Inadimplentes</button>
      </div>
      {devendo ? <InadimplentesView {...c} /> : <MensalidadesView {...c} />}
      <button type="button" className="adm-chip adm-fin-ficha" onClick={() => onIr("receita-cliente")}><UserRound aria-hidden="true" />Abrir a ficha pelo e-mail</button>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------
// Mensalidades
// ---------------------------------------------------------------------------------------------------

const FILTROS_SITUACAO: [string, string, (a: Assinante) => boolean][] = [
  ["pagando", "Pagando", pagaAgora],
  ["em_dia", "Em dia", (a) => a.situacao === "em_dia"],
  ["vence_logo", "Vence em breve", (a) => a.situacao === "vence_logo"],
  ["atrasado", "Atrasados", (a) => a.situacao === "atrasado"],
  ["suspenso", "Suspensos", (a) => a.situacao === "suspenso"],
  ["cancelado", "Cancelados", (a) => a.situacao === "cancelado" || a.situacao === "vencido"],
  ["fora", "Sem pagamento registrado", (a) => a.origem_acesso !== "pago" || a.situacao === "vitalicio" || a.situacao === "bloqueado"],
  ["teste", "Teste", (a) => a.situacao === "teste"],
];

export function MensalidadesView(c: Comum) {
  const { lista, falha, recarregar } = useAssinantes(c);
  const [filtro, setFiltro] = useState("pagando");
  const [busca, setBusca] = useState("");
  const f = FILTROS_SITUACAO.find((x) => x[0] === filtro)!;
  const b = busca.trim().toLowerCase();
  const vistos = (lista ?? []).filter((a) => f[2](a) && (!b || a.email.includes(b) || (a.nome ?? "").toLowerCase().includes(b)))
    .sort((x, y) => String(x.expires_at ?? "9").localeCompare(String(y.expires_at ?? "9")));
  const conta = (k: string) => (lista ?? []).filter(FILTROS_SITUACAO.find((x) => x[0] === k)![2]).length;

  return (
    <div>
      <div className="adm-rc-linha">
        <label className="adm-rc-sel"><span>Mostrar</span>
          <select value={filtro} onChange={(e) => setFiltro(e.target.value)}>{FILTROS_SITUACAO.map(([k, r]) => <option key={k} value={k}>{r}{lista ? ` (${fmt(conta(k))})` : ""}</option>)}</select>
        </label>
        <Busca valor={busca} onChange={setBusca} rotulo="Buscar por nome ou e-mail" /></div>
      {falha ? <ErroCartao falha={falha} onTentar={recarregar} /> : !lista ? <div className="adm-card"><Esqueleto linhas={5} /></div> : vistos.length === 0 ? (
        <div className="adm-card"><Vazio tipo={b ? "busca" : "sem-dados"} titulo={b ? "Ninguém com essa busca" : "Ninguém nesta situação"}
          texto={filtro === "pagando" && !b ? "Quem paga aparece aqui depois do primeiro pagamento registrado pelo webhook novo (ou da importação)." : undefined} /></div>
      ) : (
        <div className="adm-list">
          <table className="adm-table adm-rc-tabela">
            <thead><tr><th>Assinante</th><th>Plano</th><th>Valor</th><th>Próxima cobrança</th><th>Situação</th><th>Pagamentos</th></tr></thead>
            <tbody>
              {vistos.map((a) => (
                <tr key={a.email}>
                  <td className="adm-td-main"><Pessoa a={a} onAbrir={() => c.abrirCliente(a.email)} /></td>
                  <td data-label="Plano">{nomePlano(a.plano, a.ultimo_periodo)}</td>
                  <td data-label="Valor" className="adm-rc-num">{a.ultimo_valor != null ? dinheiro(a.ultimo_valor, a.ultima_moeda) : "—"}</td>
                  <td data-label="Próxima cobrança">{a.situacao === "cancelado" ? `acesso até ${dataBr(a.expires_at)}` : a.expires_at ? dataBr(a.expires_at) : "sem validade"}</td>
                  <td data-label="Situação"><Pill tom={TOM_SITUACAO[a.situacao]}>{ROTULO_SITUACAO[a.situacao]}</Pill></td>
                  <td data-label="Pagamentos">{a.pagas ? `${fmt(a.pagas)} ${a.pagas === 1 ? "pago" : "pagos"}` : "nenhum registrado"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------
// Inadimplentes
// ---------------------------------------------------------------------------------------------------

export function InadimplentesView(c: Comum) {
  const { lista, falha, recarregar } = useAssinantes(c);
  const devem = (lista ?? []).filter(ehInadimplente).sort((x, y) => (y.dias_atraso ?? 0) - (x.dias_atraso ?? 0));
  const atrasados = devem.filter((a) => a.situacao !== "vencido");
  const vencidos = devem.filter((a) => a.situacao === "vencido");
  const total = porMoeda(Object.values(atrasados.reduce<Record<string, { moeda: string | null; v: number }>>((acc, a) => {
    const d = quantoDeve(a); const k = d.moeda ?? "?";
    acc[k] = { moeda: d.moeda, v: (acc[k]?.v ?? 0) + (d.valor ?? 0) }; return acc;
  }, {})), (x) => x.v);

  if (falha) return <ErroCartao falha={falha} onTentar={recarregar} />;
  if (!lista) return <div className="adm-card"><Esqueleto linhas={5} /></div>;
  return (
    <div>
      <div className="adm-kpis">
        <Kpi label="Com pagamento atrasado" value={fmt(atrasados.length)} hint={`${fmt(atrasados.filter((a) => a.situacao === "suspenso").length)} com o acesso pausado (suspensos)`} />
        <Kpi label="Quanto falta receber"><Valores grande lista={total} /></Kpi>
      </div>
      {devem.length === 0 ? (
        <div className="adm-card" style={{ marginTop: 14 }}><Vazio titulo="Ninguém em atraso" texto="Quando alguém atrasar, aparece aqui com o link de pagamento e um texto pronto para cobrar." /></div>
      ) : (
        <>
          {atrasados.length > 0 && <h2 className="adm-sec">Atrasados e suspensos (mais antigos primeiro)</h2>}
          <div className="adm-rc-cards">{atrasados.map((a) => <CartaoDevedor key={a.email} a={a} abrir={() => c.abrirCliente(a.email)} />)}</div>
          {vencidos.length > 0 && <>
            <h2 className="adm-sec">Venceram e não renovaram</h2>
            <p className="adm-rc-nota">Não estão devendo uma fatura: o plano acabou e não houve renovação (comum em Pix e em quem cancelou). Vale um contato para renovar.</p>
            <div className="adm-rc-cards">{vencidos.map((a) => <CartaoDevedor key={a.email} a={a} abrir={() => c.abrirCliente(a.email)} />)}</div>
          </>}
        </>
      )}
      <p className="adm-rc-nota">Nada é enviado sozinho: os botões só copiam o texto ou abrem o WhatsApp com a mensagem pronta para você conferir e mandar.</p>
    </div>
  );
}

function CartaoDevedor({ a, abrir }: { a: Assinante; abrir: () => void }) {
  const deve = quantoDeve(a);
  const link = linkParaPagar(a);
  const zap = linkWhatsapp(a.telefone, textoCobranca(a, "whatsapp"), ehBrasil(a));
  return (
    <article className="adm-card adm-rc-devedor">
      <div className="adm-rc-dev-topo">
        <Pessoa a={a} onAbrir={abrir} />
        <Pill tom={TOM_SITUACAO[a.situacao]}>{ROTULO_SITUACAO[a.situacao]}</Pill>
      </div>
      <p className="adm-rc-dev-num">
        <span><b>{a.dias_atraso != null ? `${fmt(a.dias_atraso)} ${a.dias_atraso === 1 ? "dia" : "dias"}` : "—"}</b> de atraso</span>
        <span><b>{deve.valor != null ? dinheiro(deve.valor, deve.moeda) : "—"}</b> {deve.estimado ? "(valor do último pagamento)" : "em aberto"}</span>
      </p>
      <p className="adm-rc-sub2">{nomePlano(a.plano, a.ultimo_periodo)} · {nomeForma(a.ultima_forma)} · pagou {fmt(a.pagas)} {a.pagas === 1 ? "vez" : "vezes"} · último uso {haQuanto(a.ultimo_uso)}</p>
      <div className="adm-rc-acoes">
        <button type="button" className="adm-chip" onClick={() => copiar(link.url, link.tipo === "fatura" ? "Link da fatura copiado" : "Link de renovação copiado")}>
          <Copy aria-hidden="true" />{link.tipo === "fatura" ? "Copiar link da fatura" : "Copiar link de renovação"}
        </button>
        <button type="button" className="adm-chip" onClick={() => copiar(textoCobranca(a, "whatsapp"), "Texto do WhatsApp copiado")}><MessageCircle aria-hidden="true" />Copiar texto WhatsApp</button>
        {zap && <a className="adm-chip" href={zap} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" />Abrir no WhatsApp</a>}
        <button type="button" className="adm-chip" onClick={() => copiar(textoCobranca(a, "email"), "Texto do e-mail copiado")}><Mail aria-hidden="true" />Copiar texto e-mail</button>
      </div>
      {link.tipo === "renovar" && <p className="adm-rc-sub2">Sem fatura aberta da KawaiPay: o link é o do checkout do plano. Se a assinatura ainda estiver ativa no cartão, prefira esperar a nova tentativa de cobrança.</p>}
    </article>
  );
}

// ---------------------------------------------------------------------------------------------------
// Uso
// ---------------------------------------------------------------------------------------------------

const FAIXAS: FaixaUso[] = ["usa", "sumiu_7", "sumiu_14", "sumiu_30", "nunca"];

export function UsoView(c: Comum) {
  const { lista, falha, recarregar } = useAssinantes(c);
  const [ferr, setFerr] = useState<{ ferramenta: string; usos: number; pessoas: number }[] | null>(null);
  const [faixa, setFaixa] = useState<FaixaUso | "todas">("todas");
  useEffect(() => {
    let vivo = true;
    lerUso(c.creds, 30).then((u) => vivo && setFerr(u.ferramentas)).catch(() => vivo && setFerr([]));
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (falha) return <ErroCartao falha={falha} onTentar={recarregar} />;
  if (!lista) return <div className="adm-card"><Esqueleto linhas={5} /></div>;
  const pagantes = lista.filter(pagaAgora);
  const comFaixa = pagantes.map((a) => ({ a, f: faixaDeUso(a) }));
  const conta = (f: FaixaUso) => comFaixa.filter((x) => x.f === f).length;
  const vistos = comFaixa.filter((x) => faixa === "todas" || x.f === faixa)
    .sort((x, y) => String(x.a.ultimo_uso ?? "").localeCompare(String(y.a.ultimo_uso ?? "")));
  const maxF = Math.max(...(ferr ?? []).map((x) => x.usos), 1);

  if (pagantes.length === 0) {
    return <div className="adm-card"><Vazio titulo="Ainda não há assinantes pagando registrados" texto="O uso aparece aqui cruzado com os pagamentos, depois que o webhook novo (ou a importação) gravar os primeiros pagamentos." /></div>;
  }
  return (
    <div>
      <p className="adm-rc-nota">“Entrar” = abrir uma ferramenta do app (o app registra cada ferramenta aberta). Contamos só quem paga agora: {fmt(pagantes.length)} pessoas.</p>
      <div className="adm-rc-faixas" role="group" aria-label="Filtrar por uso">
        <button type="button" className="adm-card adm-rc-faixa" aria-pressed={faixa === "todas"} onClick={() => setFaixa("todas")}><b>{fmt(pagantes.length)}</b><span>Todos que pagam</span></button>
        {FAIXAS.map((f) => (
          <button key={f} type="button" className={`adm-card adm-rc-faixa adm-rc-faixa-${f}`} aria-pressed={faixa === f} onClick={() => setFaixa(f)}>
            <b>{fmt(conta(f))}</b><span>{ROTULO_FAIXA[f]}</span>
          </button>
        ))}
      </div>

      <div className="adm-grid2">
        <section>
          <h2 className="adm-sec">{faixa === "todas" ? "Por pessoa (quem sumiu primeiro)" : ROTULO_FAIXA[faixa]}</h2>
          {vistos.length === 0 ? <div className="adm-card"><Vazio titulo="Ninguém nesta faixa" /></div> : (
            <div className="adm-list">
              <table className="adm-table adm-rc-tabela">
                <thead><tr><th>Assinante</th><th>Último acesso</th><th>Dias ativos (30 dias)</th><th>Usos (30 dias)</th></tr></thead>
                <tbody>
                  {vistos.slice(0, 200).map(({ a, f }) => (
                    <tr key={a.email}>
                      <td className="adm-td-main"><Pessoa a={a} onAbrir={() => c.abrirCliente(a.email)} /> <Pill tom={f === "usa" ? "ok" : f === "nunca" || f === "sumiu_30" ? "bad" : "warn"}>{ROTULO_FAIXA[f]}</Pill></td>
                      <td data-label="Último acesso">{a.ultimo_uso ? `${haQuanto(a.ultimo_uso)} (${dataBr(a.ultimo_uso)})` : "nunca"}</td>
                      <td data-label="Dias ativos (30 dias)" className="adm-rc-num">{fmt(a.dias_ativos_30d)}</td>
                      <td data-label="Usos (30 dias)" className="adm-rc-num">{fmt(a.usos_30d)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <section>
          <h2 className="adm-sec">Ferramentas mais usadas por quem paga (30 dias)</h2>
          <div className="adm-list">
            {ferr === null ? <div className="adm-row"><Esqueleto linhas={4} /></div> : ferr.length === 0 ? <Vazio titulo="Sem uso registrado no período" /> : ferr.map((x) => (
              <div key={x.ferramenta} className="adm-row adm-rc-div">
                <div className="adm-row-main"><b>{x.ferramenta}</b><small>{fmt(x.pessoas)} {x.pessoas === 1 ? "pessoa" : "pessoas"}</small>
                  <span className="adm-bar" aria-hidden="true"><i style={{ width: `${(x.usos / maxF) * 100}%` }} /></span></div>
                <span className="adm-row-num">{fmt(x.usos)}</span>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}

