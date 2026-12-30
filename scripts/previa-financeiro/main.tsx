// Prévia navegável do Financeiro: a tela de verdade com o banco simulado (dados fictícios). Nada é lido nem gravado fora do aparelho.
import "../../src/i18n";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { Toaster } from "sonner";
import { ThemeProvider } from "../../src/hooks/use-theme";
import AdminPage from "../../src/pages/AdminPage";
import "../../src/styles/fonts.css";
import "../../src/index.css";
import "../../src/styles/editorial.css";

if (!window.location.hash) window.history.replaceState(null, "", "#receita");
const faixa: React.CSSProperties = { position: "fixed", zIndex: 60, top: 0, left: 0, right: 0, padding: "4px 12px", background: "#8a3b06", color: "#fff", font: "700 15px/1.3 system-ui", textAlign: "center" };
const css = ".adm-root{padding-top:28px}.adm-top{top:28px!important}@media(min-width:1024px){.adm-side{top:28px!important}}";
createRoot(document.getElementById("root")!).render(
  <ThemeProvider><Toaster /><style>{css}</style><div style={faixa}>DADOS DE EXEMPLO: nomes e valores fictícios</div><MemoryRouter><AdminPage /></MemoryRouter></ThemeProvider>,
);
