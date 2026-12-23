import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useAuth } from "@/hooks/use-auth";
import { useFontSize } from "@/hooks/use-font-size";
import {
  VIDEO_TUTORIAL_URL, appInstalado, detectarPlataforma, marcarTourVisto, ouvirAbrirTour, passosDoTour, tourVisto,
  type Aparelho,
} from "@/lib/tour";
import "./AppTour.css";

/* Passo a passo do primeiro acesso: escurece a tela, recorta a área real (Início, barra de baixo
   ou Dock) e explica em um cartão com "Voltar", "Próximo" e "Pular". Componente próprio, sem lib.
   Abre sozinho só uma vez por e-mail, na Início; depois, pelo Menu → "Como usar o app". */

type Caixa = { top: number; left: number; width: number; height: number };
type Insets = { top: number; right: number; bottom: number; left: number };

const FOLGA = 8; // espaço entre o recorte e o elemento
const MARGEM = 12; // distância mínima do cartão às bordas e ao recorte
// Tamanho de letra escolhido no app (o cartão fica fora do conteúdo com zoom, então escala sozinho).
const ESCALA: Record<string, number> = { small: 1, medium: 1, large: 1.15, xlarge: 1.3 };

const visivel = (el: Element) => {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const s = getComputedStyle(el);
  return s.visibility !== "hidden" && s.display !== "none";
};

const acharAlvo = (seletores: string[]) => {
  for (const sel of seletores) {
    const el = Array.from(document.querySelectorAll(sel)).find(visivel);
    if (el) return el as HTMLElement;
  }
  return null;
};

/** Caixa do alvo somada à dos filhos que saem dela (ex.: o círculo da cruz da Oficina, acima da barra). */
const caixaDoAlvo = (el: HTMLElement) => {
  const r = el.getBoundingClientRect();
  let { top, left, right, bottom } = r;
  el.querySelectorAll("*").forEach((f) => {
    const c = f.getBoundingClientRect();
    if (c.width < 2 || c.height < 2) return;
    top = Math.min(top, c.top); left = Math.min(left, c.left);
    right = Math.max(right, c.right); bottom = Math.max(bottom, c.bottom);
  });
  return { top, left, right, bottom };
};

const mesmaCaixa = (a: Caixa | null, b: Caixa | null) =>
  a === b || (!!a && !!b && Math.abs(a.top - b.top) < 0.5 && Math.abs(a.left - b.left) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5);

const semMovimento = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

/** Área segura do aparelho (notch, barra de baixo, iPhone deitado), lida uma vez por abertura. */
const lerAreaSegura = (): Insets => {
  const sonda = document.createElement("div");
  sonda.style.cssText = "position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)";
  document.body.appendChild(sonda);
  const cs = getComputedStyle(sonda);
  const v = { top: parseFloat(cs.paddingTop) || 0, right: parseFloat(cs.paddingRight) || 0, bottom: parseFloat(cs.paddingBottom) || 0, left: parseFloat(cs.paddingLeft) || 0 };
  sonda.remove();
  return v;
};

export function AppTour() {
  const { t } = useTranslation();
  const { email } = useAuth();
  const { fontSize } = useFontSize();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [aberto, setAberto] = useState(false);
  const [i, setI] = useState(0);
  const [aparelho, setAparelho] = useState<Aparelho>("celular");
  const [caixa, setCaixa] = useState<Caixa | null>(null);
  const [alturaCartao, setAlturaCartao] = useState(0);
  const [tela, setTela] = useState({ w: 1024, h: 768 });
  const [seguro, setSeguro] = useState<Insets>({ top: 0, right: 0, bottom: 0, left: 0 });
  const cartaoRef = useRef<HTMLDivElement>(null);
  const principalRef = useRef<HTMLButtonElement>(null);
  const focoAntes = useRef<HTMLElement | null>(null);
  const rolouPara = useRef<string>("");

  // A lista de passos fica congelada enquanto o tour está aberto (girar o celular não troca os passos).
  const passos = useMemo(() => passosDoTour(aparelho, detectarPlataforma(), appInstalado()), [aparelho]);
  const passo = passos[Math.min(i, passos.length - 1)];
  const ultimo = i >= passos.length - 1;
  const onde = aparelho === "celular" ? t("dashboard.menu") : t("dock.settings");

  const abrir = useCallback(() => {
    focoAntes.current = document.activeElement as HTMLElement | null;
    rolouPara.current = "";
    setAparelho(window.innerWidth < 768 ? "celular" : "computador");
    setTela({ w: window.innerWidth, h: window.innerHeight });
    setSeguro(lerAreaSegura());
    setI(0);
    setCaixa(null);
    setAlturaCartao(0);
    setAberto(true);
  }, []);

  const fechar = useCallback((como: "fim" | "pulou") => {
    marcarTourVisto(email, como);
    setAberto(false);
    // Quem pulou não viu a dica do último passo: avisa onde rever.
    if (como === "pulou") toast(t("tour.dicaReabrir", { onde, comoUsar: t("tour.reabrir") }), { duration: 6000 });
    // Devolve o foco para onde estava (botão do Menu, por exemplo), se ainda existir.
    window.setTimeout(() => { if (focoAntes.current?.isConnected) focoAntes.current.focus(); }, 0);
  }, [email, t, onde]);

  // 1º acesso: abre sozinho na Início, depois de a tela montar.
  useEffect(() => {
    if (aberto || !email || pathname !== "/" || tourVisto(email)) return;
    const id = window.setTimeout(abrir, 700);
    return () => window.clearTimeout(id);
  }, [email, pathname, aberto, abrir]);

  // Menu → "Como usar o app": volta à Início (os passos 1 e 3 estão nela) e abre.
  useEffect(() => ouvirAbrirTour(() => {
    if (pathname !== "/") navigate("/");
    abrir();
  }), [pathname, navigate, abrir]);

  // Enquanto aberto, o resto do app fica inerte (leitor de tela, Tab e toques não chegam atrás).
  useEffect(() => {
    if (!aberto) return;
    const raiz = document.getElementById("root");
    if (!raiz) return;
    raiz.setAttribute("inert", "");
    raiz.setAttribute("aria-hidden", "true");
    return () => { raiz.removeAttribute("inert"); raiz.removeAttribute("aria-hidden"); };
  }, [aberto]);

  // Segue o elemento destacado (rolagem, giro de tela, fontes carregando): procura 1 vez por passo, mede por quadro.
  useEffect(() => {
    if (!aberto) return;
    let quadro = 0;
    let alvo: HTMLElement | null = null;
    const medir = () => {
      if (window.innerWidth !== tela.w || window.innerHeight !== tela.h) setTela({ w: window.innerWidth, h: window.innerHeight });
      if (passo.alvos.length && (!alvo || !alvo.isConnected || !visivel(alvo))) alvo = acharAlvo(passo.alvos);
      if (alvo && rolouPara.current !== passo.id) {
        rolouPara.current = passo.id;
        const r = alvo.getBoundingClientRect();
        if (r.top < 64 || r.bottom > window.innerHeight - 96) alvo.scrollIntoView({ block: "center", behavior: semMovimento() ? "auto" : "smooth" });
      }
      let nova: Caixa | null = null;
      if (alvo) {
        // Recorte com folga, mas dentro da área segura (o anel dourado precisa aparecer inteiro).
        const r = caixaDoAlvo(alvo);
        const top = Math.max(seguro.top + 4, r.top - FOLGA), left = Math.max(seguro.left + 4, r.left - FOLGA);
        const bottom = Math.min(window.innerHeight - seguro.bottom - 4, r.bottom + FOLGA);
        const right = Math.min(window.innerWidth - seguro.right - 4, r.right + FOLGA);
        if (bottom - top > 8 && right - left > 8) nova = { top, left, width: right - left, height: bottom - top };
      }
      setCaixa((c) => (mesmaCaixa(c, nova) ? c : nova));
      quadro = requestAnimationFrame(medir);
    };
    medir();
    return () => cancelAnimationFrame(quadro);
  }, [aberto, passo, seguro, tela.w, tela.h]);

  // Altura do cartão medida antes de pintar (sem pulo ao trocar de passo).
  useLayoutEffect(() => {
    if (!aberto || !cartaoRef.current) return;
    const el = cartaoRef.current;
    const medir = () => setAlturaCartao(el.scrollHeight);
    medir();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(medir) : null;
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [aberto, i, fontSize]);

  // Foco no botão principal ao abrir e a cada passo (Enter avança); o título e o texto são anunciados pela região viva.
  useLayoutEffect(() => {
    if (aberto) principalRef.current?.focus({ preventScroll: true });
  }, [aberto, i]);

  const proximo = useCallback(() => (ultimo ? fechar("fim") : setI((v) => v + 1)), [ultimo, fechar]);
  const voltar = useCallback(() => setI((v) => Math.max(0, v - 1)), []);

  // Esc e setas valem mesmo se o foco sair do cartão.
  useEffect(() => {
    if (!aberto) return;
    const ouvir = (e: KeyboardEvent) => {
      if (cartaoRef.current?.contains(e.target as Node)) return; // o cartão trata sozinho
      if (e.key === "Escape") { e.preventDefault(); fechar("pulou"); }
      else if (e.key === "ArrowRight") { e.preventDefault(); proximo(); }
      else if (e.key === "ArrowLeft") { e.preventDefault(); voltar(); }
      else if (e.key === "Tab") { e.preventDefault(); principalRef.current?.focus(); }
    };
    document.addEventListener("keydown", ouvir);
    return () => document.removeEventListener("keydown", ouvir);
  }, [aberto, fechar, proximo, voltar]);

  const teclas = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === "Escape") { e.preventDefault(); fechar("pulou"); return; }
    if (e.key === "ArrowRight") { e.preventDefault(); proximo(); return; }
    if (e.key === "ArrowLeft") { e.preventDefault(); voltar(); return; }
    if (e.key !== "Tab") return;
    // Prende o Tab dentro do cartão.
    const focaveis = Array.from(cartaoRef.current?.querySelectorAll<HTMLElement>("button, a[href]") ?? []);
    if (!focaveis.length) return;
    const primeiro = focaveis[0];
    const fim = focaveis[focaveis.length - 1];
    if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); fim.focus(); }
    else if (!e.shiftKey && document.activeElement === fim) { e.preventDefault(); primeiro.focus(); }
  };

  if (!aberto || !email || typeof document === "undefined") return null;

  // Cartão: do lado do recorte com mais espaço (acima ou abaixo), limitado a esse espaço; no centro sem recorte.
  const largura = Math.min(tela.w - seguro.left - seguro.right - MARGEM * 2, 440);
  let estiloCartao: CSSProperties;
  if (caixa) {
    const centro = caixa.left + caixa.width / 2;
    const left = Math.max(seguro.left + MARGEM, Math.min(centro - largura / 2, tela.w - seguro.right - largura - MARGEM));
    const espacoAbaixo = tela.h - seguro.bottom - MARGEM - (caixa.top + caixa.height + MARGEM);
    const espacoAcima = caixa.top - MARGEM - (seguro.top + MARGEM);
    const abaixo = espacoAbaixo >= alturaCartao || espacoAbaixo >= espacoAcima;
    if (abaixo) {
      estiloCartao = { left, width: largura, top: caixa.top + caixa.height + MARGEM, maxHeight: Math.max(160, espacoAbaixo) };
    } else {
      estiloCartao = { left, width: largura, bottom: tela.h - caixa.top + MARGEM, maxHeight: Math.max(160, espacoAcima) };
    }
  } else {
    estiloCartao = {
      left: "50%", top: "50%", width: largura, transform: "translate(-50%, -50%)",
      maxHeight: tela.h - seguro.top - seguro.bottom - MARGEM * 2,
    };
  }
  // Primeira medida ainda não feita: não mostra o cartão no lugar errado.
  if (!alturaCartao && caixa) estiloCartao.visibility = "hidden";

  const nomes = {
    p: t("workspace.groups.preparation"), e: t("workspace.groups.study"), v: t("workspace.groups.life"),
    oficina: t("sidebar.oficina.title"), raioX: t("sidebar.raioX.title"), install: t("install.button"),
    menu: t("dashboard.menu"), ajustes: t("dock.settings"), comoUsar: t("tour.reabrir"), onde,
  };

  const devolverFoco = (e: { preventDefault: () => void }) => { e.preventDefault(); principalRef.current?.focus({ preventScroll: true }); };

  return createPortal(
    <div className="tour" data-testid="app-tour" style={{ "--tour-escala": ESCALA[fontSize] ?? 1 } as CSSProperties}>
      {/* Bloqueia toques e rolagem na página durante o passo a passo (nada muda de tela sem querer). */}
      <div className="tour-bloqueio" aria-hidden="true" onPointerDown={devolverFoco} onTouchMove={(e) => e.preventDefault()} />
      {caixa
        ? <div className="tour-recorte" aria-hidden="true" style={{ top: caixa.top, left: caixa.left, width: caixa.width, height: caixa.height }} />
        : <div className="tour-veu" aria-hidden="true" />}

      <div
        ref={cartaoRef}
        className="tour-cartao"
        style={estiloCartao}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-titulo"
        aria-describedby="tour-texto"
        onKeyDown={teclas}
      >
        <div className="tour-topo">
          <p className="tour-contagem" aria-hidden="true">{t("tour.contagem", { atual: i + 1, total: passos.length })}</p>
          <button type="button" className="tour-pular" onClick={() => fechar("pulou")}>{t("tour.pular")}</button>
        </div>
        <ol className="tour-pontos" aria-hidden="true">
          {passos.map((p, n) => <li key={p.id} className={n === i ? "is-atual" : n < i ? "is-feito" : ""} />)}
        </ol>
        {/* Região viva: a cada passo o leitor de tela lê a contagem, o título e o texto novos. */}
        <div aria-live="polite" aria-atomic="true">
          <span className="sr-only">{t("tour.contagem", { atual: i + 1, total: passos.length })}. </span>
          <h2 id="tour-titulo" className="tour-titulo">{t(passo.titulo)}</h2>
          <p id="tour-texto" className="tour-texto">{t(passo.texto, nomes)}</p>
        </div>
        {ultimo && VIDEO_TUTORIAL_URL && (
          <a className="tour-video" href={VIDEO_TUTORIAL_URL} target="_blank" rel="noreferrer">{t("tour.video")}</a>
        )}
        {ultimo && <p className="tour-dica">{t("tour.dicaReabrir", nomes)}</p>}
        <div className={`tour-botoes${i === 0 ? " is-primeiro" : ""}`}>
          {i > 0 && <button type="button" className="tour-voltar" onClick={voltar}>{t("tour.voltar")}</button>}
          <button ref={principalRef} type="button" className="tour-proximo" onClick={proximo}>
            {ultimo ? t("tour.comecar") : t("tour.proximo")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export default AppTour;
