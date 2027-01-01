import { FOTO_LADO } from "../../supabase/functions/_shared/perfil";

/** Recorte quadrado da foto: centro (em pixels da imagem) e zoom (1 = o maior quadrado que cabe). */
export interface Recorte { cx: number; cy: number; zoom: number }
export interface Tamanho { w: number; h: number }
export const ZOOM_MAX = 4;
/** Alvo do arquivo: ~200 KB. */
const ALVO = 200_000;

export const ladoDoCorte = (t: Tamanho, zoom: number) => Math.min(t.w, t.h) / zoom;
/** O quadrado nunca sai da foto. */
export function prender(r: Recorte, t: Tamanho): Recorte {
  const zoom = Math.min(ZOOM_MAX, Math.max(1, r.zoom)), m = ladoDoCorte(t, zoom) / 2;
  return { zoom, cx: Math.min(t.w - m, Math.max(m, r.cx)), cy: Math.min(t.h - m, Math.max(m, r.cy)) };
}

export type ErroFoto = "tipo" | "abrir";
export class FotoRecusada extends Error { constructor(public motivo: ErroFoto) { super(motivo); } }

/** Abre o arquivo escolhido. SVG e o que não é imagem são recusados aqui e, de novo, no servidor. */
export async function abrirFoto(f: File): Promise<HTMLImageElement> {
  if (!f.type.startsWith("image/") || f.type.includes("svg") || /\.svgz?$/i.test(f.name) || f.size > 40_000_000) throw new FotoRecusada("tipo");
  const url = URL.createObjectURL(f), img = new Image();
  try {
    await new Promise<void>((ok, erro) => { img.onload = () => ok(); img.onerror = () => erro(new FotoRecusada("abrir")); img.src = url; });
    if (!img.naturalWidth || !img.naturalHeight) throw new FotoRecusada("abrir");
    return img; // o endereço fica vivo enquanto o editor estiver aberto (soltarFoto)
  } catch (e) { URL.revokeObjectURL(url); throw e; }
}
export const soltarFoto = (img: HTMLImageElement) => URL.revokeObjectURL(img.src);

function desenhar(origem: HTMLImageElement | HTMLCanvasElement, sx: number, sy: number, lado: number, px: number): HTMLCanvasElement {
  const c = document.createElement("canvas"); c.width = px; c.height = px;
  const g = c.getContext("2d"); if (!g) throw new FotoRecusada("abrir");
  g.fillStyle = "#fff"; g.fillRect(0, 0, px, px); // PNG transparente não vira fundo preto
  g.imageSmoothingQuality = "high";
  g.drawImage(origem, sx, sy, lado, lado, 0, 0, px, px);
  return c;
}
const semCabecalho = (dataUrl: string) => dataUrl.slice(dataUrl.indexOf(",") + 1);

/**
 * Foto pronta para enviar: 512 px, JPEG até ~200 KB, redesenhada do zero (os metadados, inclusive a localização, não passam
 * pelo canvas). `mini` é a versão pequena do cabeçalho, guardada só neste aparelho.
 */
export function exportar(img: HTMLImageElement, r: Recorte): { base64: string; mini: string } {
  const t = { w: img.naturalWidth, h: img.naturalHeight }, p = prender(r, t), lado = ladoDoCorte(t, p.zoom);
  const c = desenhar(img, p.cx - lado / 2, p.cy - lado / 2, lado, FOTO_LADO);
  let base64 = "";
  for (const q of [0.86, 0.76, 0.66, 0.5, 0.35]) { base64 = semCabecalho(c.toDataURL("image/jpeg", q)); if (base64.length * 0.75 <= ALVO) break; }
  return { base64, mini: miniatura(c) };
}
export const miniatura = (c: HTMLImageElement | HTMLCanvasElement) => desenhar(c, 0, 0, c instanceof HTMLImageElement ? c.naturalWidth : c.width, 128).toDataURL("image/jpeg", 0.8);
