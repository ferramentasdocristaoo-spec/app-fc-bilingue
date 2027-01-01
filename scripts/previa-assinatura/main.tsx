// Prévia navegável de "Meu perfil": telas de verdade com banco simulado. O checkout não abre: o toque simula o pagamento.
import "../../src/i18n";
import i18n from "i18next";
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { Toaster } from "../../src/components/ui/sonner";
import { TooltipProvider } from "../../src/components/ui/tooltip";
import { ThemeProvider, useTheme } from "../../src/hooks/use-theme";
import { FontSizeProvider } from "../../src/hooks/use-font-size";
import DashboardLayout from "../../src/components/DashboardLayout";
import MeuPerfilPage from "../../src/pages/MeuPerfilPage";
import { FichaCliente } from "../../src/components/admin/receita/FichaCliente";
import { CASOS, fotoDeExemplo, pagar, usarCaso, type Caso } from "./supabase-falso";
import "../../src/components/admin/AdminShell.css";
import "../../src/components/admin/receita/Receita.css";
import "../../src/styles/fonts.css";
import "../../src/index.css";
import "../../src/styles/editorial.css";

type Tela = Caso | "admin";
const NOMES: [Tela, string][] = [["com-foto", "Perfil com foto"], ["sem-foto", "Perfil sem foto"], ["trocando-foto", "Trocando a foto"], ["mudando-nome", "Mudando o nome"], ["sem-codigo", "Antes do código"],
  ["brasil", "Plano: Brasil, mensal"], ["brasil-pix", "Plano: Brasil, Pix"], ["brasil-antigo", "Plano: Brasil, assinatura antiga"], ["fora-mensal", "Plano: fora, mensal"], ["fora-anual", "Plano: fora, anual"], ["cancelado", "Plano: cancelado"], ["admin", "Ficha no Admin (dono)"]];
document.addEventListener("click", (e) => {
  const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href*="/checkout/"]');
  if (!a) return;
  e.preventDefault();
  const meses = Number(/\d+/.exec(a.querySelector(".massin-nome")?.textContent ?? "")?.[0]);
  setTimeout(() => document.dispatchEvent(new Event("visibilitychange")), 300);
  setTimeout(() => pagar(meses), 4000);
}, true);

async function esperar<T extends Element>(sel: string): Promise<T | null> {
  for (let i = 0; i < 60; i++) { const el = document.querySelector<T>(sel); if (el) return el; await new Promise((ok) => setTimeout(ok, 100)); }
  return null;
}
/** Abre o recorte com um desenho, como se a pessoa tivesse escolhido uma foto da galeria. */
async function simularEscolha() {
  const campo = await esperar<HTMLInputElement>('.mperfil-botoes input[type="file"]');
  fotoDeExemplo("#e9b872", "#2f5d8a").toBlob((b) => {
    if (!b || !campo) return;
    const d = new DataTransfer(); d.items.add(new File([b], "foto.jpg", { type: "image/jpeg" })); campo.files = d.files;
    campo.dispatchEvent(new Event("change", { bubbles: true }));
  }, "image/jpeg", 0.95);
}
async function simularNome() {
  const campo = await esperar<HTMLInputElement>("#mperfil-nome"); if (!campo) return;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(campo, "Pra. Ana Exemplo");
  campo.dispatchEvent(new Event("input", { bubbles: true })); campo.scrollIntoView({ block: "center" });
}

const css = `.pv{position:fixed;z-index:70;inset:0 0 auto;height:60px;background:#8a3b06;color:#fff;font:700 15px/1.2 system-ui;padding:6px 10px;display:flex;gap:10px;align-items:center;justify-content:space-between}
.pv div{display:flex;gap:8px;min-width:0}.pv select,.pv button{min-height:48px;font:600 17px system-ui;color:#111;background:#fff;border:0;border-radius:10px;padding:0 10px}.pv select{min-width:0;flex:1;max-width:60vw}.pv button{flex:none}.pv span{flex:none;max-width:84px}.pv-corpo{padding-top:60px}.pv-corpo .h-dvh{height:calc(100dvh - 60px)}[role=dialog].tour,.app-tour,.push-invite{display:none!important}`;
function Previa() {
  const { theme, toggleTheme } = useTheme();
  const [caso, setCaso] = useState<Tela>("com-foto");
  const escolher = (c: Tela) => { usarCaso(c === "admin" ? "com-foto" : c); void i18n.changeLanguage(c === "admin" ? "pt-BR" : CASOS[c].idioma); setCaso(c); };
  useEffect(() => { if (caso === "trocando-foto") void simularEscolha(); if (caso === "mudando-nome") void simularNome(); }, [caso]);
  const rota = caso.startsWith("brasil") || caso.startsWith("fora") || caso === "cancelado" ? "/minha-assinatura" : "/meu-perfil";
  return (
    <>
      <style>{css}</style>
      <div className="pv"><span>DADOS DE EXEMPLO</span><div>
        <select aria-label="Situação" value={caso} onChange={(e) => escolher(e.target.value as Tela)}>{NOMES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select>
        <button type="button" onClick={toggleTheme}>{theme === "dark" ? "Claro" : "Escuro"}</button></div></div>
      <div className="pv-corpo" key={caso}>
        {caso === "admin" ? <div className="adm-root"><main className="adm-main" style={{ padding: 16, maxWidth: 900, margin: "0 auto" }}><FichaCliente creds={{ _admin_email: "", _admin_password: "" }} email="ana.souza@exemplo.com" onUnauthorized={() => {}} /></main></div>
          : <MemoryRouter initialEntries={[rota]}><Routes><Route element={<DashboardLayout />}><Route path="/meu-perfil" element={<MeuPerfilPage />} /><Route path="/minha-assinatura" element={<MeuPerfilPage />} /><Route path="*" element={<p style={{ padding: 24, fontSize: 18 }}>Nesta prévia só o Meu perfil funciona. Toque na foto no topo ou abra o menu.</p>} /></Route></Routes></MemoryRouter>}
      </div>
      <Toaster />
    </>
  );
}
(window as unknown as { idiomaPrevia: (l: string) => void }).idiomaPrevia = (l) => void i18n.changeLanguage(l);
usarCaso("com-foto");
void i18n.changeLanguage("pt-BR").then(() => createRoot(document.getElementById("root")!).render(<ThemeProvider><FontSizeProvider><TooltipProvider><Previa /></TooltipProvider></FontSizeProvider></ThemeProvider>));
