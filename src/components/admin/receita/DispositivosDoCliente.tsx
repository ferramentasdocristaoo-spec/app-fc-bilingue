import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Esqueleto, Vazio } from "../admin-ui";
import { nomeDoDispositivo, type Dispositivo } from "@/lib/aparelho";
import { ErroReceita, lerDispositivosCliente, liberarEntrada, tirarDispositivo, type Creds, type DispositivosCliente } from "./receita-dados";
import { dataBr, haQuanto } from "./receita-util";

const PT: Record<string, string> = { "dispositivos.celular": "Celular", "dispositivos.computador": "Computador", "dispositivos.instalado": "aplicativo instalado" };
const nome = (d: Dispositivo) => nomeDoDispositivo(d, (k) => PT[k] ?? k);
const ACOES: Record<string, string> = {
  entrou: "Entrou", confirmou: "Confirmou com o código", ja_conectado: "Já estava conectado", ja_conectado_sem_prova: "Já estava conectado (sem prova de uso anterior)", saiu: "Saiu",
  desconectou: "Desconectado", bloqueou: "Bloqueado (“Não fui eu”)", desbloqueou: "Desbloqueado", liberou: "Liberação de suporte",
};
const QUEM: Record<string, string> = { cliente: "cliente", codigo: "com o código", suporte: "com a liberação do suporte", admin: "com a senha de admin" };

/** Ficha → Dispositivos: ver, desconectar, desbloquear e gerar um código de entrada para passar ao cliente (fica registrado). */
export function DispositivosDoCliente({ creds, email, onUnauthorized }: { creds: Creds; email: string; onUnauthorized: () => void }) {
  const [dados, setDados] = useState<DispositivosCliente | null | undefined>(undefined);
  const [certeza, setCerteza] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [motivo, setMotivo] = useState("");
  const [codigo, setCodigo] = useState<{ codigo: string; minutos: number } | null>(null);
  const carregar = useCallback(async () => setDados(await lerDispositivosCliente(creds, email)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [email]);
  useEffect(() => { setDados(undefined); setCodigo(null); void carregar(); }, [carregar]);

  const falhou = (e: unknown) => { if (e instanceof ErroReceita && e.tipo === "acesso") onUnauthorized(); toast.error("Não deu certo agora. Tente de novo."); };
  const tirar = async (id: string | null, aviso: string) => {
    setOcupado(true);
    try { await tirarDispositivo(creds, email, id); toast.success(aviso); await carregar(); } catch (e) { falhou(e); } finally { setOcupado(false); setCerteza(null); }
  };
  const liberar = async (ev: FormEvent) => {
    ev.preventDefault(); setOcupado(true);
    try {
      const r = await liberarEntrada(creds, email, motivo);
      if (r.codigo) { setCodigo({ codigo: r.codigo, minutos: r.minutos ?? 60 }); setMotivo(""); await carregar(); }
      else toast.error(r.erro === "sem_acesso" ? "Este cliente está vencido ou bloqueado: resolva o acesso antes." : "Escreva o motivo.");
    } catch (e) { falhou(e); } finally { setOcupado(false); }
  };
  const botao = (chave: string, texto: string, pergunta: string, acao: () => void) => (certeza === chave
    ? <div role="group" aria-label={pergunta}><span>{pergunta}</span><button type="button" className="is-perigo" disabled={ocupado} onClick={acao}>Sim</button><button type="button" disabled={ocupado} onClick={() => setCerteza(null)}>Não</button></div>
    : <button type="button" disabled={ocupado} onClick={() => setCerteza(chave)}>{texto}</button>);

  if (dados === undefined) return <div className="adm-card"><Esqueleto linhas={4} label="Abrindo os dispositivos" /></div>;
  if (!dados) return <div className="adm-card"><Vazio tipo="sem-dados" titulo="Dispositivos ainda não publicados" texto="Falta rodar o SQL de 02/01 (ou a conexão falhou). O resto da ficha continua funcionando." /></div>;
  return (
    <div className="adm-rc-disp">
      <p className="adm-rc-fonte">{dados.exigir
        ? `Login com código ligado${dados.transicao_ate && Date.parse(dados.transicao_ate) > Date.now() ? `; quem já estava conectado entra sem código até ${dataBr(dados.transicao_ate)}` : ""}.`
        : "Login com código desligado: o cliente entra só com o e-mail e esta lista não muda."}</p>
      {(["celular", "computador"] as const).map((g) => {
        const lista = dados.aparelhos.filter((d) => d.grupo === g);
        return (
          <section key={g} className="adm-card">
            <div className="adm-rc-fi-h"><h2>{g === "celular" ? "Celulares e tablets" : "Computadores"}</h2><span className="adm-rc-desde">{lista.length} de {dados.max[g]}</span></div>
            {lista.length === 0 ? <p className="adm-rc-vazio">Nenhum conectado.</p> : lista.map((d) => (
              <div key={d.id} className="adm-rc-perfil">
                <p><b>{nome(d)}</b><small>Último uso {haQuanto(d.ultimo_uso)} · desde {dataBr(d.desde)}{d.confirmado ? "" : " · entrou sem código"}{d.temporario ? " · computador emprestado" : ""}</small></p>
                {botao(d.id, "Desconectar", "Desconectar este dispositivo?", () => void tirar(d.id, "Dispositivo desconectado."))}
              </div>
            ))}
          </section>
        );
      })}
      {dados.aparelhos.length > 1 && <div className="adm-rc-perfil">{botao("todos", "Desconectar todos", "Desconectar todos? O cliente vai precisar do código em cada um.", () => void tirar(null, "Todos desconectados."))}</div>}
      {dados.bloqueados.length > 0 && (
        <section className="adm-card"><h2>Bloqueados pelo cliente</h2>
          {dados.bloqueados.map((d) => <div key={d.id} className="adm-rc-perfil"><p><b>{nome(d)}</b><small>Bloqueado em {dataBr(d.bloqueado_em)}</small></p>{botao(d.id, "Desbloquear", "Confirmou com o cliente que foi engano?", () => void tirar(d.id, "Desbloqueado."))}</div>)}
        </section>
      )}
      <section className="adm-card adm-rc-liberar">
        <h2>Liberar uma entrada</h2>
        <p>Gera um código para você passar ao cliente quando o e-mail não chega. Antes, confirme que é mesmo o dono da conta.</p>
        {codigo ? <p className="adm-rc-codigo" role="status"><b>{codigo.codigo}</b><span>Vale {codigo.minutos} minutos, uma vez só. O cliente põe o e-mail dele, toca em Entrar e digita este código.</span></p> : (
          <form onSubmit={(e) => void liberar(e)}>
            <label htmlFor="rc-motivo">Motivo (fica registrado)</label>
            <input id="rc-motivo" value={motivo} maxLength={200} onChange={(e) => setMotivo(e.target.value)} placeholder="Ex.: o código não chegou no e-mail" />
            <button type="submit" className="adm-btn" disabled={ocupado || motivo.trim().length < 3}>Gerar código</button>
          </form>
        )}
      </section>
      <section className="adm-card"><h2>Histórico</h2>
        {dados.registro.length === 0 ? <p className="adm-rc-vazio">Nada registrado ainda.</p> : (
          <ul className="adm-rc-registro">{dados.registro.map((r, i) => (
            <li key={i}><time dateTime={r.em}>{dataBr(r.em, true)}</time><span><b>{ACOES[r.acao] ?? r.acao}</b>{r.aparelho ? ` · ${nome(lido(r.aparelho))}` : ""} · {QUEM[r.quem] ?? r.quem}{r.motivo ? ` · “${r.motivo}”` : ""}</span></li>
          ))}</ul>
        )}
      </section>
    </div>
  );
}
/** "iphone/safari/app" do histórico → o mesmo formato da lista. */
const lido = (s: string) => { const [sistema, navegador, app] = s.split("/"); return { sistema, navegador, instalado: app === "app", tipo: ["windows", "mac", "linux", "outro"].includes(sistema) ? "computador" : "celular" } as Dispositivo; };
