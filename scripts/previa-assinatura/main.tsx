// Prévia navegável de "Minha assinatura": telas de verdade com banco simulado. O checkout não abre: o toque simula o pagamento.
import "../../src/i18n";
import i18n from "i18next";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { TooltipProvider } from "../../src/components/ui/tooltip";
import { ThemeProvider } from "../../src/hooks/use-theme";
import { FontSizeProvider } from "../../src/hooks/use-font-size";
import DashboardLayout from "../../src/components/DashboardLayout";
import MinhaAssinaturaPage from "../../src/pages/MinhaAssinaturaPage";
import ReceitaSection from "../../src/components/admin/receita/ReceitaSection";
import { pagar, usarCaso, type Caso } from "./supabase-falso";
import "../../src/components/admin/AdminShell.css";
import "../../src/styles/fonts.css";
import "../../src/index.css";
import "../../src/styles/editorial.css";

// A prévia abre direto na tela: sem o passo a passo do primeiro acesso e sem convite de notificação.
const NOMES: [Caso | "financeiro", string][] = [["brasil", "Brasil, mensal"], ["pix", "Brasil, 3 meses no Pix"], ["anual", "Brasil, 12 meses"], ["fora", "Fora, em euro"], ["financeiro", "Financeiro (dono)"]];
document.addEventListener("click", (e) => {
  const a = (e.target as HTMLElement).closest<HTMLAnchorElement>('a[href*="/checkout/"]');
  if (!a) return;
  e.preventDefault();
  const meses = Number(/\d+/.exec(a.querySelector(".massin-nome")?.textContent ?? "")?.[0]);
  setTimeout(() => document.dispatchEvent(new Event("visibilitychange")), 300);
  setTimeout(() => pagar(meses), 4000);
}, true);

const css = `.pv{position:fixed;z-index:70;inset:0 0 auto;background:#8a3b06;color:#fff;font:700 15px/1.3 system-ui;padding:6px 10px;display:flex;gap:10px;align-items:center;justify-content:space-between}
.pv select{min-height:48px;max-width:58vw;font:600 17px system-ui;color:#111;background:#fff;border-radius:10px;padding:0 8px}.pv-corpo{padding-top:60px}.pv-corpo .h-dvh{height:calc(100dvh - 60px)}[role=dialog].tour,.app-tour,.push-invite{display:none!important}`;
function Previa() {
  const [caso, setCaso] = useState<Caso | "financeiro">("brasil");
  const escolher = (c: Caso | "financeiro") => { if (c !== "financeiro") { usarCaso(c); void i18n.changeLanguage(c === "fora" ? "es" : "pt-BR"); } setCaso(c); };
  return (
    <>
      <style>{css}</style>
      <div className="pv"><span>DADOS DE EXEMPLO</span><select aria-label="Situação" value={caso} onChange={(e) => escolher(e.target.value as Caso)}>{NOMES.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></div>
      <div className="pv-corpo" key={caso}>
        {caso === "financeiro" ? <div className="adm-root"><main className="adm-main" style={{ padding: 16, maxWidth: 900, margin: "0 auto" }}><ReceitaSection creds={{ _admin_email: "", _admin_password: "" }} sessao sub="receita" clienteEmail="" onUnauthorized={() => {}} abrirCliente={() => {}} onIr={() => {}} /></main></div>
          : <MemoryRouter initialEntries={["/minha-assinatura"]}><Routes><Route element={<DashboardLayout />}><Route path="/minha-assinatura" element={<MinhaAssinaturaPage />} /><Route path="*" element={<p style={{ padding: 24, fontSize: 18 }}>Nesta prévia só a tela Minha assinatura funciona. Abra o menu e toque nela.</p>} /></Route></Routes></MemoryRouter>}
      </div>
    </>
  );
}
(window as unknown as { idiomaPrevia: (l: string) => void }).idiomaPrevia = (l) => void i18n.changeLanguage(l);
usarCaso("brasil");
void i18n.changeLanguage("pt-BR").then(() => createRoot(document.getElementById("root")!).render(<ThemeProvider><FontSizeProvider><TooltipProvider><Previa /></TooltipProvider></FontSizeProvider></ThemeProvider>));
