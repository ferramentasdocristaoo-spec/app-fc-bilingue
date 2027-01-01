/**
 * Dispositivos conectados e login com código (01/01/2027, Jafé). Quem decide tudo é o servidor (migração 20270102010000):
 * aqui só ficam a chave deste dispositivo e o que o navegador já informa (sistema, navegador e tipo; nada que identifique a pessoa).
 * Com o login por código desligado no servidor, nada disto muda o app.
 */
import { supabase } from "@/integrations/supabase/client";
import { chaveDoAparelho, confirmarCodigo, guardarChave, type ErroCodigo } from "@/lib/minha-assinatura";

export interface Dispositivo {
  id: string; grupo: "celular" | "computador"; tipo: string; sistema: string; navegador: string; instalado: boolean; temporario: boolean;
  confirmado: boolean; desde: string; ultimo_uso: string; bloqueado_em: string | null; este: boolean;
}
export interface Aviso { id: string; em: string; aparelho: Dispositivo }
export interface MeusDispositivos { aparelhos: Dispositivo[]; bloqueados: Dispositivo[]; avisos: Aviso[]; max: { celular: number; computador: number }; dias_computador: number }

type Resposta = { data: unknown; error: { code?: string; message?: string } | null };
const rpc = (nome: string, args: Record<string, unknown> = {}) => (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<Resposta>)(nome, args);
const semSql = (e: Resposta["error"]) => e?.code === "PGRST202" || e?.code === "42883";

// ---------- Guardado neste dispositivo ----------
const KEY = "fc-dispositivo", PROVA_KEY = "fc-dispositivo-prova", BLOQUEADO_KEY = "fc-dispositivo-bloqueado", LIGADO_KEY = "fc-login-codigo", COOKIE = "fc-temporario";
/** registrado = o servidor já conhece a chave. Antes disso ela fica guardada para repetir o pedido se a resposta se perder. */
interface Guardado { email: string; chave: string; registrado: boolean; temporario?: boolean; em?: number }
const ler = <T,>(k: string): T | null => { try { return JSON.parse(localStorage.getItem(k) ?? "null") as T | null; } catch { return null; } };
const gravar = (k: string, v: unknown) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); } catch { /* modo privado */ } };
const novaChave = () => [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, "0")).join("");
const guardado = (email: string) => { const g = ler<Guardado>(KEY); return g?.email === email ? g : null; };

/** Chave para a IA, a biblioteca e a notificação. null = login por código desligado (ou ainda não conferido). */
export function chaveDoDispositivo(email?: string | null): string | null {
  const g = ler<Guardado>(KEY);
  return g?.registrado && (!email || g.email === email) ? g.chave : null;
}
/** O login por código estava ligado na última conferência (mostra a aba Meus dispositivos também sem internet). */
export const codigoLigado = () => ler<boolean>(LIGADO_KEY) === true;

/** Saiu da conta: nada dela fica aqui. A marca de bloqueado fica, para o servidor reconhecer este dispositivo. */
export const esquecerDispositivo = () => { gravar(KEY, null); gravar(PROVA_KEY, null); document.cookie = `${COOKIE}=; path=/; max-age=0`; };
/** Botão Sair: libera a vaga no servidor. Sem internet, a vaga fica até a pessoa desconectar pela lista. */
export function sairDoDispositivo() {
  const chave = chaveDoDispositivo();
  esquecerDispositivo();
  if (chave) void Promise.resolve(rpc("aparelho_sair", { _chave: chave })).catch(() => {});
}

/**
 * Prova de que este dispositivo já era usado: o número de sessão do registro de uso, aleatório e já conhecido do servidor.
 * O login com código, quando for ligado, reconhece por ele quem já estava conectado. Guarda o primeiro, que é o mais antigo.
 */
export function guardarProva(email: string) {
  const s = ler<{ id?: string; email?: string }>("fc-uso-sessao");
  if (!s?.id || (s.email && s.email !== email)) return;
  const p = ler<{ email: string; ids: string[] }>(PROVA_KEY);
  const ids = p?.email === email ? p.ids : [];
  if (!ids.includes(s.id)) gravar(PROVA_KEY, { email, ids: [...ids.slice(0, 1), s.id] });
}

// ---------- "Este computador não é meu" ----------
const ALHEIO_MS = 12 * 60 * 60 * 1000;
/** O cookie de sessão some quando o navegador fecha. Sem ele (ou passadas 12 h), a sessão emprestada acabou. */
export function emprestadoAcabou(): boolean {
  const g = ler<Guardado>(KEY);
  return !!g?.temporario && (!document.cookie.includes(`${COOKIE}=1`) || Date.now() - (g.em ?? 0) > ALHEIO_MS);
}

// ---------- O que o navegador informa ----------
export function descrever(ua: string, pontosDeToque: number): { sistema: string; tipo: "celular" | "tablet" | "computador"; navegador: string } {
  // O iPad se apresenta como Mac, e o Android em "site para computador", como Linux: o toque denuncia os dois (nenhum Mac tem tela de toque).
  const ipad = /iPad/.test(ua) || (/Macintosh/.test(ua) && pontosDeToque > 1);
  const android = /Android/.test(ua) || (/Linux/.test(ua) && pontosDeToque > 1 && !/CrOS/.test(ua));
  const sistema = ipad ? "ipad" : /iPhone|iPod/.test(ua) ? "iphone" : android ? "android" : /Windows/.test(ua) ? "windows" : /Macintosh|Mac OS/.test(ua) ? "mac" : /Linux|CrOS/.test(ua) ? "linux" : "outro";
  const tipo = ipad || (/Android/.test(ua) && !/Mobile/.test(ua)) ? "tablet" : sistema === "iphone" || android || /Mobile/.test(ua) ? "celular" : "computador";
  const navegador = /Instagram/.test(ua) ? "instagram" : /FBAN|FBAV|FB_IAB/.test(ua) ? "facebook" : /SamsungBrowser/.test(ua) ? "samsung" : /Edg(e|A|iOS)?\//.test(ua) ? "edge" : /OPR\/|OPT\/|Opera/.test(ua) ? "opera"
    : /Firefox|FxiOS/.test(ua) ? "firefox" : /Chrome|CriOS/.test(ua) ? "chrome" : /Safari/.test(ua) ? "safari" : "outro";
  return { sistema, tipo, navegador };
}
export const esteNavegador = () => descrever(navigator.userAgent || "", navigator.maxTouchPoints ?? 0);
const instalado = () => { try { return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true; } catch { return false; } };
const info = (idioma: string, temporario = false) => ({ ...esteNavegador(), instalado: instalado(), idioma, temporario });

const SISTEMAS: Record<string, string> = { iphone: "iPhone", ipad: "iPad", android: "Android", windows: "Windows", mac: "Mac", linux: "Linux" };
const NAVEGADORES: Record<string, string> = { safari: "Safari", chrome: "Chrome", edge: "Edge", firefox: "Firefox", samsung: "Samsung Internet", opera: "Opera", instagram: "Instagram", facebook: "Facebook" };
/** "iPhone · Safari", "Android · aplicativo instalado". */
export function nomeDoDispositivo(a: Pick<Dispositivo, "sistema" | "navegador" | "tipo" | "instalado">, t: (k: string) => string): string {
  return [SISTEMAS[a.sistema] ?? t(a.tipo === "computador" ? "dispositivos.computador" : "dispositivos.celular"), a.instalado ? t("dispositivos.instalado") : NAVEGADORES[a.navegador]].filter(Boolean).join(" · ");
}

// ---------- Conferência ao abrir ----------
export type Abertura = { exigir: false } | { exigir: true; status: "codigo" | "desconectado" | "bloqueado" } | { exigir: true; status: "ok"; confirmado: boolean; avisos: Aviso[] };
const SEM_SQL_KEY = "fc-sem-dispositivos", SEM_SQL_MS = 10 * 60_000;

/** Lança em falha de rede: quem já estava dentro continua (o app abre sem internet). */
export async function abrirDispositivo(email: string, idioma: string): Promise<Abertura> {
  try { if (Date.now() - Number(sessionStorage.getItem(SEM_SQL_KEY)) < SEM_SQL_MS) return { exigir: false }; } catch { /* modo privado */ }
  const g: Guardado = guardado(email) ?? { email, chave: chaveDoAparelho(email) ?? novaChave(), registrado: false };
  gravar(KEY, g);
  const prova = ler<{ email: string; ids: string[] }>(PROVA_KEY);
  const { data, error } = await rpc("aparelho_abrir", { _chave: g.chave, _email: email, _provas: prova?.email === email ? prova.ids : [], _ap: info(idioma) });
  const esquecerRascunho = () => { if (!g.registrado && !guardado(email)?.registrado) gravar(KEY, null); };
  if (semSql(error)) { try { sessionStorage.setItem(SEM_SQL_KEY, String(Date.now())); } catch { /* modo privado */ } esquecerRascunho(); gravar(LIGADO_KEY, null); return { exigir: false }; }
  const d = data as { exigir?: boolean; status?: string; confirmado?: boolean; temporario?: boolean; avisos?: Aviso[] } | null;
  if (error || !d) throw new Error("rede");
  if (!d.exigir) { esquecerRascunho(); gravar(LIGADO_KEY, null); return { exigir: false }; }
  gravar(LIGADO_KEY, true);
  if (d.status === "ok") {
    if (guardado(email)?.chave === g.chave) { // não saiu da conta enquanto a resposta vinha
      gravar(KEY, { ...g, registrado: true });
      guardarChave(email, g.chave); // conectado basta para o Meu perfil; Meus dispositivos pede confirmado
    }
    return { exigir: true, status: "ok", confirmado: d.confirmado === true, avisos: d.avisos ?? [] };
  }
  if (d.status === "bloqueado") { gravar(BLOQUEADO_KEY, g.chave); return { exigir: true, status: "bloqueado" }; }
  return { exigir: true, status: g.registrado ? "desconectado" : "codigo" };
}

/** Falha de rede lança: melhor pedir para tentar de novo do que deixar entrar sem código. */
export async function exigeCodigo(): Promise<boolean> {
  const { data, error } = await rpc("login_exige_codigo");
  if (semSql(error)) return false;
  if (error) throw new Error("rede");
  return data === true;
}

// ---------- Entrar ----------
export interface Cheio { grupo: "celular" | "computador"; max: number; faltam: number; aparelhos: Dispositivo[] }
export type ErroEntrada = ErroCodigo | "bloqueado" | "sem_acesso";
export type Entrada = { ok: true } | { ok: false; desligado: true } | { ok: false; cheio: Cheio } | { ok: false; erro: ErroEntrada };
const ERROS = ["errado", "vencido", "limite", "bloqueado", "sem_acesso"];

export async function entrarNoDispositivo(email: string, prova: { codigo?: string; senha?: string }, idioma: string, { tirar = [], temporario = false }: { tirar?: string[]; temporario?: boolean } = {}): Promise<Entrada> {
  const g: Guardado = { ...(guardado(email) ?? { email, chave: novaChave(), registrado: false }), ...(temporario ? { temporario, em: Date.now() } : { temporario: undefined }) };
  gravar(KEY, g);
  let d: ({ ok?: boolean; erro?: string } & Partial<Cheio>) | null = null;
  try {
    const r = await supabase.functions.invoke("minha-assinatura", { body: { acao: "entrar", email, ...prova, chave: g.chave, anterior: ler<string>(BLOQUEADO_KEY) ?? undefined, aparelho: info(idioma, temporario), tirar } });
    if (!r.error) d = r.data as typeof d;
  } catch { /* sem rede */ }
  if (d?.ok) {
    if (temporario) document.cookie = `${COOKIE}=1; path=/; SameSite=Strict${location.protocol === "https:" ? "; Secure" : ""}`;
    gravar(KEY, { ...g, registrado: true }); gravar(LIGADO_KEY, true); gravar(BLOQUEADO_KEY, null);
    guardarChave(email, g.chave);
    return { ok: true };
  }
  if (d?.erro === "desligado") { gravar(KEY, null); return { ok: false, desligado: true }; }
  if (d?.erro === "cheio") return { ok: false, cheio: { grupo: d.grupo!, max: d.max!, faltam: d.faltam!, aparelhos: d.aparelhos ?? [] } };
  return { ok: false, erro: ERROS.includes(d?.erro ?? "") ? d!.erro as ErroEntrada : "envio" };
}

/** Código digitado dentro do Meu perfil: se este dispositivo já está na lista, ele passa a confirmado, com a mesma chave. */
export async function confirmarAqui(email: string, codigo: string, idioma: string): Promise<ErroCodigo | null> {
  if (chaveDoDispositivo(email)) {
    const g = guardado(email);
    const r = await entrarNoDispositivo(email, { codigo }, idioma, { temporario: g?.temporario });
    if (r.ok === true) return null;
    if ("erro" in r) return r.erro === "bloqueado" || r.erro === "sem_acesso" ? "envio" : r.erro;
    if ("cheio" in r) return "envio";
  }
  return confirmarCodigo(email, codigo);
}

// ---------- Meus dispositivos ----------
const comChave = (email: string) => chaveDoDispositivo(email) ?? chaveDoAparelho(email);
/** null = a chave não vale (a tela pede o código). Lança em falha de rede. */
export async function lerDispositivos(email: string): Promise<MeusDispositivos | null> {
  const { data, error } = await rpc("meus_aparelhos", { _chave: comChave(email) });
  if (error) throw new Error("rede");
  return data as MeusDispositivos | null;
}
const feito = async (nome: string, args: Record<string, unknown>) => { const { data, error } = await rpc(nome, args); if (error || data === null || data === false) throw new Error("rede"); };
/** id null = todos os outros. */
export const desconectar = (email: string, id: string | null) => feito("aparelho_desconectar", { _chave: comChave(email), _id: id });
export const desbloquear = (email: string, id: string) => feito("aparelho_desbloquear", { _chave: comChave(email), _id: id });
export const responderAviso = (email: string, id: string, resposta: "sim" | "nao") => feito("aparelho_responder", { _chave: comChave(email), _aviso: id, _resposta: resposta });

// ---------- Página do link "Foi você?" ----------
export type AvisoDoLink = { status: "aberto"; em: string; email: string; aparelho: Dispositivo } | { status: "respondido"; resposta: "sim" | "nao" } | { status: "vencido" };
export async function avisoDoLink(token: string, resposta: "sim" | "nao" | null = null): Promise<AvisoDoLink> {
  const { data, error } = await rpc("aparelho_aviso", { _token: token, _resposta: resposta });
  if (error || !data) throw new Error("rede");
  return data as AvisoDoLink;
}
