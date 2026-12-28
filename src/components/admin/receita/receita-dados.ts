// Leitura do setor Receita pelas RPCs admin_receita_* (só leitura; o servidor confere a sessão de admin ou a chave da senha).
import { supabase } from "@/integrations/supabase/client";
import type { Assinante, Cobranca, Resumo } from "./receita-util";
import type { Consumo } from "./receita-consumo";

export type Creds = { _admin_email: string; _admin_password: string };
export type Falha = "acesso" | "sem_sql" | "rede" | "tentativas";

export class ErroReceita extends Error {
  constructor(public tipo: Falha) { super(tipo); }
}

type Resposta = { data: unknown; error: { message?: string; code?: string } | null };
// Tipos gerados do banco não conhecem as RPCs novas.
const rpc = (nome: string, args: Record<string, unknown>) =>
  (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<Resposta>)(nome, args);

function falhaDe(error: NonNullable<Resposta["error"]>): ErroReceita {
  const msg = `${error.code ?? ""} ${error.message ?? ""}`;
  if (/unauthorized/i.test(msg)) return new ErroReceita("acesso");
  if (/PGRST202|42883|does not exist|Could not find the function/i.test(msg)) return new ErroReceita("sem_sql");
  return new ErroReceita("rede");
}

// Quem entra com e-mail + senha de admin (o dono) troca a senha UMA vez por uma chave de 12 h, só na memória da página.
// A senha nunca vai para as leituras da Receita. Quem entra pela sessão do app não precisa de chave.
let chave: { de: string; valor: Promise<string> } | null = null;

function obterChave(email: string, senha: string): Promise<string> {
  const de = `${email}\n${senha}`;
  if (chave?.de === de) return chave.valor;
  const valor = rpc("admin_receita_entrar", { _admin_email: email, _admin_password: senha }).then(({ data, error }) => {
    if (error) throw falhaDe(error);
    const r = data as { chave?: string; erro?: string } | null;
    if (r?.chave) return r.chave;
    throw new ErroReceita(r?.erro === "tentativas" ? "tentativas" : "acesso");
  });
  const nova = { de, valor };
  chave = nova;
  valor.catch(() => { if (chave === nova) chave = null; });
  return valor;
}

export const esquecerChaveReceita = () => { chave = null; cacheAssinantes = null; };

async function chamar<T>(nome: string, args: Record<string, unknown>): Promise<T> {
  const email = String(args._admin_email ?? "");
  const senha = String(args._admin_password ?? "");
  for (let vez = 0; ; vez++) {
    const usada = senha ? await obterChave(email, senha) : "";
    const { data, error } = await rpc(nome, { ...args, _admin_password: usada });
    if (!error) return data as T;
    const falha = falhaDe(error);
    // Chave vencida (12 h) ou derrubada: pede outra uma única vez.
    if (falha.tipo !== "acesso" || !senha || vez > 0) throw falha;
    const atual = chave;
    if (atual && (await atual.valor.catch(() => "")) === usada && chave === atual) chave = null;
  }
}

const CACHE_MS = 2 * 60_000;
let cacheAssinantes: { em: number; email: string; dados: Assinante[] } | null = null;

export const lerResumo = (c: Creds) => chamar<Resumo>("admin_receita_resumo", c);

/** Guarda 2 min por conta da sessão (id do usuário): trocar de conta na mesma aba não reaproveita a lista. */
export async function lerAssinantes(c: Creds, forcar = false): Promise<Assinante[]> {
  const { data } = await supabase.auth.getSession();
  const dono = data.session?.user?.id ?? (c._admin_password ? `senha:${c._admin_email}` : "");
  if (!forcar && dono && cacheAssinantes && cacheAssinantes.email === dono && Date.now() - cacheAssinantes.em < CACHE_MS) return cacheAssinantes.dados;
  try {
    const dados = (await chamar<Assinante[]>("admin_receita_assinantes", c)) ?? [];
    cacheAssinantes = dono ? { em: Date.now(), email: dono, dados } : null;
    return dados;
  } catch (e) {
    cacheAssinantes = null;
    throw e;
  }
}

export interface FiltroFaturas { status: string; de: string | null; ate: string | null; moeda: string | null; busca: string }
export interface PaginaFaturas { total: number; somas: { moeda: string | null; pago: number | null; qtd: number }[]; linhas: Cobranca[] }

export const lerFaturas = (c: Creds, f: FiltroFaturas, limite: number, deslocamento: number) =>
  chamar<PaginaFaturas>("admin_receita_faturas", {
    ...c, _status: f.status, _de: f.de, _ate: f.ate, _moeda: f.moeda, _busca: f.busca.trim(), _limite: limite, _deslocamento: deslocamento,
  });

export const lerUso = (c: Creds, dias = 30) => chamar<{ dias: number; ferramentas: { ferramenta: string; usos: number; pessoas: number }[] }>("admin_receita_uso", { ...c, _dias: dias });

export interface Ficha {
  email: string; assinante: Assinante | null; cobrancas: Cobranca[];
  eventos: { evento: string; classe: string; ocorreu_em: string; origem: string }[];
  ferramentas: { ferramenta: string; usos: number; ultimo: string }[];
  uso_por_dia: { dia: string; usos: number }[];
  emails: { criado_em: string; tipo: string; assunto: string; status: string; origem: string }[];
  aparelhos_push: number | null;
}
export const lerFicha = (c: Creds, email: string) => chamar<Ficha>("admin_receita_cliente", { ...c, _email: email });

export const textoDaFalha = (f: Falha) =>
  f === "acesso" ? "A sessão de admin expirou. Entre de novo."
    : f === "tentativas" ? "Muitas tentativas de senha seguidas. Espere 15 minutos e tente de novo."
    : f === "sem_sql" ? "O banco ainda não tem o setor Receita (falta rodar o SQL de 27/12). Nada foi perdido."
      : "Sem conexão com o servidor agora. Tente de novo daqui a pouco.";

/** Consumo da pessoa (etapa 2, migração 20261228010000). Sem o SQL: ErroReceita("sem_sql") e a ficha segue sem a aba. */
export const lerConsumo = (c: Creds, email: string) => chamar<Consumo>("admin_receita_consumo", { ...c, _email: email });
