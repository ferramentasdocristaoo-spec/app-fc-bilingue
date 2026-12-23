/* Passo a passo de primeiro acesso (tour guiado).
   Guarda no aparelho, por e-mail, que a pessoa já viu (ou pulou) o passo a passo.
   O app ainda não tem tabela de perfil no Supabase; quando tiver, gravar também lá
   (ver PENDENTE-JARVIS.md). Reabrir: Menu → "Como usar o app" (dispara abrirTour()). */

/** Link do vídeo tutorial. Vazio = o botão "Ver vídeo tutorial" não aparece. Preencher quando o vídeo existir. */
export const VIDEO_TUTORIAL_URL: string = "";

const PREFIXO = "fc-tour-v1:";
const EVENTO = "fc:abrir-tour";

const chave = (email: string) => PREFIXO + email.trim().toLowerCase();

export function tourVisto(email: string | null | undefined): boolean {
  if (!email) return true; // sem login não há tour
  try { return localStorage.getItem(chave(email)) !== null; } catch { return true; }
}

export function marcarTourVisto(email: string | null | undefined, como: "fim" | "pulou" = "fim"): void {
  if (!email) return;
  try { localStorage.setItem(chave(email), JSON.stringify({ como, em: new Date().toISOString() })); } catch { /* sem armazenamento: mostra de novo na próxima vez */ }
}

/** Pede para o passo a passo abrir (usado pelo Menu e pelos Ajustes do computador). */
export function abrirTour(): void {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(EVENTO));
}

export function ouvirAbrirTour(fn: () => void): () => void {
  window.addEventListener(EVENTO, fn);
  return () => window.removeEventListener(EVENTO, fn);
}

export type Aparelho = "celular" | "computador";
export type Plataforma = "ios" | "android" | "outro";

export interface PassoTour {
  id: "etapas" | "oficina" | "raio-x" | "biblia" | "jornada" | "menu" | "instalar";
  /** Seletores do elemento destacado, em ordem de preferência; o primeiro visível ganha. Vazio = cartão no centro. */
  alvos: string[];
  /** Chave i18n do título (nome da área, o mesmo do app) e do texto. */
  titulo: string;
  texto: string;
}

export function passosDoTour(aparelho: Aparelho, plataforma: Plataforma, instalado: boolean): PassoTour[] {
  const cel = aparelho === "celular";
  const passos: PassoTour[] = [
    { id: "etapas", alvos: ['[data-tour="etapas"]'], titulo: "tour.etapas.titulo", texto: "tour.etapas.texto" },
    { id: "oficina", alvos: cel ? ['.bnav [data-tour="oficina"]'] : ['.dock [data-tour="oficina"]'], titulo: "sidebar.oficina.title", texto: "tour.oficina.texto" },
    { id: "raio-x", alvos: cel ? ['.trilha [data-tour="raio-x"]'] : ['.dock [data-tour="raio-x"]', '.trilha [data-tour="raio-x"]'], titulo: "sidebar.raioX.title", texto: "tour.raioX.texto" },
    { id: "biblia", alvos: cel ? ['.bnav [data-tour="biblia"]'] : ['.dock [data-tour="biblia"]'], titulo: "sidebar.biblia.title", texto: "tour.biblia.texto" },
    { id: "jornada", alvos: cel ? ['.bnav [data-tour="jornada"]'] : ['.dock [data-tour="jornada"]'], titulo: "journey.title", texto: "tour.jornada.texto" },
    {
      id: "menu",
      alvos: cel ? ['.bnav [data-tour="menu"]'] : ['.dock [data-tour="settings"]'],
      titulo: cel ? "dashboard.menu" : "dock.settings",
      texto: cel ? "tour.menu.textoCelular" : "tour.menu.textoComputador",
    },
  ];
  if (!instalado) {
    passos.push({
      id: "instalar",
      // iPhone: o caminho é o Compartilhar do Safari (fora do app), então o cartão fica no centro.
      alvos: cel && plataforma === "android" ? ['[data-tour="instalar"] button'] : [],
      titulo: "tour.instalar.titulo",
      texto: plataforma === "ios" ? "tour.instalar.textoIos" : plataforma === "android" ? "tour.instalar.textoAndroid" : "tour.instalar.textoComputador",
    });
  }
  return passos;
}

export function detectarPlataforma(): Plataforma {
  if (typeof navigator === "undefined") return "outro";
  const ua = navigator.userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return "ios";
  if (/android/.test(ua)) return "android";
  return "outro";
}

export function appInstalado(): boolean {
  if (typeof window === "undefined" || !window.matchMedia) return false;
  return window.matchMedia("(display-mode: standalone)").matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
}
