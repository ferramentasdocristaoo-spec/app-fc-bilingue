// Versão nova do app (29/12/2026, Jafé). Antes o app só procurava versão ao CARREGAR a página (registerSW.js) e nunca
// recarregava: no iPhone o app instalado volta da memória sem carregar nada e ficava dias na versão antiga.
// Agora procura ao abrir, ao voltar para a tela, ao voltar a internet e de hora em hora.
//  · Ninguém perde nada: só recarrega sozinho em tela segura, sem campo preenchido, sem IA/áudio em curso e sem a pessoa
//    ter tocado na tela desde que voltou. Fora isso aparece um aviso discreto ("Nova versão: atualizar").
//  · A versão nova espera (não troca os arquivos por baixo) até o app liberar: ver "versao-nova?" em public/push-sw.js.
//  · O endereço do service worker continua /sw.js: push, cache offline e login não mudam.
export type EstadoVersao = { nova: boolean; aplicando: boolean };

export const VERSAO: { id: string; em: string } = { id: __FC_VERSAO__, em: __FC_VERSAO_EM__ };

const TELAS_SEGURAS = /^\/(jornada|livraria)?\/?$/;
/** No Admin, só as telas de abertura (nas outras há filtro, lista rolada, envio ou geração em andamento). */
const ABAS_SEGURAS = /^(|#dashboard|#receita)$/;
const PROCURAR_A_CADA_MS = 60 * 60_000;
const INTERVALO_MINIMO_MS = 20_000;

let estado: EstadoVersao = { nova: false, aplicando: false };
const ouvintes = new Set<() => void>();
const mudar = (e: Partial<EstadoVersao>) => { estado = { ...estado, ...e }; ouvintes.forEach((f) => f()); };
export const lerEstadoVersao = () => estado;
export const ouvirVersao = (f: () => void) => { ouvintes.add(f); return () => { ouvintes.delete(f); }; };

let trabalhos = 0;
/** Marca um trabalho em curso (ex.: geração da IA): enquanto houver um, o app não recarrega sozinho. */
export function iniciarTrabalho(): () => void {
  trabalhos++;
  let feito = false;
  return () => { if (!feito) { feito = true; trabalhos--; } };
}

/** Há algo que a pessoa perderia se a página recarregasse agora? */
export function ocupado(doc: Document = document, loc: { pathname: string; hash: string } = window.location): boolean {
  if (trabalhos > 0) return true;
  const segura = loc.pathname.startsWith("/fc-control-panel") ? ABAS_SEGURAS.test(loc.hash) : TELAS_SEGURAS.test(loc.pathname);
  if (!segura) return true; // leitura, Oficina, Raio-X, formulários…
  if (window.speechSynthesis?.speaking) return true;
  if (doc.querySelector('[role="dialog"], [role="alertdialog"], [data-editando]')) return true;
  const foco = doc.activeElement;
  if (foco && foco.matches("input, textarea, select, [contenteditable='true']")) return true;
  return [...doc.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")]
    .some((c) => !["checkbox", "radio", "hidden", "submit", "button", "range"].includes(c.type) && c.value.trim() !== "");
}

let registro: ServiceWorkerRegistration | null = null;
let tocou = false; // tocou na tela desde que abriu/voltou
let ultimaProcura = 0;
let recarregando = false;

/** Recarrega UMA vez, quando a versão nova assumir. */
function aplicar() {
  if (estado.aplicando) return;
  mudar({ aplicando: true });
  const esperando = registro?.waiting;
  if (!esperando) { recarregar(); return; }
  esperando.postMessage({ type: "SKIP_WAITING" });
  // Se o aviso de troca não vier (raro no iOS), recarrega assim mesmo.
  setTimeout(recarregar, 4000);
}
function recarregar() {
  if (recarregando) return;
  recarregando = true;
  window.location.reload();
}
/** Toque em "Atualizar": a pessoa escolheu, então vale em qualquer tela. */
export const atualizarAgora = aplicar;

/** Troca sem perguntar, no máximo uma vez a cada 10 min: se a troca falhar, fica o aviso (nunca um vai e volta de recargas). */
async function aplicarSozinho(): Promise<void> {
  const K = "fc-versao-auto";
  const cedo = () => Date.now() - Number(sessionStorage.getItem(K) ?? 0) < 10 * 60_000;
  try {
    if (ocupado() || cedo() || (await outraAbaOcupada()) || ocupado() || cedo()) return;
    sessionStorage.setItem(K, String(Date.now()));
  } catch { return; }
  aplicar();
}

// A troca vale para todas as abas do app: antes de trocar sozinha, pergunta se alguma está em uso.
let canal: BroadcastChannel | null = null;
let ouvirResposta: (() => void) | null = null;
function outraAbaOcupada(): Promise<boolean> {
  if (!canal) return Promise.resolve(false);
  return new Promise((ok) => {
    const t = setTimeout(() => { ouvirResposta = null; ok(false); }, 400);
    ouvirResposta = () => { clearTimeout(t); ouvirResposta = null; ok(true); };
    canal!.postMessage("posso-trocar?");
  });
}

function chegouVersao() {
  if (!estado.nova) mudar({ nova: true });
  if (!tocou) void aplicarSozinho();
}

function vigiar(sw: ServiceWorker | null) {
  if (!sw) return;
  const ver = () => {
    // Sem controller = primeira instalação (não há versão antiga na tela).
    if (sw.state === "installed" && navigator.serviceWorker.controller) chegouVersao();
  };
  sw.addEventListener("statechange", ver);
  ver();
}

export async function procurarVersao(forcar = false): Promise<void> {
  if (!registro || (!forcar && Date.now() - ultimaProcura < INTERVALO_MINIMO_MS)) return;
  ultimaProcura = Date.now();
  try { await registro.update(); } catch { /* sem internet: tenta na próxima volta */ }
}

/** Botão do Admin: procura agora. "atualizando" (vai recarregar), "em-dia" ou "sem-rede". */
export async function procurarEAtualizar(): Promise<"atualizando" | "em-dia" | "sem-rede"> {
  if (registro?.waiting) { aplicar(); return "atualizando"; }
  let noAr: string | null = null;
  try {
    const r = await fetch(`/versao.json?t=${Date.now()}`, { cache: "no-store" });
    noAr = ((await r.json()) as { id?: string }).id ?? null;
  } catch { return "sem-rede"; }
  await procurarVersao(true);
  if (noAr && noAr !== VERSAO.id) {
    // A versão nova está baixando: espera ela ficar pronta (até 30 s).
    for (let i = 0; i < 60 && !registro?.waiting; i++) await new Promise((ok) => setTimeout(ok, 500));
    aplicar();
    return "atualizando";
  }
  return "em-dia";
}

export function iniciarAtualizacao() {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const sw = navigator.serviceWorker;
  const tinhaVersao = !!sw.controller;
  const marcarToque = () => { tocou = true; };
  for (const e of ["pointerdown", "keydown"]) window.addEventListener(e, marcarToque, { passive: true, capture: true });

  // O service worker desta página pergunta se pode trocar já: aqui a resposta é "espera", e quem decide é aplicar().
  sw.addEventListener("message", (e: MessageEvent) => {
    if ((e.data as { tipo?: string } | null)?.tipo === "versao-nova?") e.ports[0]?.postMessage("espera");
  });
  if (typeof BroadcastChannel !== "undefined") {
    canal = new BroadcastChannel("fc-versao");
    canal.onmessage = (e) => {
      if (e.data === "posso-trocar?") { if (ocupado() || (tocou && document.visibilityState === "visible")) canal?.postMessage("espera"); }
      else if (e.data === "espera") ouvirResposta?.();
    };
  }
  // Trocou de versão (nesta aba ou em outra): recarrega se foi pedido ou se nada se perde; senão, avisa.
  sw.addEventListener("controllerchange", () => {
    if (!tinhaVersao && !estado.nova) return;
    if (estado.aplicando || (!tocou && !ocupado())) recarregar();
    else mudar({ nova: true });
  });
  // Pedaço do app que já não existe no servidor (a página ficou velha): oferece a atualização.
  window.addEventListener("vite:preloadError", () => mudar({ nova: true }));

  const voltou = () => {
    if (document.visibilityState !== "visible") {
      // Foi para o fundo com a versão pronta e nada a perder: troca enquanto ninguém olha.
      if (estado.nova) void aplicarSozinho();
      return;
    }
    tocou = false;
    if (estado.nova) void aplicarSozinho();
    void procurarVersao();
  };
  document.addEventListener("visibilitychange", voltou);
  window.addEventListener("pageshow", (e) => { if (e.persisted) voltou(); });
  window.addEventListener("online", () => void procurarVersao());
  setInterval(() => { if (document.visibilityState === "visible") void procurarVersao(); }, PROCURAR_A_CADA_MS);

  const registrar = () => {
    sw.register("/sw.js", { scope: "/", updateViaCache: "none" }).then((r) => {
      registro = r;
      ultimaProcura = Date.now(); // registrar já procura
      r.addEventListener("updatefound", () => vigiar(r.installing));
      if (r.waiting && sw.controller) chegouVersao(); else vigiar(r.installing);
    }).catch(() => { /* navegador sem suporte ou sem internet: o app segue */ });
  };
  if (document.readyState === "complete") registrar(); else window.addEventListener("load", registrar, { once: true });
}
