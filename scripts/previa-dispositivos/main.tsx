// Prévia navegável: login com código, 4º dispositivo, Meus dispositivos, "Foi você?", Planos, vencimento e ficha do Admin.
// Telas e login de verdade, servidor simulado. O checkout não abre.
import "../../src/i18n";
import i18n from "i18next";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Navigate, Route, Routes } from "react-router-dom";
import { Toaster } from "../../src/components/ui/sonner";
import { TooltipProvider } from "../../src/components/ui/tooltip";
import { ThemeProvider, useTheme } from "../../src/hooks/use-theme";
import { FontSizeProvider } from "../../src/hooks/use-font-size";
import { AuthProvider, useAuth } from "../../src/hooks/use-auth";
import DashboardLayout from "../../src/components/DashboardLayout";
import FoiVocePage from "../../src/pages/FoiVocePage";
import LoginPage from "../../src/pages/LoginPage";
import MeuPerfilPage from "../../src/pages/MeuPerfilPage";
import { FichaCliente } from "../../src/components/admin/receita/FichaCliente";
import { usarCena, type Cena } from "./supabase-falso";
import "../../src/components/admin/AdminShell.css";
import "../../src/components/admin/receita/Receita.css";
import "../../src/styles/fonts.css";
import "../../src/index.css";
import "../../src/styles/editorial.css";

const CENAS: [string, [Cena, string, string?][]][] = [
  ["Entrar", [["entrar", "Entrar com código", "Ponha qualquer e-mail. O código de exemplo é 123456."], ["quarto", "4º celular: escolher quem sai", "Código de exemplo: 123456."], ["computador", "Entrar num computador", "Código de exemplo: 123456. Veja “Este computador não é meu”."], ["sem-email", "Acabou a cota de e-mails do dia", "O suporte passa um código: 123456."]]],
  ["Dispositivos", [["ja-conectado", "Quem já estava conectado (sem código)", "Abriu direto. Só pede o código em Meu perfil. Exemplo: 123456."], ["dispositivos", "Meus dispositivos"], ["aviso-app", "Aviso “Foi você?” no app"], ["aviso-link", "“Foi você?” pelo e-mail ou notificação"], ["desconectado", "Dispositivo desconectado"], ["bloqueado", "Dispositivo bloqueado"]]],
  ["Meu perfil", [["perfil", "Aba Perfil"], ["plano-bonus", "Planos: 1 ano + bônus"], ["plano-mensal", "Planos: mensal"], ["plano-cancelado", "Planos: cancelado"], ["faixa-renova", "Vencimento: renova sozinho"], ["faixa-termina", "Vencimento: termina"], ["faixa-neutra", "Vencimento: não sabemos"]]],
  ["Dono", [["admin", "Ficha do Admin (aba Dispositivos)"]]],
];
const ROTA: Partial<Record<Cena, string>> = { dispositivos: "/meu-perfil/dispositivos", "aviso-link": `/foi-voce#t=${"a".repeat(64)}`, perfil: "/meu-perfil", "ja-conectado": "/meu-perfil/dispositivos", "plano-bonus": "/meu-perfil/planos", "plano-mensal": "/meu-perfil/planos", "plano-cancelado": "/meu-perfil/planos" };
document.addEventListener("click", (e) => { if ((e.target as HTMLElement).closest('a[target="_blank"]')) e.preventDefault(); }, true);

const Inicio = () => <p style={{ padding: 24, fontSize: 18 }}>Você está dentro do app. Nesta prévia só o Meu perfil funciona: toque na foto, no topo.</p>;
function Telas() {
  const { email, loading } = useAuth();
  if (loading) return null;
  return (
    <Routes>
      <Route path="/foi-voce" element={<FoiVocePage />} />
      {email ? (
        <Route element={<DashboardLayout />}>
          <Route path="/meu-perfil" element={<MeuPerfilPage />} /><Route path="/meu-perfil/:aba" element={<MeuPerfilPage />} /><Route path="/minha-assinatura" element={<Navigate to="/meu-perfil/planos" replace />} /><Route path="*" element={<Inicio />} />
        </Route>
      ) : <Route path="*" element={<LoginPage />} />}
    </Routes>
  );
}
const css = `.pv{position:fixed;z-index:70;inset:0 0 auto;height:60px;background:#8a3b06;color:#fff;font:700 15px/1.2 system-ui;padding:6px 10px;display:flex;gap:10px;align-items:center;justify-content:space-between}
.pv div{display:flex;gap:8px;min-width:0}.pv select,.pv button{min-height:48px;font:600 17px system-ui;color:#111;background:#fff;border:0;border-radius:10px;padding:0 10px}.pv select{min-width:0;flex:1;max-width:62vw}.pv button{flex:none}.pv span{flex:none;max-width:84px}.pv-dica{margin:0;padding:12px 16px;background:#fff3d6;color:#3b2200;font:600 17px/1.4 system-ui}.pv-corpo{padding-top:60px}.pv-corpo .h-dvh{height:calc(100dvh - 60px)}.tour,.push-invite{display:none!important}`;
// A prévia abre limpa, igual ao app (dono, 01/01/2027). ?barra=1 mostra o seletor de situações; ?cena=plano-bonus abre uma direto.
const busca = new URLSearchParams(location.search);
const COM_BARRA = busca.has("barra");
const CENA_INICIAL = (CENAS.flatMap(([, l]) => l).find(([c]) => c === busca.get("cena"))?.[0] ?? "entrar") as Cena;
function Previa() {
  const { theme, toggleTheme } = useTheme();
  const [cena, setCena] = useState<Cena>(CENA_INICIAL);
  const [vez, setVez] = useState(0);
  const dica = CENAS.flatMap(([, l]) => l).find(([c]) => c === cena)?.[2];
  const escolher = (c: Cena) => { usarCena(c); setCena(c); setVez((n) => n + 1); };
  return (
    <>
      <style>{css}</style>
      {COM_BARRA && <div className="pv"><span>DADOS DE EXEMPLO</span><div>
        <select aria-label="Situação" value={cena} onChange={(e) => escolher(e.target.value as Cena)}>{CENAS.map(([g, l]) => <optgroup key={g} label={g}>{l.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</optgroup>)}</select>
        <button type="button" onClick={toggleTheme}>{theme === "dark" ? "Claro" : "Escuro"}</button></div></div>}
      <div className={COM_BARRA ? "pv-corpo" : undefined} key={vez}>
        {COM_BARRA && dica && <p className="pv-dica">{dica}</p>}
        {cena === "admin" ? <div className="adm-root"><main className="adm-main" style={{ padding: 16, maxWidth: 900, margin: "0 auto" }}><FichaCliente creds={{ _admin_email: "", _admin_password: "" }} email="ana.souza@exemplo.com" onUnauthorized={() => {}} /></main></div>
          : <AuthProvider><MemoryRouter initialEntries={[ROTA[cena] ?? "/"]}><Telas /></MemoryRouter></AuthProvider>}
      </div>
      <Toaster />
    </>
  );
}
(window as unknown as { idiomaPrevia: (l: string) => void }).idiomaPrevia = (l) => void i18n.changeLanguage(l);
usarCena(CENA_INICIAL);
void i18n.changeLanguage("pt-BR").then(() => createRoot(document.getElementById("root")!).render(<ThemeProvider><FontSizeProvider><TooltipProvider><Previa /></TooltipProvider></FontSizeProvider></ThemeProvider>));
