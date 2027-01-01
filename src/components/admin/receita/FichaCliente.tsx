import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronLeft, Copy, Loader2, MessageCircle, RotateCcw } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Esqueleto, Vazio, fmt } from "../admin-ui";
import { ErroCartao, Pill } from "./ReceitaComum";
import { ErroReceita, lerConsumo, lerFicha, lerPerfilCliente, tirarFotoCliente, type Creds, type Falha, type Ficha, type PerfilCliente } from "./receita-dados";
import {
  custoIa, diasSeguidos, duracao, horarioPreferido, idiomaDoCliente, intensidade, linhaDoTempo, linkDePagamento, mensagemPronta, nomeAparelho,
  nomeCapitulo, ORDEM_ACOES, ROTULO_ACAO, saudeDoCliente, type Consumo,
} from "./receita-consumo";
import { dataBr, dinheiro, haQuanto, nomeForma, nomePlano, porMoeda, ROTULO_SITUACAO, ROTULO_STATUS, ROTULO_TIPO, TOM_SITUACAO, TOM_STATUS } from "./receita-util";
import { DispositivosDoCliente } from "./DispositivosDoCliente";
import { buscarEnvioDeAcesso, reenviarAcesso } from "./receita-email";

/** "Brasil · mensal" → "plano mensal" (o idioma/país já aparece antes). */
const planoCurto = (n: string) => { const x = n.replace(/^(Brasil|Internacional) · /, ""); return x === n ? n : `plano ${x}`; };
/** 08/01/27: cabe no cartão do celular sem quebrar. */
const dataCurta = (d: string) => { const x = dataBr(d); return x.length === 10 ? `${x.slice(0, 6)}${x.slice(8)}` : x; };
/** Custo de IA é de centavos de dólar: abaixo de 1 centavo mostra 4 casas (nunca "US$ 0,00" quando houve gasto). */
const usd = (v: number) => (v > 0 && v < 0.01 ? `US$ ${v.toFixed(4).replace(".", ",")}` : dinheiro(v, "USD"));

const novaChave = () => { try { return crypto.randomUUID(); } catch { return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`; } };

type Aba = "consumo" | "faturas" | "tempo" | "dispositivos" | "dados";
const ABAS: [Aba, string][] = [["consumo", "Consumo"], ["faturas", "Faturas"], ["tempo", "Linha do tempo"], ["dispositivos", "Dispositivos"], ["dados", "Dados"]];

interface Props {
  creds: Creds;
  email: string;
  onUnauthorized: () => void;
  /** Sem onVoltar (aba "Ficha do cliente"), o botão de voltar não aparece. */
  onVoltar?: () => void;
}

/**
 * Ficha completa do cliente (Receita, etapa 2 — 28/12/2026, Jafé). Abre em tela cheia a partir de qualquer lista.
 * Ordem: quem é → UMA frase da saúde → números → ações → abas (Consumo primeiro).
 * Consumo nunca mostra conteúdo (tema, anotação, pedido de oração): só o que foi feito e quando.
 */
export function FichaCliente({ creds, email, onUnauthorized, onVoltar }: Props) {
  const [ficha, setFicha] = useState<Ficha | null>(null);
  const [consumo, setConsumo] = useState<Consumo | null>(null);
  const [falhaConsumo, setFalhaConsumo] = useState<Falha | null>(null);
  const [falha, setFalha] = useState<Falha | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [tentativa, setTentativa] = useState(0);
  const [aba, setAba] = useState<Aba>("consumo");
  const titulo = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let vivo = true;
    setCarregando(true); setFalha(null); setFalhaConsumo(null); setAba("consumo");
    const tipo = (e: unknown): Falha => (e instanceof ErroReceita ? e.tipo : "rede");
    Promise.allSettled([lerFicha(creds, email), lerConsumo(creds, email)]).then(([f, c]) => {
      if (!vivo) return;
      if (f.status === "rejected") {
        const t = tipo(f.reason);
        if (t === "acesso") onUnauthorized();
        setFalha(t); setCarregando(false); return;
      }
      setFicha(f.value);
      if (c.status === "fulfilled") setConsumo(c.value); else setFalhaConsumo(tipo(c.reason));
      setCarregando(false);
    });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [email, tentativa]);

  // Leitor de tela e teclado: ao abrir, o foco vai para o nome.
  useEffect(() => { if (!carregando && ficha) titulo.current?.focus(); }, [carregando, ficha]);

  const voltar = onVoltar && (
    <button type="button" className="adm-rc-volta" onClick={onVoltar}><ChevronLeft aria-hidden="true" />Voltar para a lista</button>
  );

  if (carregando) return <div className="adm-rc-ficha" data-editando>{voltar}<div className="adm-card"><Esqueleto linhas={8} label="Abrindo a ficha" /></div></div>;
  if (falha || !ficha) return <div className="adm-rc-ficha" data-editando>{voltar}<ErroCartao falha={falha ?? "rede"} onTentar={() => setTentativa((n) => n + 1)} /></div>;
  if (!ficha.assinante && ficha.cobrancas.length === 0) {
    return <div className="adm-rc-ficha" data-editando>{voltar}<div className="adm-card"><Vazio tipo="busca" titulo="Nada encontrado" texto="Esse e-mail não tem acesso nem pagamento registrado." /></div></div>;
  }
  return <FichaConteudo ficha={ficha} consumo={consumo} falhaConsumo={falhaConsumo} aba={aba} setAba={setAba} voltar={voltar} titulo={titulo} creds={creds} onUnauthorized={onUnauthorized} />;
}

/** Nome que a pessoa escolheu no app e o botão de tirar uma foto imprópria (não tem volta: o arquivo é apagado). */
function PerfilNoApp({ perfil, creds, email, onTirada, onUnauthorized }: { perfil: PerfilCliente; creds: Creds; email: string; onTirada: () => void; onUnauthorized: () => void }) {
  const [certeza, setCerteza] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const tirar = async () => {
    setOcupado(true);
    try { await tirarFotoCliente(creds, email); onTirada(); toast.success("Foto removida."); }
    catch (e) { if (e instanceof ErroReceita && e.tipo === "acesso") onUnauthorized(); toast.error("Não deu para remover a foto agora. Tente de novo."); }
    finally { setOcupado(false); setCerteza(false); }
  };
  return (
    <div className="adm-rc-perfil">
      <p>{perfil.nome ? <>Nome no app: <b>{perfil.nome}</b></> : "Ainda não escolheu o nome no app."}</p>
      {perfil.foto && !certeza && <button type="button" onClick={() => setCerteza(true)}>Remover foto</button>}
      {perfil.foto && certeza && (
        <div role="group" aria-label="Remover a foto deste cliente?">
          <span>Remover a foto? Não tem volta.</span>
          <button type="button" className="is-perigo" disabled={ocupado} onClick={() => void tirar()}>{ocupado ? "Removendo" : "Sim, remover"}</button>
          <button type="button" disabled={ocupado} onClick={() => setCerteza(false)}>Não</button>
        </div>
      )}
    </div>
  );
}

function FichaConteudo({ ficha, consumo, falhaConsumo, aba, setAba, voltar, titulo, creds, onUnauthorized }: {
  ficha: Ficha; consumo: Consumo | null; falhaConsumo: Falha | null; aba: Aba; setAba: (a: Aba) => void; voltar: React.ReactNode;
  titulo: React.RefObject<HTMLHeadingElement>; creds: Creds; onUnauthorized: () => void;
}) {
  const a = ficha.assinante;
  const nome = ficha.cobrancas.find((c) => c.nome)?.nome ?? a?.nome ?? null;
  const telefone = ficha.cobrancas.find((c) => c.telefone)?.telefone ?? a?.telefone ?? null;
  const saude = saudeDoCliente(a, ficha.cobrancas);
  const idioma = idiomaDoCliente(a, ficha.cobrancas);
  const pagas = ficha.cobrancas.filter((c) => c.status === "paga" || c.status === "regularizada");
  const totais = porMoeda(Object.values(pagas.reduce<Record<string, { moeda: string | null; v: number }>>((acc, c) => {
    const k = c.moeda ?? "?"; acc[k] = { moeda: c.moeda, v: (acc[k]?.v ?? 0) + Number(c.valor ?? 0) }; return acc;
  }, {})), (x) => x.v);
  const ultimaPaga = pagas[0] ?? null;
  const forma = a?.ultima_forma ?? ultimaPaga?.forma ?? ficha.cobrancas[0]?.forma ?? null;
  const desde = a?.primeira_paga_em ?? a?.desde ?? null;
  const msg = mensagemPronta(a, saude.tipo, nome, telefone, ficha.cobrancas);
  const linkPagar = linkDePagamento(a);
  const proxima = a && a.expires_at && ["em_dia", "vence_logo"].includes(a.situacao) ? a.expires_at : null;
  const [perfil, setPerfil] = useState<PerfilCliente | null>(null);
  useEffect(() => {
    let vivo = true; setPerfil(null);
    void lerPerfilCliente(creds, ficha.email).then((p) => { if (vivo) setPerfil(p); });
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ficha.email]);
  const sessoesMes = consumo?.sessoes.d30 ?? 0;

  return (
    <article className="adm-rc-ficha" data-editando aria-labelledby="rc-ficha-nome">
      {voltar}
      <header className="adm-rc-fi-topo">
        {perfil?.foto ? <img className="adm-rc-av adm-rc-av-foto" src={perfil.foto} alt="Foto do cliente no app" /> : <span className="adm-rc-av" aria-hidden="true">{(nome || ficha.email).trim().charAt(0).toUpperCase()}</span>}
        <div className="adm-rc-fi-quem">
          <h1 id="rc-ficha-nome" ref={titulo} tabIndex={-1}>{nome || ficha.email}</h1>
          <p>
            <span aria-label={`Idioma: ${idioma.nome}`}>{idioma.bandeira} {idioma.nome}</span>
            {a?.plano && <> · {planoCurto(nomePlano(a.plano, a.ultimo_periodo))}</>}
            {forma && <> · {nomeForma(forma)}</>}
            {desde && <> · cliente desde {dataBr(desde)}</>}
          </p>
        </div>
        {a && <Pill tom={TOM_SITUACAO[a.situacao]}>{ROTULO_SITUACAO[a.situacao]}</Pill>}
      </header>

      {(perfil?.nome || perfil?.foto) && <PerfilNoApp perfil={perfil} creds={creds} email={ficha.email} onTirada={() => setPerfil({ ...perfil, foto: null })} onUnauthorized={onUnauthorized} />}

      <p className={`adm-rc-saude adm-rc-saude-${saude.tom || "neutro"}`}><b>{saude.titulo}</b> {saude.texto}</p>

      <div className="adm-rc-fi-nums">
        <div className="adm-card adm-rc-fi-num">
          <span className="adm-kpi-label">Já pagou</span>
          {totais.length ? totais.map((t) => <b key={t.moeda ?? "?"}>{dinheiro(t.valor, t.moeda)}</b>) : <b>Nada ainda</b>}
          <span className="adm-kpi-hint">{fmt(pagas.length)} {pagas.length === 1 ? "pagamento" : "pagamentos"}{a?.pend_valor != null ? ` · ${dinheiro(a.pend_valor, a.pend_moeda)} em aberto` : ""}</span>
        </div>
        <div className="adm-card adm-rc-fi-num">
          <span className="adm-kpi-label">Próxima cobrança</span>
          <b>{proxima ? dataCurta(proxima) : "—"}</b>
          <span className="adm-kpi-hint">{proxima && a?.ultimo_valor != null ? `${dinheiro(a.ultimo_valor, a.ultima_moeda)}${a.ultima_forma ? ` no ${nomeForma(a.ultima_forma).toLowerCase()}` : ""}` : a?.situacao === "cancelado" ? "Cancelou: não renova" : "Sem cobrança prevista"}</span>
        </div>
        <div className="adm-card adm-rc-fi-num">
          <span className="adm-kpi-label">Último acesso</span>
          <b>{a?.ultimo_uso ? haQuanto(a.ultimo_uso) : "nunca entrou"}</b>
          <span className="adm-kpi-hint">{fmt(a?.dias_ativos_30d ?? 0)} {a?.dias_ativos_30d === 1 ? "dia" : "dias"} de uso nos últimos 30</span>
        </div>
        <div className="adm-card adm-rc-fi-num">
          <span className="adm-kpi-label">Usos no mês</span>
          <b>{fmt(a?.usos_30d ?? 0)}</b>
          <span className="adm-kpi-hint">{consumo?.contando_desde ? `${fmt(sessoesMes)} ${sessoesMes === 1 ? "sessão" : "sessões"} · ${duracao(consumo.sessoes.seg_30)} no app` : "ferramentas abertas em 30 dias"}</span>
        </div>
      </div>

      <AcoesFicha email={ficha.email} msg={msg} linkPagar={linkPagar} creds={creds} onUnauthorized={onUnauthorized} />

      <div className="adm-rc-abas overflow-x-auto" role="tablist" aria-label="Partes da ficha">
        {ABAS.map(([id, rotulo]) => (
          <button key={id} type="button" role="tab" id={`rc-aba-${id}`} aria-controls={`rc-painel-${id}`} aria-selected={aba === id} className="adm-chip" onClick={() => setAba(id)}>{rotulo}</button>
        ))}
      </div>

      <div role="tabpanel" id={`rc-painel-${aba}`} aria-labelledby={`rc-aba-${aba}`}>
        {aba === "consumo" && <AbaConsumo consumo={consumo} falha={falhaConsumo} ficha={ficha} />}
        {aba === "faturas" && <AbaFaturas ficha={ficha} />}
        {aba === "tempo" && <AbaTempo ficha={ficha} consumo={consumo} />}
        {aba === "dispositivos" && <DispositivosDoCliente creds={creds} email={ficha.email} onUnauthorized={onUnauthorized} />}
        {aba === "dados" && <AbaDados ficha={ficha} consumo={consumo} nome={nome} telefone={telefone} idioma={`${idioma.bandeira} ${idioma.nome}`} />}
      </div>
    </article>
  );
}

// ---------------------------------------------------------------------------------------------------
// Ações (nada é enviado sozinho)
// ---------------------------------------------------------------------------------------------------

function AcoesFicha({ email, msg, linkPagar, creds, onUnauthorized }: {
  email: string; msg: { texto: string; link: string | null }; linkPagar: string | null; creds: Creds; onUnauthorized: () => void;
}) {
  const [confirmar, setConfirmar] = useState<{ id: number; quando: string } | null>(null);
  const [procurando, setProcurando] = useState(false);
  const [enviando, setEnviando] = useState(false);
  const chave = useRef<string>("");
  if (!chave.current) chave.current = novaChave();

  const pedirReenvio = async () => {
    setProcurando(true);
    const r = await buscarEnvioDeAcesso(creds, email);
    setProcurando(false);
    if (r.erro === "nao_autorizado") { onUnauthorized(); return; }
    if (r.erro) { toast.error(r.mensagem); return; }
    if (!r.envio) { toast.info("Não achei o e-mail de acesso desta pessoa. Use a aba E-mail → Escrever."); return; }
    setConfirmar({ id: r.envio.id, quando: r.envio.criado_em });
  };
  const reenviar = async () => {
    if (!confirmar) return;
    setEnviando(true);
    const r = await reenviarAcesso(creds, confirmar.id, chave.current);
    setEnviando(false);
    if (r.erro === "nao_autorizado") { onUnauthorized(); return; }
    chave.current = novaChave();
    setConfirmar(null);
    if (r.ok) toast.success("E-mail de acesso reenviado."); else toast.error(r.mensagem);
  };
  const copiar = async (texto: string, aviso: string) => {
    try { await navigator.clipboard.writeText(texto); toast.success(aviso); }
    catch { toast.error("Não deu para copiar. Toque e segure no texto para copiar à mão."); }
  };

  return (
    <div className="adm-rc-fi-acoes">
      {msg.link
        ? <a className="adm-btn" href={msg.link} target="_blank" rel="noopener noreferrer"><MessageCircle aria-hidden="true" />Mensagem pronta no WhatsApp</a>
        : <button type="button" className="adm-btn adm-btn-sec" onClick={() => void copiar(msg.texto, "Mensagem copiada. Sem telefone válido para abrir o WhatsApp.")}><Copy aria-hidden="true" />Copiar mensagem pronta</button>}
      <button type="button" className="adm-btn adm-btn-sec" onClick={() => void pedirReenvio()} disabled={procurando}>
        {procurando ? <Loader2 className="animate-spin" aria-hidden="true" /> : <RotateCcw aria-hidden="true" />}Reenviar o acesso
      </button>
      {linkPagar && <button type="button" className="adm-btn adm-btn-sec" onClick={() => void copiar(linkPagar, "Link de pagamento copiado.")}><Copy aria-hidden="true" />Copiar link de pagamento</button>}

      <Dialog open={confirmar !== null} onOpenChange={(o) => { if (!o) setConfirmar(null); }}>
        <DialogContent className="adm-dialog">
          <DialogHeader>
            <DialogTitle>Reenviar o e-mail de acesso?</DialogTitle>
            <DialogDescription>Vai para <b>{email}</b>, com o texto atual do modelo de boas-vindas (o primeiro foi em {dataBr(confirmar?.quando, true)}). Fica registrado na aba E-mail como reenvio feito por você.</DialogDescription>
          </DialogHeader>
          <div className="adm-rc-fi-acoes">
            <button type="button" className="adm-btn adm-btn-sec" onClick={() => setConfirmar(null)}>Cancelar</button>
            <button type="button" className="adm-btn" disabled={enviando} onClick={() => void reenviar()}>{enviando ? <Loader2 className="animate-spin" aria-hidden="true" /> : <RotateCcw aria-hidden="true" />}Reenviar</button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------
// Aba Consumo
// ---------------------------------------------------------------------------------------------------

const PERIODOS: [keyof Consumo["ferramentas"], string][] = [["30", "30 dias"], ["90", "90 dias"], ["tudo", "Tudo"]];

function AbaConsumo({ consumo, falha, ficha }: { consumo: Consumo | null; falha: Falha | null; ficha: Ficha }) {
  const [periodo, setPeriodo] = useState<keyof Consumo["ferramentas"]>("30");
  if (!consumo) {
    return <div className="adm-card"><Vazio tipo={falha === "sem_sql" ? "sem-dados" : "erro"} titulo={falha === "sem_sql" ? "Consumo ainda não publicado" : "Não deu para carregar o consumo"}
      texto={falha === "sem_sql" ? "Falta rodar o SQL da etapa 2 (28/12). Faturas, linha do tempo e dados continuam funcionando." : "Tente abrir a ficha de novo daqui a pouco."} /></div>;
  }
  const ferr = consumo.ferramentas[periodo] ?? [];
  const max = Math.max(1, ...ferr.map((f) => f.usos));
  const desde = consumo.contando_desde;
  const feitos = new Map(consumo.feitos.map((f) => [f.acao, f]));
  const maxDia = Math.max(0, ...consumo.dias.map((d) => d.n));
  const seguidos = diasSeguidos(consumo.dias_ativos, consumo.hoje);
  const horario = horarioPreferido(consumo.horas);
  const ia30 = custoIa(consumo.feitos, "30");
  const iaTudo = custoIa(consumo.feitos, "tudo");
  const pagos30 = porMoeda(Object.values(ficha.cobrancas.filter((c) => (c.status === "paga" || c.status === "regularizada") && c.paga_em && Date.now() - Date.parse(c.paga_em) < 30 * 86_400_000)
    .reduce<Record<string, { moeda: string | null; v: number }>>((acc, c) => { const k = c.moeda ?? "?"; acc[k] = { moeda: c.moeda, v: (acc[k]?.v ?? 0) + Number(c.valor ?? 0) }; return acc; }, {})), (x) => x.v);
  const aparelho = consumo.aparelhos[0];
  const contando = desde ? `contando desde ${dataBr(desde).slice(0, 5)}` : null;

  return (
    <div className="adm-rc-consumo">
      <div className="adm-grid2">
        <section className="adm-card">
          <div className="adm-rc-fi-h"><h2>O que mais usa</h2>
            <div className="adm-rc-mini" role="group" aria-label="Período">
              {PERIODOS.map(([p, r]) => <button key={p} type="button" className="adm-chip" aria-pressed={periodo === p} onClick={() => setPeriodo(p)}>{r}</button>)}
            </div>
          </div>
          {ferr.length === 0 ? <p className="adm-rc-vazio">Não abriu nenhuma ferramenta {periodo === "tudo" ? "ainda" : `nos últimos ${periodo} dias`}.</p> : (
            <ul className="adm-rc-barlist">{ferr.map((f) => (
              <li key={f.ferramenta}><span>{f.ferramenta}</span><i aria-hidden="true"><i style={{ width: `${(f.usos / max) * 100}%` }} /></i><b>{fmt(f.usos)}</b></li>
            ))}</ul>
          )}
          <p className="adm-rc-fonte">Vezes que abriu cada ferramenta{consumo.aberturas_desde ? ` (registro desde ${dataBr(consumo.aberturas_desde)})` : ""}.</p>
        </section>

        <section className="adm-card">
          <div className="adm-rc-fi-h"><h2>O que já fez no app</h2>{contando && <span className="adm-rc-desde">{contando}</span>}</div>
          {!desde ? <p className="adm-rc-vazio">O registro das ações (esboços, PDFs, capítulos, orações) começa quando o app novo for publicado. Até lá, nada aparece aqui, para não mostrar zero enganoso.</p> : (
            <ul className="adm-rc-feitos">{ORDEM_ACOES.map((k) => {
              const f = feitos.get(k);
              const r = ROTULO_ACAO[k];
              const extra = k === "capitulo_concluido" && consumo.ultimo_capitulo ? `parou em ${nomeCapitulo(consumo.ultimo_capitulo.capitulo)}`
                : f ? `${fmt(f.d30)} nos últimos 30 dias · última ${haQuanto(f.ultima)}` : r.dica ?? "";
              return <li key={k} className={f ? "" : "adm-rc-zero"}><span>{r.nome}</span><b>{fmt(f?.total ?? 0)}</b>{extra && <small>{extra}</small>}</li>;
            })}</ul>
          )}
          <p className="adm-rc-fonte">Só a quantidade e a data. O conteúdo (tema, anotação, pedido de oração, versículo) nunca é guardado.{consumo.via_aparelho ? " Informado pelo aparelho da pessoa (o login só por e-mail não tem como provar quem enviou): use como sinal, não como prova." : ""}</p>
        </section>
      </div>

      <section className="adm-card">
        <div className="adm-rc-fi-h"><h2>Dias em que entrou</h2><span className="adm-rc-desde">últimos 30 dias</span></div>
        <div className="adm-rc-cal" role="img" aria-label={`${consumo.dias.filter((d) => d.n > 0).length} de 30 dias com uso`}>
          {consumo.dias.map((d) => (
            <i key={d.dia} className={`adm-rc-n${intensidade(d.n, maxDia)}`} title={`${dataBr(d.dia)}: ${d.n} ${d.n === 1 ? "registro" : "registros"}`}>{Number(d.dia.slice(8, 10))}</i>
          ))}
        </div>
        <p className="adm-rc-legenda"><span>Mais escuro, mais uso.</span><span className="adm-rc-esc" aria-hidden="true"><i className="adm-rc-n0" /><i className="adm-rc-n1" /><i className="adm-rc-n2" /><i className="adm-rc-n3" /></span></p>
        <dl className="adm-rc-fatos">
          <div><dt>Horário preferido</dt><dd>{horario ?? "pouco uso para saber"}</dd></div>
          <div><dt>Dias seguidos</dt><dd>{seguidos.atual ? `${seguidos.atual} agora` : "nenhum agora"}{seguidos.melhor > 1 ? ` · recorde ${seguidos.melhor}` : ""}</dd></div>
          <div><dt>Aparelho</dt><dd>{aparelho ? nomeAparelho(aparelho) : desde ? "ainda sem sessão registrada" : "—"}</dd></div>
          <div><dt>Tempo no app (30 dias)</dt><dd>{desde ? `${duracao(consumo.sessoes.seg_30)} em ${fmt(consumo.sessoes.d30)} ${consumo.sessoes.d30 === 1 ? "sessão" : "sessões"}` : "—"}</dd></div>
        </dl>
        {contando && <p className="adm-rc-fonte">Aparelho e tempo: {contando}. Tempo aproximado (só com o app na tela).</p>}
      </section>

      <section className="adm-card">
        <div className="adm-rc-fi-h"><h2>Quanto custa para você</h2><Pill tom="">estimativa</Pill></div>
        <dl className="adm-rc-fatos">
          <div><dt>Pagou nos últimos 30 dias</dt><dd>{pagos30.length ? pagos30.map((x) => dinheiro(x.valor, x.moeda)).join(" · ") : "nada"}</dd></div>
          <div><dt>Inteligência artificial (30 dias)</dt><dd>{desde ? `${usd(ia30.usd)} · ${fmt(ia30.geracoes)} ${ia30.geracoes === 1 ? "geração" : "gerações"}` : "—"}</dd></div>
          <div><dt>Inteligência artificial (desde o início)</dt><dd>{desde ? `${usd(iaTudo.usd)} · ${fmt(iaTudo.geracoes)} ${iaTudo.geracoes === 1 ? "geração" : "gerações"}` : "—"}</dd></div>
        </dl>
        <p className="adm-rc-fonte">Estimativa: cada esboço, Raio-X, devocional, garimpo ou nome gerado na hora × o custo médio da tabela de custos (em dólar). O que veio pronto do cache não custa e não entra.{contando ? ` ${contando[0].toUpperCase()}${contando.slice(1)}.` : ""}</p>
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------------------------------
// Abas Faturas, Linha do tempo e Dados
// ---------------------------------------------------------------------------------------------------

function AbaFaturas({ ficha }: { ficha: Ficha }) {
  if (ficha.cobrancas.length === 0) return <div className="adm-card"><Vazio titulo="Nenhum pagamento registrado" texto="Acesso liberado à mão ou pago antes do histórico começar." /></div>;
  return (
    <div className="adm-list">
      <table className="adm-table adm-rc-tabela">
        <thead><tr><th>Data</th><th>O quê</th><th>Valor</th><th>Situação</th><th>Forma</th></tr></thead>
        <tbody>{ficha.cobrancas.map((c) => (
          <tr key={c.id}>
            <td className="adm-td-main">{dataBr(c.paga_em ?? c.criada_em, true)}</td>
            <td data-label="O quê">{nomePlano(c.plano, c.periodo_meses)} <small className="adm-rc-sub2">{ROTULO_TIPO[c.tipo]}{c.pedido ? ` · ${c.pedido}` : ""}</small></td>
            <td data-label="Valor" className="adm-rc-num">{dinheiro(c.valor, c.moeda)}</td>
            <td data-label="Situação"><Pill tom={TOM_STATUS[c.status]}>{ROTULO_STATUS[c.status]}</Pill>{c.motivo_recusa && <small className="adm-rc-sub2">Motivo: {c.motivo_recusa}</small>}</td>
            <td data-label="Forma">{nomeForma(c.forma)}{c.parcelas && c.parcelas > 1 ? ` · ${c.parcelas}x` : ""}</td>
          </tr>))}
        </tbody>
      </table>
    </div>
  );
}

function AbaTempo({ ficha, consumo }: { ficha: Ficha; consumo: Consumo | null }) {
  const itens = useMemo(() => linhaDoTempo(ficha, consumo), [ficha, consumo]);
  return (
    <section className="adm-card">
      <h2 className="adm-rc-fi-h2">Linha do tempo</h2>
      {itens.length === 0 ? <p className="adm-rc-vazio">Nada registrado ainda.</p> : (
        <ol className="adm-rc-tl">{itens.map((i, k) => (
          <li key={k} className={i.futuro ? "adm-rc-tl-futuro" : i.tom ? `adm-rc-tl-${i.tom}` : undefined}><b>{i.titulo}</b><small>{i.quando ? dataBr(i.quando, !i.soDia) : ""}{i.texto ? `${i.quando ? " · " : ""}${i.texto}` : ""}</small></li>
        ))}</ol>
      )}
      {consumo && !consumo.contando_desde && <p className="adm-rc-fonte">Primeiro uso de cada ferramenta aparece aqui depois que o app novo for publicado.</p>}
    </section>
  );
}

function AbaDados({ ficha, consumo, nome, telefone, idioma }: { ficha: Ficha; consumo: Consumo | null; nome: string | null; telefone: string | null; idioma: string }) {
  const a = ficha.assinante;
  const primeira = [...ficha.cobrancas].reverse().find((c) => c.tipo === "primeira") ?? null;
  const utm = primeira?.utm ?? {};
  const veio = [utm.source, utm.campaign, utm.content].filter(Boolean).join(" · ");
  const linhas: [string, string][] = [
    ["Nome", nome ?? "—"],
    ["E-mail", ficha.email],
    ["Telefone", telefone ?? "—"],
    ["Idioma do plano", idioma],
    ["Idiomas extras", a ? (a.idiomas_liberados ? "todos" : a.idiomas_extras?.length ? a.idiomas_extras.join(", ") : "nenhum") : "—"],
    ["Acesso até", a?.expires_at ? dataBr(a.expires_at) : a ? "sem validade" : "—"],
    ["Aparelhos usados", consumo?.aparelhos.length ? consumo.aparelhos.map(nomeAparelho).join("; ") : "—"],
    ["Notificações", ficha.aparelhos_push == null ? "—" : ficha.aparelhos_push ? `ligadas em ${ficha.aparelhos_push} ${ficha.aparelhos_push === 1 ? "aparelho" : "aparelhos"}` : "desligadas"],
    ["Primeiro pedido", primeira?.pedido ?? "—"],
    ["Veio de", veio || "—"],
  ];
  return (
    <section className="adm-card">
      <h2 className="adm-rc-fi-h2">Dados</h2>
      <dl className="adm-rc-dados">{linhas.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    </section>
  );
}
