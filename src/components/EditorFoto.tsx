import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useTranslation } from "react-i18next";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ladoDoCorte, prender, ZOOM_MAX, type Recorte } from "@/lib/recorte";

interface Props {
  img: HTMLImageElement;
  ocupado: boolean;
  erro: string | null;
  onSalvar: (r: Recorte) => void;
  onFechar: () => void;
  /** Ao fechar, o foco volta para o botão da foto (teclado e leitor de tela). */
  aoDevolverFoco: () => void;
}

/** Recorte em círculo: arrastar, aproximar com dois dedos ou pela barra, e setas no teclado. */
export default function EditorFoto({ img, ocupado, erro, onSalvar, onFechar, aoDevolverFoco }: Props) {
  const { t } = useTranslation();
  const tam = { w: img.naturalWidth, h: img.naturalHeight };
  const [r, setR] = useState<Recorte>(() => ({ cx: tam.w / 2, cy: tam.h / 2, zoom: 1 }));
  const area = useRef<HTMLDivElement>(null);
  const dedos = useRef(new Map<number, { x: number; y: number }>());

  const mudar = (f: (a: Recorte) => Recorte) => setR((a) => prender(f(a), tam));
  /** Quantos pixels da foto cabem em 1 pixel da tela. */
  const escala = (zoom: number) => ladoDoCorte(tam, zoom) / (area.current?.clientWidth || 320);

  const desce = (e: PointerEvent) => {
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ponteiro simulado */ }
    dedos.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const move = (e: PointerEvent) => {
    const d = dedos.current, antes = d.get(e.pointerId);
    if (!antes || ocupado) return;
    const agora = { x: e.clientX, y: e.clientY }, outro = [...d].find(([id]) => id !== e.pointerId)?.[1];
    d.set(e.pointerId, agora);
    const n = outro ? 2 : 1; // com dois dedos, cada um move metade
    const fator = outro ? Math.hypot(agora.x - outro.x, agora.y - outro.y) / Math.max(1, Math.hypot(antes.x - outro.x, antes.y - outro.y)) : 1;
    mudar((a) => { const k = escala(a.zoom) / n; return { zoom: a.zoom * fator, cx: a.cx - (agora.x - antes.x) * k, cy: a.cy - (agora.y - antes.y) * k }; });
  };
  const sobe = (e: PointerEvent) => { dedos.current.delete(e.pointerId); };
  const tecla = (e: KeyboardEvent) => {
    const v = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
    if (!v) return;
    e.preventDefault();
    mudar((a) => { const p = ladoDoCorte(tam, a.zoom) * 0.04; return { ...a, cx: a.cx + v[0] * p, cy: a.cy + v[1] * p }; });
  };

  // Em porcentagem do quadrado: acompanha qualquer tamanho de tela sem medir.
  const lado = ladoDoCorte(tam, r.zoom), pc = (v: number) => `${(v / lado) * 100}%`;
  return (
    <Dialog open onOpenChange={(v) => { if (!v && !ocupado) onFechar(); }}>
      <DialogContent onCloseAutoFocus={(e) => { e.preventDefault(); aoDevolverFoco(); }} className="max-h-[96dvh] max-w-[26rem] overflow-y-auto rounded-2xl p-5">
        <DialogHeader className="text-left">
          <DialogTitle className="pr-10 text-[1.375rem] leading-tight">{t("perfil.ajustar")}</DialogTitle>
          <DialogDescription className="text-[1.0625rem] text-ink-2">{t("perfil.ajustarAjuda")}</DialogDescription>
        </DialogHeader>
        <div className="fotoed">
          <div ref={area} className="fotoed-area" role="group" aria-label={t("perfil.posicao")} tabIndex={0}
            onPointerDown={desce} onPointerMove={move} onPointerUp={sobe} onPointerCancel={sobe} onKeyDown={tecla}>
            <img src={img.src} alt="" draggable={false} style={{ width: pc(tam.w), height: pc(tam.h), left: pc(lado / 2 - r.cx), top: pc(lado / 2 - r.cy) }} />
          </div>
          <label>{t("perfil.aproximar")}
            <input type="range" min={1} max={ZOOM_MAX} step={0.01} value={r.zoom} disabled={ocupado} onChange={(e) => { const zoom = Number(e.target.value); mudar((a) => ({ ...a, zoom })); }} />
          </label>
          {erro && <p className="fotoed-erro" role="alert">{erro}</p>}
          <button type="button" className="ed-btn ed-btn-primary" disabled={ocupado} onClick={() => onSalvar(r)}>{t(ocupado ? "perfil.salvando" : "perfil.usarFoto")}</button>
          <button type="button" className="ed-btn ed-btn-ghost" disabled={ocupado} onClick={onFechar}>{t("perfil.cancelar")}</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
