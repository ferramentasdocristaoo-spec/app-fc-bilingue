/**
 * Registro mínimo de uso (28/12/2026, Jafé) — alimenta a ficha do cliente no Admin (Receita → Consumo).
 *
 * PRIVACIDADE: grava só QUE a pessoa fez algo e quando (ex.: "esboço montado"). Nunca o conteúdo
 * (tema do sermão, anotação, pedido de oração, versículo buscado). O único detalhe aceito é o capítulo da
 * Jornada concluído ("genesis:5"), e o servidor recusa qualquer outro formato.
 *
 * Nunca atrapalha o app: tudo é "dispara e esquece". Sem internet, banco sem a função (SQL ainda não
 * publicado) ou erro: o app segue normal e a fila pequena é descartada.
 */
import { supabase } from "@/integrations/supabase/client";

export type AcaoUso =
  | "esboco_montado" | "esboco_salvo" | "pdf_gerado" | "versiculo_analisado" | "devocional_gerado"
  | "promessa_garimpada" | "nome_pesquisado" | "capitulo_concluido" | "anotacao_salva" | "mural_pedido" | "mural_orou";

interface EventoUso {
  acao: AcaoUso | "sessao";
  detalhe?: string;
  ia_gerada?: boolean;
  sessao?: string;
  aparelho?: string;
  sistema?: string;
  instalado?: boolean;
  duracao_seg?: number;
}

/** Ação de IA → nome do registro (use-ai chama com a ação da função ai-assistant). */
export const ACAO_DA_IA: Record<string, AcaoUso> = {
  "gerar-esboco": "esboco_montado",
  "raio-x": "versiculo_analisado",
  devocional: "devocional_gerado",
  garimpo: "promessa_garimpada",
  nomes: "nome_pesquisado",
};

const AUTH_KEY = "fc-sermon-auth-email"; // mesmo de use-auth (evita importar o React aqui)
const SESSAO_KEY = "fc-uso-sessao";
const FIM_DA_SESSAO_MS = 30 * 60_000; // 30 min fora do app = sessão nova
const MAX_FILA = 20;
const ESPERA_MS = 2_000;

let fila: EventoUso[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let desligado = false; // banco sem a função: não insiste até recarregar

const emailAtual = (): string | null => {
  try { return localStorage.getItem(AUTH_KEY); } catch { return null; }
};

async function enviar() {
  timer = null;
  const lote = fila.splice(0, MAX_FILA);
  const email = emailAtual();
  if (!lote.length || !email || desligado) return;
  try {
    const { error } = await (supabase.rpc as unknown as (n: string, a: Record<string, unknown>) => Promise<{ error: { code?: string; message?: string } | null }>)(
      "registrar_uso", { _email: email, _eventos: lote },
    );
    if (error && /PGRST202|42883|Could not find the function/i.test(`${error.code ?? ""} ${error.message ?? ""}`)) desligado = true;
  } catch { /* sem internet: descarta */ }
  if (fila.length) agendar();
}

function agendar(imediato = false) {
  if (imediato) { if (timer) clearTimeout(timer); void enviar(); return; }
  if (!timer) timer = setTimeout(() => void enviar(), ESPERA_MS);
}

function enfileirar(e: EventoUso, imediato = false) {
  if (desligado || !emailAtual()) return;
  if (fila.length >= MAX_FILA) fila.shift();
  fila.push(e);
  agendar(imediato);
}

/** Registra que a pessoa fez algo. Nunca lança erro. */
export function registrarUso(acao: AcaoUso, extra: { detalhe?: string; iaGerada?: boolean } = {}) {
  try {
    const e: EventoUso = { acao };
    if (acao === "capitulo_concluido" && extra.detalhe && /^[a-z0-9-]{1,30}:[0-9]{1,3}$/.test(extra.detalhe)) e.detalhe = extra.detalhe;
    if (typeof extra.iaGerada === "boolean") e.ia_gerada = extra.iaGerada;
    const s = lerSessao();
    if (s) e.sessao = s.id;
    enfileirar(e);
  } catch { /* nunca atrapalha */ }
}

const ultimaVez = new Map<string, number>();
/** Registra no máximo uma vez por janela (ex.: anotação salva a cada tecla conta 1 por capítulo a cada 30 min). */
export function registrarUmaVez(chave: string, acao: AcaoUso, janelaMs: number, extra: { detalhe?: string } = {}) {
  const agora = Date.now();
  const k = `${emailAtual() ?? ""}|${chave}`;
  if (agora - (ultimaVez.get(k) ?? 0) < janelaMs) return;
  ultimaVez.set(k, agora);
  registrarUso(acao, extra);
}

// ---------------------------------------------------------------------------------------------------
// Sessão: início, aparelho e duração aproximada (só o tempo com o app visível).
// ---------------------------------------------------------------------------------------------------

interface Sessao { id: string; email?: string; inicio: number; visivelMs: number; ultimo: number }
/** Teto por trecho somado: o pulso é de 5 min; aba esquecida aberta ou computador que hibernou não vira horas. */
const MAX_TRECHO_MS = 6 * 60_000;

function lerSessao(): Sessao | null {
  try {
    const s = JSON.parse(localStorage.getItem(SESSAO_KEY) || "null") as Sessao | null;
    return s && typeof s.id === "string" ? s : null;
  } catch { return null; }
}
function gravarSessao(s: Sessao) {
  try { localStorage.setItem(SESSAO_KEY, JSON.stringify(s)); } catch { /* modo privado */ }
}

const novoId = () => {
  try { return crypto.randomUUID().replace(/-/g, "").slice(0, 20); }
  catch { return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`; }
};

/** Tipo de aparelho e sistema pelo navegador (só a categoria, nada que identifique o aparelho). */
export function descreverAparelho(ua: string, toque: boolean, largura: number): { aparelho: "celular" | "tablet" | "computador"; sistema: string } {
  const u = ua.toLowerCase();
  const ipad = /ipad/.test(u) || (/macintosh/.test(u) && toque);
  const sistema = /iphone|ipad|ipod/.test(u) || ipad ? "iphone" : /android/.test(u) ? "android" : /windows/.test(u) ? "windows"
    : /mac os|macintosh/.test(u) ? "mac" : /linux|cros/.test(u) ? "linux" : "outro";
  const aparelho = ipad || (/android/.test(u) && !/mobile/.test(u)) ? "tablet"
    : /iphone|ipod|mobile/.test(u) || (toque && largura < 700) ? "celular" : "computador";
  return { aparelho, sistema };
}

const instalado = () => {
  try { return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as Navigator & { standalone?: boolean }).standalone === true; }
  catch { return false; }
};

function eventoSessao(s: Sessao): EventoUso {
  const { aparelho, sistema } = descreverAparelho(navigator.userAgent || "", (navigator.maxTouchPoints ?? 0) > 0, window.innerWidth || 0);
  return { acao: "sessao", sessao: s.id, aparelho, sistema, instalado: instalado(), duracao_seg: Math.round(s.visivelMs / 1000) };
}

/**
 * Liga o acompanhamento de sessão (chamar uma vez quando a pessoa está logada). Devolve a função de desligar.
 * Sessão nova quando o app volta depois de 30 min fora; a duração é atualizada ao sair (ou a cada 5 min).
 */
export function acompanharSessao(): () => void {
  let visivelDesde = document.visibilityState === "visible" ? Date.now() : 0;
  let s = lerSessao();
  const abrir = () => {
    const agora = Date.now();
    // Sessão nova: a primeira, depois de 30 min fora, ou outra conta no mesmo aparelho.
    if (!s || agora - s.ultimo > FIM_DA_SESSAO_MS || s.email !== (emailAtual() ?? undefined)) {
      s = { id: novoId(), email: emailAtual() ?? undefined, inicio: agora, visivelMs: 0, ultimo: agora };
      gravarSessao(s);
      enfileirar(eventoSessao(s), true);
    }
  };
  const acumular = () => {
    if (!s || !visivelDesde) return;
    const agora = Date.now();
    s.visivelMs += Math.min(Math.max(0, agora - visivelDesde), MAX_TRECHO_MS);
    s.ultimo = agora;
    visivelDesde = document.visibilityState === "visible" ? agora : 0;
    gravarSessao(s);
  };
  const aoMudar = () => {
    if (document.visibilityState === "visible") {
      abrir();
      visivelDesde = Date.now();
    } else {
      acumular();
      visivelDesde = 0;
      if (s) enfileirar(eventoSessao(s), true);
    }
  };
  if (document.visibilityState === "visible") abrir();
  const pulso = setInterval(() => {
    if (document.visibilityState !== "visible" || !s) return;
    // Parado tempo demais (hibernou, aba esquecida): fecha essa e começa outra, em vez de somar.
    if (Date.now() - s.ultimo > FIM_DA_SESSAO_MS) { s = null; visivelDesde = Date.now(); abrir(); return; }
    acumular();
    enfileirar(eventoSessao(s));
  }, 5 * 60_000);
  document.addEventListener("visibilitychange", aoMudar);
  return () => {
    clearInterval(pulso); document.removeEventListener("visibilitychange", aoMudar); acumular();
    // Saiu da conta: a próxima pessoa no aparelho começa do zero.
    if (!emailAtual()) { try { localStorage.removeItem(SESSAO_KEY); } catch { /* ignora */ } }
  };
}

/** Só para testes. */
export const __uso = {
  reiniciar: () => { fila = []; if (timer) clearTimeout(timer); timer = null; desligado = false; ultimaVez.clear(); },
  fila: () => fila.slice(),
  enviarAgora: () => enviar(),
};
