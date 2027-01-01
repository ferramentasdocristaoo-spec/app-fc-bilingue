import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { Toaster } from "@/components/ui/toaster";
import { LiberarIdiomaDialog } from "@/components/LiberarIdiomaDialog";
import { TooltipProvider } from "@/components/ui/tooltip";
import { ThemeProvider } from "@/hooks/use-theme";
import { FontSizeProvider } from "@/hooks/use-font-size";
import { AuthProvider, useAuth } from "@/hooks/use-auth";
import DashboardLayout from "./components/DashboardLayout";
import Index from "./pages/Index.tsx";
import NotFound from "./pages/NotFound.tsx";
import OficinaPage from "./pages/OficinaPage.tsx";
import EsbocosPage from "./pages/EsbocosPage.tsx";
import RaioXPage from "./pages/RaioXPage.tsx";
import DevocionalPage from "./pages/DevocionalPage.tsx";
import NomesPage from "./pages/NomesPage.tsx";
import GarimpoPage from "./pages/GarimpoPage.tsx";
import MeuPerfilPage from "./pages/MeuPerfilPage.tsx";
import MuralPage from "./pages/MuralPage.tsx";
import VozDeDeusPage from "./pages/VozDeDeusPage.tsx";
import PulpitoPage from "./pages/PulpitoPage.tsx";
import BibliaPage from "./pages/BibliaPage.tsx";
import FoiVocePage from "./pages/FoiVocePage.tsx";
import LoginPage from "./pages/LoginPage.tsx";
import AccessDeniedPage from "./pages/AccessDeniedPage.tsx";
import LivrariaPage from "./pages/LivrariaPage.tsx";
import ColecaoPage from "./pages/ColecaoPage.tsx";
import LeitorPage from "./pages/LeitorPage.tsx";
import JornadaPage from "./pages/JornadaPage.tsx";
import JornadaLivroPage from "./pages/JornadaLivroPage.tsx";
import JornadaCapituloPage from "./pages/JornadaCapituloPage.tsx";
import JornadaFontesPage from "./pages/JornadaFontesPage.tsx";
import { Loader2 } from "lucide-react";
import { lazy, Suspense } from "react";
import { AvisoVersao } from "@/components/AvisoVersao";
import { FalhaTela } from "@/components/FalhaTela";

// O Admin vem em pedaço separado para o pacote principal ficar dentro do limite do cache offline (2 MiB).
const AdminPage = lazy(() => import("./pages/AdminPage.tsx"));

const queryClient = new QueryClient();

const Carregando = () => (
  <div className="min-h-screen flex items-center justify-center bg-background">
    <Loader2 className="w-8 h-8 animate-spin text-primary" />
  </div>
);

const ProtectedRoutes = () => {
  const { email, loading, denied, clearDenied } = useAuth();
  // useLocation (e não window.location): o botão Admin troca de rota sem recarregar e esta tela precisa reagir.
  const { pathname } = useLocation();
  const isAdminRoute = pathname.startsWith("/fc-control-panel");

  if (isAdminRoute) {
    return (
      <Routes>
        <Route path="/fc-control-panel" element={<Suspense fallback={<Carregando />}><AdminPage /></Suspense>} />
      </Routes>
    );
  }

  // Link do aviso "Foi você?": funciona sem estar conectado.
  if (pathname === "/foi-voce") return <FoiVocePage />;

  if (loading) {
    return <Carregando />;
  }

  // Assinatura vencida ou e-mail bloqueado: tela de renovar antes do login.
  if (denied) {
    return <AccessDeniedPage denied={denied} onBack={clearDenied} />;
  }

  if (!email) {
    return <LoginPage />;
  }

  return (
    <Routes>
      <Route element={<DashboardLayout />}>
        <Route path="/" element={<Index />} />
        <Route path="/oficina" element={<OficinaPage />} />
        <Route path="/esbocos" element={<EsbocosPage />} />
        <Route path="/raio-x" element={<RaioXPage />} />
        <Route path="/devocional" element={<DevocionalPage />} />
        <Route path="/nomes" element={<NomesPage />} />
        <Route path="/garimpo" element={<GarimpoPage />} />
        <Route path="/mural" element={<MuralPage />} />
        <Route path="/voz-de-deus" element={<VozDeDeusPage />} />
        <Route path="/pulpito" element={<PulpitoPage />} />
        <Route path="/biblia" element={<BibliaPage />} />
        <Route path="/jornada" element={<JornadaPage />} />
        <Route path="/jornada/fontes" element={<JornadaFontesPage />} />
        <Route path="/jornada/:testament/:bookSlug" element={<JornadaLivroPage />} />
        <Route path="/jornada/:testament/:bookSlug/capitulos/:chapter" element={<JornadaCapituloPage />} />
        <Route path="/livraria" element={<LivrariaPage />} />
        <Route path="/livraria/:productSlug" element={<ColecaoPage />} />
        <Route path="/livraria/:productSlug/:volumeSlug" element={<LeitorPage />} />
        <Route path="/meu-perfil" element={<MeuPerfilPage />} />
        <Route path="/meu-perfil/:aba" element={<MeuPerfilPage />} />
        {/* Endereço antigo de Meu plano (e-mails já enviados). */}
        <Route path="/minha-assinatura" element={<Navigate to="/meu-perfil/planos" replace />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
};

const App = () => (
  <QueryClientProvider client={queryClient}>
    <ThemeProvider>
      <FontSizeProvider>
        <AuthProvider>
          <TooltipProvider>
            <Toaster />
            <Sonner />
            <LiberarIdiomaDialog />
            <AvisoVersao />
            <BrowserRouter>
              <FalhaTela><ProtectedRoutes /></FalhaTela>
            </BrowserRouter>
          </TooltipProvider>
        </AuthProvider>
      </FontSizeProvider>
    </ThemeProvider>
  </QueryClientProvider>
);

export default App;
