import { useEffect, useRef, useState, type FormEvent } from "react";
import { ChevronLeft, ChevronRight, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { Esqueleto, fmt } from "../admin-ui";
import { AvisoSemSql, ErroCartao, LinhaCotacao, Total } from "./ReceitaComum";
import { apagarGasto, lerCotacao, lerFinanceiro, salvarGasto, type Creds, type Falha } from "./receita-dados";
import { dataBr, diaBr, dinheiro, NOME_MOEDA } from "./receita-util";
import { CATEGORIAS, gastosDoMes, lerValor, mesDe, nomeCategoria, nomeMes, nomeMesAno, somarMesesAoMes, type Categoria, type Cotacao, type Financeiro, type Gasto } from "./financeiro-util";
import { falhaDe } from "./ReceitaListas";

const novoId = () => crypto.randomUUID();
type Form = { id: string; existente: Gasto | null; dia: string; categoria: Categoria; valor: string; moeda: string; observacao: string; todo_mes: boolean; soDaqui: boolean };

export function GastosView({ creds, onUnauthorized }: { creds: Creds; onUnauthorized: () => void }) {
  const hoje = diaBr();
  const [mes, setMes] = useState(mesDe(hoje));
  const [f, setF] = useState<Financeiro | null | undefined>(undefined);
  const [cot, setCot] = useState<Cotacao | null | undefined>(undefined);
  const [falha, setFalha] = useState<Falha | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const lancar = useRef<HTMLButtonElement>(null);
  const fechou = useRef(false);
  useEffect(() => { if (!form && fechou.current && f) { fechou.current = false; lancar.current?.focus({ preventScroll: true }); } }, [form, f]);
  const [tentativa, setTentativa] = useState(0);
  const recarregar = () => setTentativa((n) => n + 1);

  useEffect(() => {
    let vivo = true;
    setFalha(null);
    lerFinanceiro(creds).then((d) => vivo && setF(d)).catch((e) => vivo && setFalha(falhaDe(e, onUnauthorized)));
    void lerCotacao().then((c) => vivo && setCot(c));
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tentativa]);

  if (falha) return <ErroCartao falha={falha} onTentar={recarregar} />;
  if (f === undefined) return <div className="adm-card"><Esqueleto linhas={5} label="Carregando os gastos" /></div>;
  if (f === null) return <AvisoSemSql>Os gastos ainda não estão ligados: falta uma etapa no banco (o SQL do Financeiro). Nada foi perdido, e o resto do Financeiro funciona.</AvisoSemSql>;

  const g = gastosDoMes(f, mes);
  const abrir = (x: Gasto | null) => {
    setForm(x
      ? { id: x.id, existente: x, dia: x.dia, categoria: x.categoria, valor: Number(x.valor).toFixed(2).replace(".", ","), moeda: x.moeda, observacao: x.observacao ?? "", todo_mes: x.todo_mes, soDaqui: true }
      : { id: novoId(), existente: null, dia: mes === mesDe(hoje) ? hoje : `${mes}-01`, categoria: "anuncio", valor: "", moeda: "BRL", observacao: "", todo_mes: false, soDaqui: true });
    window.scrollTo(0, 0);
  };
  if (form) return <FormGasto key={form.id} creds={creds} inicial={form} mes={mes} onUnauthorized={onUnauthorized} onFechar={(mudou) => { fechou.current = true; setForm(null); if (mudou) recarregar(); }} />;

  const fixos = g.lancados.filter((x) => x.todo_mes);
  const unicos = g.lancados.filter((x) => !x.todo_mes);
  const item = (x: Gasto) => (
    <li key={x.id}>
      <button type="button" className="adm-fin-gasto" onClick={() => abrir(x)} aria-label={`Editar ${nomeCategoria(x.categoria)} de ${dinheiro(x.valor, x.moeda)}`}>
        <span><b>{x.observacao || nomeCategoria(x.categoria)}</b><small>{x.observacao ? `${nomeCategoria(x.categoria)} · ` : ""}{x.todo_mes ? `todo mês${x.termina_em ? ` até ${nomeMesAno(mesDe(x.termina_em))}` : ""}` : dataBr(x.dia).slice(0, 5)}</small></span>
        <strong>{dinheiro(x.valor, x.moeda)}</strong><Pencil aria-hidden="true" />
      </button>
    </li>
  );
  return (
    <div className="adm-fin">
      <div className="adm-fin-troca">
        <button type="button" onClick={() => setMes(somarMesesAoMes(mes, -1))} aria-label="Mês anterior"><ChevronLeft aria-hidden="true" /></button>
        <b aria-live="polite">{nomeMesAno(mes)}</b>
        <button type="button" onClick={() => setMes(somarMesesAoMes(mes, 1))} aria-label="Mês seguinte"><ChevronRight aria-hidden="true" /></button>
      </div>
      <section className="adm-card adm-fin-card">
        <p className="adm-fin-deve">{mes > mesDe(hoje) ? "Já lançado para o mês" : "Gastou no mês"}</p>
        {g.total.length ? <Total lista={g.total} cot={cot ?? null} classe="adm-fin-num adm-fin-hero" /> : <span className="adm-fin-nada">nada lançado</span>}
        <button ref={lancar} type="button" className="adm-btn adm-fin-cheio" onClick={() => abrir(null)}><Plus aria-hidden="true" />Lançar gasto</button>
        <LinhaCotacao cot={cot} moedas={g.total.map((x) => x.moeda)} />
      </section>
      {unicos.length > 0 && <><h2 className="adm-sec">Só neste mês</h2><ul className="adm-list adm-fin-gastos">{unicos.map(item)}</ul></>}
      {fixos.length > 0 && <><h2 className="adm-sec">Todo mês</h2><ul className="adm-list adm-fin-gastos">{fixos.map(item)}</ul></>}

      <h2 className="adm-sec">Entram sozinhos</h2>
      <ul className="adm-list adm-fin-auto">
        <li><span><b>IA (estimativa)</b><small>{g.iaGeracoes ? `${fmt(g.iaGeracoes)} respostas geradas no app × custo médio, de quem ainda tem cadastro. ` : `Nenhuma resposta gerada registrada neste mês${f.ia_desde ? ` (registro desde ${dataBr(f.ia_desde)})` : ""}. `}{g.iaUsd > 0 && !g.iaConta ? "Fora da soma: você já lançou a conta de IA deste mês." : "Se você lançar a conta de IA, vale a sua."}</small></span><strong>{dinheiro(g.iaUsd, "USD")}</strong></li>
        {g.anuncios.map((a) => <li key={`${a.conta}-${a.moeda}`}><span><b>Anúncios da Meta</b><small>Conta {a.conta}</small></span><strong>{dinheiro(a.valor, a.moeda)}</strong></li>)}
        {!g.anuncios.length && <li><span><b>Anúncios da Meta</b><small>{f.anuncio_ligado ? "Ligado, sem gasto gravado neste mês." : "Desligado. Por enquanto, lance o gasto de anúncio à mão."}</small></span><strong>—</strong></li>}
      </ul>
      {f.anuncio_ultimo && <p className="adm-rc-nota">Anúncios atualizados até {dataBr(f.anuncio_ultimo)}.</p>}
      {g.anuncioDobrado && <AvisoSemSql>Este mês tem anúncio lançado à mão e também o automático. Confira se não é o mesmo gasto contado duas vezes.</AvisoSemSql>}
    </div>
  );
}

function FormGasto({ creds, inicial, mes, onFechar, onUnauthorized }: { creds: Creds; inicial: Form; mes: string; onFechar: (mudou: boolean) => void; onUnauthorized: () => void }) {
  const [v, setV] = useState(inicial);
  const [outroId] = useState(novoId);
  const titulo = useRef<HTMLHeadingElement>(null);
  // O botão que abriu o formulário saiu da tela: sem isto, o leitor de tela volta ao começo da página.
  useEffect(() => { if (inicial.existente) titulo.current?.focus(); }, [inicial.existente]);
  const [erro, setErro] = useState("");
  const [ocupado, setOcupado] = useState(false);
  const [apagando, setApagando] = useState(false);
  const antigo = inicial.existente;
  // Gasto de todo mês que já contou em meses passados: mudar o valor não pode reescrever o passado sem querer.
  const temPassado = !!antigo?.todo_mes && mesDe(antigo.dia) < mes;
  const proximo = somarMesesAoMes(mesDe(diaBr()), 1);

  const rodar = async (acao: () => Promise<unknown>, aviso: string) => {
    setOcupado(true); setErro("");
    try { await acao(); toast.success(aviso); onFechar(true); }
    catch (e) { const t = falhaDe(e, onUnauthorized); setErro(t === "invalido" ? "O banco recusou estes dados. Confira o valor, a data e a observação." : t === "limite" ? "Chegou ao limite de gastos lançados." : t === "rede" ? "Não deu para salvar. Confira a internet e toque de novo: não vai duplicar." : "Não deu para salvar agora."); setOcupado(false); }
  };
  const salvar = (e: FormEvent) => {
    e.preventDefault();
    const valor = lerValor(v.valor);
    if (valor === null) { setErro("Escreva um valor maior que zero, por exemplo 49,90."); return; }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(v.dia) || v.dia < "2020-01-01" || v.dia > "2100-12-31") { setErro("Escolha a data do gasto."); return; }
    void rodar(() => salvarGasto(creds, { id: v.id, dia: v.dia, categoria: v.categoria, valor, moeda: v.moeda, observacao: v.observacao.trim() || null, todo_mes: v.todo_mes },
      temPassado && v.soDaqui ? `${mes}-01` : null, temPassado && v.soDaqui ? outroId : null), antigo ? "Gasto atualizado" : "Gasto lançado");
  };
  return (
    <form className="adm-card adm-fin-card adm-fin-form" onSubmit={salvar} data-editando noValidate>
      <h2 ref={titulo} tabIndex={-1}>{antigo ? "Editar gasto" : "Lançar gasto"}</h2>
      <div className="adm-fin-dois">
        <label>Valor<input inputMode="decimal" autoComplete="off" value={v.valor} onChange={(e) => setV({ ...v, valor: e.target.value })} placeholder="0,00" autoFocus={!antigo} /></label>
        <label>Moeda<select value={v.moeda} onChange={(e) => setV({ ...v, moeda: e.target.value })}>{["BRL", "USD", "EUR", "GBP"].map((m) => <option key={m} value={m}>{NOME_MOEDA[m]}</option>)}</select></label>
      </div>
      <fieldset><legend>Categoria</legend>
        <div className="adm-fin-cats">{CATEGORIAS.map(([k, r]) => <button key={k} type="button" className="adm-chip" aria-pressed={v.categoria === k} onClick={() => setV({ ...v, categoria: k })}>{r}</button>)}</div>
      </fieldset>
      <label className="adm-fin-check"><input type="checkbox" checked={v.todo_mes} onChange={(e) => setV({ ...v, todo_mes: e.target.checked })} /><span>Repete todo mês</span></label>
      {!(temPassado && v.soDaqui) && <label>{v.todo_mes ? "Começa em" : "Data"}<input type="date" value={v.dia} min="2020-01-01" max="2100-12-31" onChange={(e) => setV({ ...v, dia: e.target.value })} /></label>}
      <label>Observação (opcional)<input value={v.observacao} maxLength={200} onChange={(e) => setV({ ...v, observacao: e.target.value })} placeholder="Ex.: Supabase" /></label>
      {temPassado && (
        <fieldset><legend>A mudança vale</legend>
          <label className="adm-fin-check"><input type="radio" name="daqui" checked={v.soDaqui} onChange={() => setV({ ...v, soDaqui: true })} /><span>A partir de {nomeMes(mes)} (os meses antes ficam iguais)</span></label>
          <label className="adm-fin-check"><input type="radio" name="daqui" checked={!v.soDaqui} onChange={() => setV({ ...v, soDaqui: false })} /><span>Desde o começo (corrige os meses passados)</span></label>
        </fieldset>
      )}
      {erro && <p className="adm-error" role="alert">{erro}</p>}
      <button type="submit" className="adm-btn adm-fin-cheio" disabled={ocupado}>{ocupado ? "Salvando…" : "Salvar"}</button>
      <button type="button" className="adm-chip adm-fin-cheio" onClick={() => onFechar(false)} disabled={ocupado}>Cancelar</button>
      {antigo && (!apagando
        ? <button type="button" className="adm-fin-apagar" onClick={() => setApagando(true)} disabled={ocupado}>{antigo.todo_mes ? "Parar ou apagar" : "Apagar"}</button>
        : <div className="adm-fin-conf">
          <p>{antigo.todo_mes ? "O que você quer fazer com este gasto?" : "Apagar este gasto de vez?"}</p>
          {antigo.todo_mes && !antigo.termina_em && mesDe(antigo.dia) < proximo && <button type="button" className="adm-chip adm-fin-cheio" disabled={ocupado} onClick={() => void rodar(() => apagarGasto(creds, antigo.id, true), "Gasto parado")}>Parar a partir de {nomeMes(proximo)}</button>}
          <button type="button" className="adm-btn adm-fin-cheio is-perigo" disabled={ocupado} onClick={() => void rodar(() => apagarGasto(creds, antigo.id, false), "Gasto apagado")}>{antigo.todo_mes ? `Apagar de ${nomeMes(mesDe(antigo.dia))} em diante` : "Sim, apagar"}</button>
          <button type="button" className="adm-chip adm-fin-cheio" onClick={() => setApagando(false)} disabled={ocupado}>Não mexer</button>
        </div>)}
    </form>
  );
}
