import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import i18n from "@/i18n";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  Loader2, LogIn, LogOut, KeyRound, Home, Users, Brain, ScrollText, BarChart3, Library, Map, BellRing, ArrowLeft, LayoutGrid, Sun, Moon, X, Mail,
  Wallet, Receipt, CalendarClock, TriangleAlert, Activity, UserRound,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import logo from "@/assets/logo-pt.png";
import { useTheme } from "@/hooks/use-theme";
import DashboardSection from "@/components/admin/DashboardSection";
import UsersSection from "@/components/admin/UsersSection";
import CacheSection from "@/components/admin/CacheSection";
import SermonsSection from "@/components/admin/SermonsSection";
import AnalyticsSection from "@/components/admin/AnalyticsSection";
import LibrarySection from "@/components/admin/LibrarySection";
import JourneyEditorialSection from "@/components/admin/JourneyEditorialSection";
import NotificationsSection from "@/components/admin/NotificationsSection";
import EmailSection from "@/components/admin/EmailSection";
// A ficha completa vem em pedaço separado (só baixa quando o dono abre uma ficha).
const FichaCliente = lazy(() => import("@/components/admin/receita/FichaCliente").then((m) => ({ default: m.FichaCliente })));
import ReceitaSection from "@/components/admin/receita/ReceitaSection";
import { esquecerChaveReceita } from "@/components/admin/receita/receita-dados";
import type { SubReceita } from "@/components/admin/receita/ReceitaComum";
import { Esqueleto, SectionHead } from "@/components/admin/admin-ui";
import { emailAdminDaSessao, lembrarAdmin } from "@/hooks/use-is-admin";
import "@/components/admin/AdminShell.css";

const SS_EMAIL = "fc-admin-email";
const SS_PASS = "fc-admin-pass";

export type Tab = "dashboard" | "analytics" | "users" | "sermons" | "cache" | "livraria" | "jornada" | "notificacoes" | "email" | SubReceita;

type NavItem = { id: Tab; label: string; curto: string; icon: LucideIcon; grupo: string; titulo: string; lede: string };

/* Painel no padrão do app novo (21/11/2026, Aoliabe): lateral azul-noite no computador; no celular,
   cabeçalho com a logo discreta + barra inferior igual à do app + folha "Mais". Só a apresentação mudou:
   login, sessão, RPCs e o fluxo das notificações são os mesmos. */
const NAV: NavItem[] = [
  { id: "dashboard", label: "Início", curto: "Início", icon: Home, grupo: "Painel", titulo: "Painel", lede: "" },
  { id: "analytics", label: "Análises", curto: "Análises", icon: BarChart3, grupo: "Painel", titulo: "Análises", lede: "Como o app está sendo usado: dias, horários, novos acessos e economia da IA." },
  // Setor Receita (27/12/2026, Jafé): grupo próprio logo abaixo do Painel, com as sub-opções dentro.
  { id: "receita", label: "Resumo", curto: "Receita", icon: Wallet, grupo: "Receita", titulo: "Receita", lede: "" },
  { id: "receita-faturas", label: "Faturas", curto: "Faturas", icon: Receipt, grupo: "Receita", titulo: "Faturas", lede: "" },
  { id: "receita-mensalidades", label: "Mensalidades", curto: "Mensalidades", icon: CalendarClock, grupo: "Receita", titulo: "Mensalidades", lede: "" },
  { id: "receita-inadimplentes", label: "Inadimplentes", curto: "Inadimplentes", icon: TriangleAlert, grupo: "Receita", titulo: "Inadimplentes", lede: "" },
  { id: "receita-uso", label: "Uso do app", curto: "Uso", icon: Activity, grupo: "Receita", titulo: "Uso do app", lede: "" },
  { id: "receita-cliente", label: "Ficha do cliente", curto: "Ficha", icon: UserRound, grupo: "Receita", titulo: "Ficha do cliente", lede: "" },
  { id: "users", label: "Assinantes", curto: "Pessoas", icon: Users, grupo: "Pessoas", titulo: "Assinantes", lede: "Quem tem acesso ao app: buscar, liberar, bloquear e corrigir e-mail." },
  { id: "notificacoes", label: "Notificações", curto: "Avisos", icon: BellRing, grupo: "Pessoas", titulo: "Notificações", lede: "Escreva em português; o painel traduz para cada idioma e mostra a prévia antes de enviar." },
  { id: "email", label: "E-mail", curto: "E-mail", icon: Mail, grupo: "Pessoas", titulo: "E-mail", lede: "E-mails do FC pelo Resend: entrega das vendas, histórico com status e mensagens de atendimento." },
  { id: "jornada", label: "Jornada", curto: "Jornada", icon: Map, grupo: "Conteúdo", titulo: "Jornada pela Bíblia", lede: "Gerar, revisar e publicar os capítulos da Jornada." },
  { id: "livraria", label: "Livraria", curto: "Livraria", icon: Library, grupo: "Conteúdo", titulo: "Livraria", lede: "Coleções liberadas por compra (SKU) e acessos dados à mão." },
  { id: "sermons", label: "Esboços", curto: "Esboços", icon: ScrollText, grupo: "Conteúdo", titulo: "Esboços", lede: "" },
  { id: "cache", label: "Cache da IA", curto: "Cache", icon: Brain, grupo: "Conteúdo", titulo: "Cache da IA", lede: "Respostas guardadas para não pagar a IA duas vezes pela mesma pergunta." },
];
// Celular: Receita em destaque na barra (a Jornada foi para o "Mais"). As sub-opções da Receita ficam dentro dela.
const BARRA: Tab[] = ["dashboard", "receita", "users", "notificacoes"];
const ehReceita = (t: Tab) => t === "receita" || t.startsWith("receita-");
const SS_CLIENTE = "fc-admin-receita-cliente";
const TABS = NAV.map((n) => n.id);

const tabDaUrl = (): Tab => {
  const h = window.location.hash.replace("#", "");
  return (TABS as string[]).includes(h) ? (h as Tab) : "dashboard";
};

const AdminPage = () => {
  // O painel é sempre exibido em português do Brasil, independente do idioma do app.
  const t = i18n.getFixedT("pt-BR");
  const navigate = useNavigate();
  const { theme, toggleTheme } = useTheme();
  const [authed, setAuthed] = useState(false);
  // Admin pela sessão do app (e-mail confirmado em admin_users): entra direto, sem senha.
  const [sessaoEmail, setSessaoEmail] = useState<string | null>(null);
  const [conferindoSessao, setConferindoSessao] = useState(true);
  // Já vem com o e-mail que está logado no app (o dono só digita a senha).
  const [adminEmail, setAdminEmail] = useState(() => {
    try { return localStorage.getItem("fc-sermon-auth-email") ?? ""; } catch { return ""; }
  });
  const [adminPass, setAdminPass] = useState("");
  const [loading, setLoading] = useState(false);
  const [loginError, setLoginError] = useState("");

  const [tab, setTabState] = useState<Tab>(tabDaUrl);
  const [buscarAssinante, setBuscarAssinante] = useState(0);
  const [clienteEmail, setClienteEmail] = useState(() => { try { return sessionStorage.getItem(SS_CLIENTE) ?? ""; } catch { return ""; } });
  // Ficha do cliente em tela cheia por cima da lista (a lista fica montada e escondida: volta na mesma posição e filtro).
  const [ficha, setFicha] = useState<{ email: string; rolagem: number } | null>(null);
  const fichaRef = useRef(ficha);
  fichaRef.current = ficha;
  const focoAntes = useRef<HTMLElement | null>(null);
  const fecharFichaJa = useCallback(() => {
    const rolagem = fichaRef.current?.rolagem ?? 0;
    setFicha(null);
    requestAnimationFrame(() => { window.scrollTo(0, rolagem); focoAntes.current?.focus({ preventScroll: true }); });
  }, []);
  useEffect(() => {
    const aoVoltar = () => { if (fichaRef.current) fecharFichaJa(); };
    window.addEventListener("popstate", aoVoltar);
    return () => window.removeEventListener("popstate", aoVoltar);
  }, [fecharFichaJa]);
  const [maisOpen, setMaisOpen] = useState(false);
  const maisBtnRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  const [pwOpen, setPwOpen] = useState(false);
  const [newPw, setNewPw] = useState("");
  const [newPw2, setNewPw2] = useState("");

  const ir = useCallback((id: Tab, opts?: { buscar?: boolean }) => {
    setTabState(id);
    setFicha(null);
    setMaisOpen(false);
    // Só o atalho "Buscar assinante" põe o cursor na busca (abrir a aba pela barra não abre o teclado).
    setBuscarAssinante((n) => (opts?.buscar ? n + 1 : 0));
    // A aba fica no endereço (#notificacoes): recarregar o PWA volta no mesmo lugar.
    navigate({ search: window.location.search, hash: id }, { replace: true });
    window.scrollTo(0, 0);
  }, [navigate]);

  // Na sessão, as RPCs admin_* recebem o e-mail da sessão e senha vazia (verify_admin aceita a sessão).
  const creds = sessaoEmail
    ? { _admin_email: sessaoEmail, _admin_password: "" }
    : { _admin_email: sessionStorage.getItem(SS_EMAIL) || "", _admin_password: sessionStorage.getItem(SS_PASS) || "" };

  useEffect(() => {
    let ativo = true;
    const e = sessionStorage.getItem(SS_EMAIL);
    const p = sessionStorage.getItem(SS_PASS);
    if (e && p) setAuthed(true);
    emailAdminDaSessao()
      .then((email) => { if (ativo && email) { setSessaoEmail(email); setAuthed(true); } })
      .catch(() => { /* sem sessão: login antigo */ })
      .finally(() => { if (ativo) setConferindoSessao(false); });
    return () => { ativo = false; };
  }, []);

  // Marca o <body> enquanto o painel está aberto (os diálogos abrem fora do .adm-root; ver AdminShell.css).
  useEffect(() => {
    document.body.classList.add("adm-on");
    return () => document.body.classList.remove("adm-on");
  }, []);

  // Link direto para uma aba (ex.: /fc-control-panel#notificacoes) com a página já aberta.
  useEffect(() => {
    const onHash = () => { setTabState(tabDaUrl()); setMaisOpen(false); setFicha(null); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  // Folha "Mais" como diálogo modal: Esc fecha, Tab fica dentro, o fundo não rola e o foco volta ao botão "Mais".
  // Se a janela crescer até ao computador (lateral à vista), a folha fecha.
  useEffect(() => {
    if (!maisOpen) return;
    const botao = maisBtnRef.current;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { setMaisOpen(false); return; }
      if (e.key !== "Tab" || !sheetRef.current) return;
      const focaveis = sheetRef.current.querySelectorAll<HTMLElement>("button, a[href]");
      if (!focaveis.length) return;
      const primeiro = focaveis[0], ultimo = focaveis[focaveis.length - 1];
      if (e.shiftKey && document.activeElement === primeiro) { e.preventDefault(); ultimo.focus(); }
      else if (!e.shiftKey && document.activeElement === ultimo) { e.preventDefault(); primeiro.focus(); }
    };
    const mq = window.matchMedia("(min-width: 1024px)");
    const onMq = () => { if (mq.matches) setMaisOpen(false); };
    window.addEventListener("keydown", onKey);
    mq.addEventListener("change", onMq);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      mq.removeEventListener("change", onMq);
      document.body.style.overflow = overflow;
      botao?.focus();
    };
  }, [maisOpen]);

  // Tabelas que viram cartões no celular (CSS display:grid) perdem os papéis de tabela no Safari/VoiceOver:
  // os papéis vão explícitos em toda .adm-table do painel.
  useEffect(() => {
    const raiz = rootRef.current;
    if (!raiz) return;
    const marcar = () => {
      raiz.querySelectorAll("table.adm-table").forEach((t) => {
        if (!t.getAttribute("role")) t.setAttribute("role", "table");
        t.querySelectorAll("thead, tbody").forEach((g) => !g.getAttribute("role") && g.setAttribute("role", "rowgroup"));
        t.querySelectorAll("tr").forEach((r) => !r.getAttribute("role") && r.setAttribute("role", "row"));
        t.querySelectorAll("th").forEach((c) => !c.getAttribute("role") && c.setAttribute("role", "columnheader"));
        t.querySelectorAll("td").forEach((c) => !c.getAttribute("role") && c.setAttribute("role", "cell"));
      });
    };
    marcar();
    const obs = new MutationObserver(marcar);
    obs.observe(raiz, { childList: true, subtree: true });
    return () => obs.disconnect();
  });

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError("");
    setLoading(true);
    const { data, error } = await supabase.rpc("verify_admin", {
      _email: adminEmail.trim().toLowerCase(),
      _password: adminPass,
    });
    setLoading(false);
    if (error || !data) {
      setLoginError(t("admin.errorInvalid"));
      return;
    }
    sessionStorage.setItem(SS_EMAIL, adminEmail.trim().toLowerCase());
    sessionStorage.setItem(SS_PASS, adminPass);
    // Atalho "Admin" no app deste aparelho (só aparece se o app estiver com este mesmo e-mail).
    lembrarAdmin(adminEmail.trim().toLowerCase());
    setAuthed(true);
    setAdminPass("");
  };

  const handleLogout = () => {
    setFicha(null);
    // Na sessão do app, "sair do painel" é só voltar ao app (a conta continua logada).
    if (sessaoEmail) { navigate("/"); return; }
    lembrarAdmin(null);
    sessionStorage.removeItem(SS_EMAIL);
    sessionStorage.removeItem(SS_PASS);
    esquecerChaveReceita();
    setAuthed(false);
  };

  // Sessão recusada no meio do uso (expirou ou o e-mail saiu de admin_users): volta ao login antigo com aviso.
  const handleUnauthorized = () => {
    setFicha(null);
    if (sessaoEmail) {
      setSessaoEmail(null);
      setAuthed(!!(sessionStorage.getItem(SS_EMAIL) && sessionStorage.getItem(SS_PASS)));
      setLoginError("A sessão de admin não vale mais. Entre com e-mail e senha do painel.");
      return;
    }
    handleLogout();
  };

  const handleChangePassword = async () => {
    if (newPw.length < 6) return toast.error(t("admin.passwordTooShort"));
    if (newPw !== newPw2) return toast.error(t("admin.passwordMismatch"));
    const { error } = await supabase.rpc("admin_change_password", { ...creds, _new_password: newPw });
    if (error) return toast.error(t("common.error"));
    sessionStorage.setItem(SS_PASS, newPw);
    toast.success(t("admin.passwordChanged"));
    setNewPw("");
    setNewPw2("");
    setPwOpen(false);
  };

  const temaLabel = theme === "dark" ? "Tema claro" : "Tema escuro";
  const TemaIcon = theme === "dark" ? Sun : Moon;

  if (!authed && conferindoSessao) {
    return (
      <div className="adm-root adm-login">
        <div className="adm-login-box" role="status" aria-label="Conferindo acesso">
          <img src={logo} alt="" />
          <Loader2 className="h-8 w-8 animate-spin text-gold-ink" aria-hidden="true" />
          <p className="adm-lede">Conferindo o seu acesso…</p>
        </div>
      </div>
    );
  }

  if (!authed) {
    return (
      <div className="adm-root adm-login">
        <img className="adm-wm" src={logo} alt="" aria-hidden="true" />
        <div className="adm-login-box">
          <img src={logo} alt="Ferramentas do Cristão" />
          <div className="adm-card">
            <span className="adm-eyebrow">Ferramentas do Cristão</span>
            <h1 className="adm-h1">{t("admin.title")}</h1>
            <p className="adm-lede">Acesso só para a equipe. Entre com o e-mail e a senha do painel.</p>
            <form onSubmit={handleLogin} className="mt-5 space-y-4">
              <div>
                <label className="adm-label" htmlFor="adm-email">{t("admin.emailLabel")}</label>
                <input id="adm-email" className="adm-field" type="email" autoComplete="username" value={adminEmail} onChange={(e) => setAdminEmail(e.target.value)} placeholder="admin@..." />
              </div>
              <div>
                <label className="adm-label" htmlFor="adm-pass">{t("admin.passwordLabel")}</label>
                <input id="adm-pass" className="adm-field" type="password" autoComplete="current-password" value={adminPass} onChange={(e) => setAdminPass(e.target.value)} />
              </div>
              {loginError && <p className="adm-error" role="alert">{loginError}</p>}
              <button type="submit" className="adm-btn w-full" disabled={loading}>
                {loading ? <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" /> : <LogIn className="h-5 w-5" aria-hidden="true" />}
                {t("admin.button")}
              </button>
            </form>
          </div>
          <Link to="/" className="adm-back"><ArrowLeft className="h-5 w-5" aria-hidden="true" />Voltar ao app</Link>
        </div>
      </div>
    );
  }

  const atual = NAV.find((n) => n.id === tab)!;
  const abrirCliente = (email: string) => {
    setClienteEmail(email);
    try { sessionStorage.setItem(SS_CLIENTE, email); } catch { /* sem armazenamento: só nesta tela */ }
    focoAntes.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setFicha({ email, rolagem: window.scrollY });
    window.scrollTo(0, 0);
    // O "voltar" do celular fecha a ficha (e não o painel).
    try { window.history.pushState({ ...(window.history.state ?? {}), fcFicha: 1 }, ""); } catch { /* ignora */ }
  };
  const fecharFicha = () => {
    if (window.history.state?.fcFicha) { window.history.back(); return; } // o popstate fecha
    fecharFichaJa();
  };

  const renderSection = () => {
    switch (tab) {
      case "dashboard": return <DashboardSection creds={creds} onIr={ir} />;
      case "analytics": return <AnalyticsSection creds={creds} />;
      case "users": return <UsersSection creds={creds} onUnauthorized={handleUnauthorized} focarBusca={buscarAssinante} abrirCliente={abrirCliente} />;
      case "livraria": return <LibrarySection creds={creds} onUnauthorized={handleUnauthorized} />;
      case "jornada": return <JourneyEditorialSection credentials={creds} />;
      case "notificacoes": return <NotificationsSection creds={creds} onUnauthorized={handleUnauthorized} />;
      case "email": return <EmailSection creds={creds} onUnauthorized={handleUnauthorized} />;
      case "sermons": return <SermonsSection />;
      case "cache": return <CacheSection creds={creds} />;
      default:
        return <ReceitaSection creds={creds} sub={tab} onIr={(s) => ir(s)} onUnauthorized={handleUnauthorized} clienteEmail={clienteEmail} abrirCliente={abrirCliente} sessao />;
    }
  };

  const grupos = [...new Set(NAV.map((n) => n.grupo))];
  // As sub-opções da Receita não repetem no "Mais" (ficam dentro da Receita, na barra).
  const mais = NAV.filter((n) => !BARRA.includes(n.id) && !ehReceita(n.id));

  return (
    <div className="adm-root" ref={rootRef}>
      {/* Computador: lateral azul-noite, com a marca discreta no topo e "Voltar ao app" sempre à vista. */}
      <aside className="adm-side" aria-label="Menu do painel">
        <Link to="/" className="adm-brand" aria-label="Ferramentas do Cristão: voltar ao app">
          <img src={logo} alt="" />
          <span><b>Ferramentas do Cristão</b><small>Painel do dono</small></span>
        </Link>
        <nav className="adm-side-nav">
          {grupos.map((g) => (
            <div key={g}>
              <p className="adm-side-group">{g}</p>
              {NAV.filter((n) => n.grupo === g).map((item) => (
                <button key={item.id} type="button" className="adm-side-item" aria-current={tab === item.id ? "page" : undefined} onClick={() => ir(item.id)}>
                  <item.icon aria-hidden="true" />{item.label}
                </button>
              ))}
            </div>
          ))}
        </nav>
        <div className="adm-side-foot">
          <Link to="/" className="adm-side-item adm-side-app"><ArrowLeft aria-hidden="true" />Voltar ao app</Link>
          <button type="button" className="adm-side-item" onClick={toggleTheme}><TemaIcon aria-hidden="true" />{temaLabel}</button>
          {!sessaoEmail && <button type="button" className="adm-side-item" onClick={() => setPwOpen(true)}><KeyRound aria-hidden="true" />{t("admin.changePassword")}</button>}
          {!sessaoEmail && <button type="button" className="adm-side-item adm-side-danger" onClick={handleLogout}><LogOut aria-hidden="true" />{t("admin.logout")}</button>}
          {sessaoEmail && <p className="adm-side-who">Entrou pela conta {sessaoEmail}</p>}
        </div>
      </aside>

      <div className="adm-shell">
        {/* Celular: logo pequena, nome da aba, tema e "App" (voltar) sempre visíveis. */}
        <header className="adm-top">
          <img className="adm-top-logo" src={logo} alt="Ferramentas do Cristão" />
          <p className="adm-top-title">Painel</p>
          <button type="button" className="adm-iconbtn" onClick={toggleTheme} aria-label={temaLabel} title={temaLabel}>
            <TemaIcon className="h-6 w-6" aria-hidden="true" />
          </button>
          <Link to="/" className="adm-back" aria-label="Voltar ao app"><ArrowLeft className="h-5 w-5" aria-hidden="true" />App</Link>
        </header>

        <main className="adm-main" id="adm-conteudo">
          <img className="adm-wm" src={logo} alt="" aria-hidden="true" />
          <div hidden={ficha !== null}>
            {tab !== "dashboard" && !ehReceita(tab) && <SectionHead title={atual.titulo} lede={atual.lede || undefined} />}
            {renderSection()}
          </div>
          {ficha && (
            <Suspense fallback={<div className="adm-card"><Esqueleto linhas={8} label="Abrindo a ficha" /></div>}>
              <FichaCliente key={ficha.email} creds={creds} email={ficha.email} onUnauthorized={handleUnauthorized} onVoltar={fecharFicha} />
            </Suspense>
          )}
        </main>
      </div>

      {/* Celular: barra inferior no mesmo desenho da barra do app. */}
      <nav className="adm-bnav" aria-label="Menu do painel">
        <div className="adm-bnav-bar">
          {BARRA.map((id) => {
            const item = NAV.find((n) => n.id === id)!;
            return (
              <button key={id} type="button" className="adm-bnav-tab" aria-current={tab === id || (id === "receita" && ehReceita(tab)) ? "page" : undefined} onClick={() => ir(id)}>
                <span className="adm-bnav-pill"><item.icon aria-hidden="true" /></span><span>{item.curto}</span>
              </button>
            );
          })}
          <button ref={maisBtnRef} type="button" className="adm-bnav-tab" aria-haspopup="dialog" aria-expanded={maisOpen}
            aria-current={mais.some((m) => m.id === tab) ? "page" : undefined} onClick={() => setMaisOpen(true)}>
            <span className="adm-bnav-pill"><LayoutGrid aria-hidden="true" /></span><span>Mais</span>
          </button>
        </div>
      </nav>

      {maisOpen && (
        <>
          <div className="adm-sheet-overlay" onClick={() => setMaisOpen(false)} aria-hidden="true" />
          <div ref={sheetRef} className="adm-sheet" role="dialog" aria-modal="true" aria-labelledby="adm-mais-titulo">
            <div className="adm-sheet-grab" aria-hidden="true" />
            <div className="adm-sheet-head">
              <h2 id="adm-mais-titulo">Mais do painel</h2>
              <button type="button" className="adm-iconbtn" onClick={() => setMaisOpen(false)} aria-label="Fechar" autoFocus><X className="h-6 w-6" aria-hidden="true" /></button>
            </div>
            <div className="adm-sheet-grid">
              {mais.map((item) => (
                <button key={item.id} type="button" className="adm-sheet-card" aria-current={tab === item.id ? "page" : undefined} onClick={() => ir(item.id)}>
                  <span className="adm-tile"><item.icon aria-hidden="true" /></span>{item.label}
                </button>
              ))}
            </div>
            <p className="adm-sec">Ajustes</p>
            <Link to="/" className="adm-sheet-row"><ArrowLeft aria-hidden="true" />Voltar ao app</Link>
            <button type="button" className="adm-sheet-row" onClick={toggleTheme}><TemaIcon aria-hidden="true" />{temaLabel}</button>
            {!sessaoEmail && <button type="button" className="adm-sheet-row" onClick={() => { setMaisOpen(false); setPwOpen(true); }}><KeyRound aria-hidden="true" />{t("admin.changePassword")}</button>}
            {!sessaoEmail && <button type="button" className="adm-sheet-row is-danger" onClick={handleLogout}><LogOut aria-hidden="true" />{t("admin.logout")}</button>}
            {sessaoEmail && <p className="adm-kpi-hint" style={{ padding: "10px 6px 0", wordBreak: "break-all" }}>Entrou pela conta {sessaoEmail}</p>}
          </div>
        </>
      )}

      <Dialog open={pwOpen} onOpenChange={setPwOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>{t("admin.changePasswordTitle")}</DialogTitle></DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5"><Label>{t("admin.newPassword")}</Label><Input type="password" value={newPw} onChange={(e) => setNewPw(e.target.value)} /></div>
            <div className="space-y-1.5"><Label>{t("admin.confirmPassword")}</Label><Input type="password" value={newPw2} onChange={(e) => setNewPw2(e.target.value)} /></div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setPwOpen(false)}>{t("admin.cancel")}</Button>
            <Button onClick={handleChangePassword}>{t("admin.save")}</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdminPage;
