// Servidor simulado da prévia: as telas e o login são os de verdade; o banco é esta memória. Nada sai do aparelho, nenhum e-mail sai.
import { marcarTourVisto } from "../../src/lib/tour";
import { supabase as base, usarCaso } from "../previa-assinatura/supabase-falso";

export const ANA = "ana.exemplo@exemplo.com";
const MIN = 60_000, DIA = 86_400_000, antes = (ms: number) => new Date(Date.now() - ms).toISOString(), dia = (n: number) => new Date(Date.now() + n * DIA - 3 * 3_600_000).toISOString().slice(0, 10);
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1", MAC = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36";
const d = (id: string, sistema: string, navegador: string, uso: number, x: object = {}) => {
  const tipo = sistema === "ipad" ? "tablet" : ["windows", "mac"].includes(sistema) ? "computador" : "celular";
  return { id, grupo: tipo === "computador" ? "computador" : "celular", tipo, sistema, navegador, instalado: false, temporario: false, confirmado: true, desde: antes(40 * DIA), ultimo_uso: antes(uso), bloqueado_em: null as string | null, este: false, ...x };
};
type D = ReturnType<typeof d>;
export type Cena = "entrar" | "quarto" | "computador" | "sem-email" | "ja-conectado" | "desconectado" | "bloqueado" | "perfil" | "dispositivos" | "aviso-app" | "aviso-link" | "plano-bonus" | "plano-mensal" | "plano-cancelado" | "faixa-renova" | "faixa-termina" | "faixa-neutra" | "admin";
let lista: D[] = [], bloqueados: D[] = [], avisos: { id: string; em: string; aparelho: D }[] = [], dentro = true, semEmail = false, vencimento: object | null = null, datas: object | null = null, acesso: { plano: string; fim: string } | null = null, renova = "sim", respondido: string | null = null, registro: object[] = [];

export function usarCena(c: Cena) {
  usarCaso("com-foto");
  for (const k of Object.keys(localStorage)) if (!/theme|lang|font|tour|install|i18n/i.test(k)) localStorage.removeItem(k);
  marcarTourVisto(ANA, "pulou"); // o passeio do primeiro acesso cobriria a prévia
  document.cookie = "fc-temporario=; path=/; max-age=0";
  const login = ["entrar", "quarto", "computador", "sem-email"].includes(c);
  const pc = c === "computador" || c === "admin";
  Object.defineProperty(navigator, "userAgent", { value: pc ? MAC : IPHONE, configurable: true });
  Object.defineProperty(navigator, "maxTouchPoints", { value: pc ? 0 : 5, configurable: true });
  const novo = d("novo", "android", "chrome", 3 * MIN, { desde: antes(3 * MIN) });
  lista = [d("eu", "iphone", "safari", 0, { instalado: true }), d("tab", "ipad", "safari", 2 * DIA), d("pc", "windows", "chrome", 5 * 60 * MIN)];
  if (["entrar", "sem-email"].includes(c)) lista = lista.filter((x) => x.id !== "eu");
  if (["quarto"].includes(c)) lista = [d("and", "android", "chrome", 3 * DIA), d("tab", "ipad", "safari", 20 * DIA), d("pc", "windows", "chrome", 5 * 60 * MIN)];
  if (c === "computador") lista = [d("eu", "iphone", "safari", DIA, { instalado: true })];
  if (["dispositivos", "aviso-app", "aviso-link", "admin"].includes(c)) lista = [...lista.filter((x) => x.id !== "tab"), novo];
  bloqueados = []; respondido = null;
  avisos = ["dispositivos", "aviso-app"].includes(c) ? [{ id: "v", em: antes(3 * MIN), aparelho: novo }] : [];
  registro = [{ em: antes(3 * MIN), acao: "entrou", aparelho: "android/chrome", quem: "codigo", motivo: null }, { em: antes(9 * DIA), acao: "liberou", aparelho: null, quem: "suporte@exemplo.com", motivo: "O código não chegou no e-mail" }, { em: antes(40 * DIA), acao: "ja_conectado", aparelho: "iphone/safari/app", quem: "cliente", motivo: null }];
  semEmail = c === "sem-email"; dentro = !["desconectado", "bloqueado"].includes(c);
  acesso = { plano: "br_mensal", fim: dia(21) }; datas = { inicio: dia(-9), fim: dia(21), cobranca: dia(21), bonus: null }; renova = "sim"; vencimento = null;
  if (c === "plano-bonus") { acesso = { plano: "br_12m", fim: dia(389) }; datas = { inicio: dia(-3), fim: dia(389), cobranca: dia(362), bonus: 27 }; }
  if (c === "plano-cancelado" || c === "faixa-termina") { acesso = { plano: "br_3m", fim: dia(3) }; datas = { inicio: dia(-88), fim: dia(3), cobranca: null, bonus: null }; renova = "nao"; }
  if (c === "faixa-renova") { acesso = { plano: "br_12m", fim: dia(7) }; datas = { inicio: dia(-358), fim: dia(7), cobranca: dia(7), bonus: null }; vencimento = { tipo: "renova", data: dia(7), dias: 7, etapa: 7 }; }
  if (c === "faixa-termina") vencimento = { tipo: "termina", data: dia(3), dias: 3, etapa: 3 };
  if (c === "faixa-neutra") { acesso = { plano: "br_6m", fim: dia(7) }; datas = { inicio: dia(-174), fim: dia(7), cobranca: null, bonus: null }; renova = "pix"; vencimento = { tipo: "neutro", data: dia(7), dias: 7, etapa: 7 }; }
  const chave = "0".repeat(64);
  if (!login) localStorage.setItem("fc-sermon-auth-email", ANA);
  if (!login && c !== "ja-conectado") { localStorage.setItem("fc-dispositivo", JSON.stringify({ email: ANA, chave, registrado: true })); localStorage.setItem("fc-login-codigo", "true"); localStorage.setItem("fc-assinatura-chave", JSON.stringify({ email: ANA, chave })); }
  statusFora = c === "bloqueado" ? "bloqueado" : "codigo"; confirmado = c !== "ja-conectado";
}
let statusFora = "codigo", confirmado = true;
const tirar = (id: string | null) => { const n = lista.length; lista = lista.filter((x) => (id ? x.id !== id : x.id === "eu")); avisos = avisos.filter((a) => lista.some((x) => x.id === a.aparelho.id)); return n - lista.length; };
const responder = (r: string) => { respondido = r; avisos = []; if (r === "nao") { const n = lista.find((x) => x.id === "novo"); if (n) { bloqueados = [{ ...n, bloqueado_em: new Date().toISOString() }]; lista = lista.filter((x) => x !== n); } } };
const minhas = () => lista.map((x) => ({ ...x, este: x.id === "eu" }));
const rpcs: Record<string, (a: Record<string, unknown>) => unknown> = {
  app_access_info: () => ({ status: "ok", plan: acesso!.plano, expires_at: `${acesso!.fim}T23:59:59-03:00`, idiomas_liberados: false, idiomas_extras: [] }),
  login_exige_codigo: () => true,
  aparelho_abrir: () => dentro ? { exigir: true, status: "ok", confirmado, avisos } : { exigir: true, status: statusFora },
  meus_aparelhos: () => ({ aparelhos: minhas(), bloqueados, avisos, max: { celular: 2, computador: 1 }, dias_computador: 30 }),
  aparelho_desconectar: (a) => tirar(a._id as string | null), aparelho_desbloquear: () => { bloqueados = []; return true; }, aparelho_sair: () => true,
  aparelho_responder: (a) => { responder(a._resposta as string); return true; },
  aparelho_aviso: (a) => { if (a._resposta) responder(a._resposta as string); return respondido ? { status: "respondido", resposta: respondido } : { status: "aberto", em: antes(3 * MIN), email: "a***@exemplo.com", aparelho: lista.find((x) => x.id === "novo") }; },
  perfil_abrir: () => true, meu_plano: () => datas, aviso_vencimento: () => ({ ligado: !!vencimento, confirmado: true, aviso: vencimento, etapas: [7, 3, 1] }),
  admin_aparelhos: () => ({ exigir: true, transicao_ate: new Date(Date.now() + 20 * DIA).toISOString(), max: { celular: 2, computador: 1 }, aparelhos: lista, bloqueados, registro }),
  admin_aparelho_tirar: (a) => { registro.unshift({ em: new Date().toISOString(), acao: "desconectou", aparelho: null, quem: "suporte@exemplo.com", motivo: null }); if (!a._id) { const n = lista.length; lista = []; return n; } return tirar(a._id as string); },
  admin_liberar_entrada: (a) => { registro.unshift({ em: new Date().toISOString(), acao: "liberou", aparelho: null, quem: "suporte@exemplo.com", motivo: a._motivo }); return { codigo: "123456", minutos: 60 }; },
};
export const supabase = {
  ...base,
  rpc: async (n: string, a: Record<string, unknown> = {}) => {
    await new Promise((ok) => setTimeout(ok, 120));
    if (rpcs[n]) return { data: structuredClone(rpcs[n](a)), error: null };
    const r = await base.rpc(n, a);
    return n === "minha_assinatura" ? { data: { ...(r.data as object), plano: acesso!.plano, sku: "KS10594", moeda: "BRL", meses: null, renova }, error: null } : r;
  },
  functions: { invoke: async (n: string, o: { body: Record<string, unknown> }) => {
    const b = o.body;
    if (n !== "minha-assinatura") return base.functions.invoke(n, o as never);
    await new Promise((ok) => setTimeout(ok, 400));
    const r = (data: object) => ({ data, error: null });
    if (b.acao === "pedir") return r(semEmail ? { ok: false, erro: "limite", detalhe: "limite" } : { ok: true });
    if (b.codigo !== "123456") return r({ ok: false, erro: "errado" });
    for (const id of (b.tirar as string[]) ?? []) tirar(id);
    const ap = b.aparelho as { tipo: string; sistema: string; navegador: string; temporario: boolean }, grupo = ap.tipo === "computador" ? "computador" : "celular", doGrupo = lista.filter((x) => x.grupo === grupo), max = grupo === "computador" ? 1 : 2;
    if (doGrupo.length >= max) return r({ ok: false, erro: "cheio", grupo, max, faltam: doGrupo.length - max + 1, aparelhos: doGrupo });
    lista = [d("eu", ap.sistema, ap.navegador, 0, { temporario: ap.temporario }), ...lista.filter((x) => x.id !== "eu")]; dentro = true; confirmado = true;
    return r({ ok: true });
  } },
};
