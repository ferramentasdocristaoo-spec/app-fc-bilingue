import { createContext, useCallback, useContext, useEffect, useState, ReactNode } from "react";
import i18n from "i18next";
import { supabase } from "@/integrations/supabase/client";
import { setLanguageManually } from "@/i18n";
import { idiomasLiberados, lerIdiomasExtras, matchAppLanguage, setPlanoAtual, type PlanoAcesso } from "@/i18n/app-languages";
import { CHECKOUT_IDIOMA_ABERTO_KEY } from "@/lib/liberar-idioma";
import { abrirDispositivo, emprestadoAcabou, entrarNoDispositivo, exigeCodigo, guardarProva, sairDoDispositivo, type Aviso, type Cheio, type ErroEntrada } from "@/lib/aparelho";
import { CONFERIR, esquecerAssinatura } from "@/lib/minha-assinatura";
import { esquecerPerfil } from "@/lib/perfil";
import { esquecerPushAoSair } from "@/lib/push";
import { lembrarAdmin } from "@/hooks/use-is-admin";

type AccessStatus = "ok" | "notApproved" | "blocked" | "expired" | "unavailable";
/** Motivos que levam à tela de acesso encerrado (AccessDeniedPage). */
export type DeniedStatus = "blocked" | "expired";

export interface AccessDenied {
  status: DeniedStatus;
  email: string;
  /** plan_name do sku_plans (decide para onde vai o botão Renovar); null/ausente = desconhecido. */
  plan?: string | null;
}

interface AuthContextType {
  email: string | null;
  loading: boolean;
  /** Preenchido quando a assinatura venceu ou o e-mail foi bloqueado: o App mostra a tela de renovar. */
  denied: AccessDenied | null;
  clearDenied: () => void;
  /** pending = "checkEmail" quando o link mágico foi enviado e falta o usuário clicar; "codigo" quando falta o código do e-mail. */
  signIn: (email: string, password?: string) => Promise<{ error: string | null; pending?: "checkEmail" | "codigo" }>;
  /** Login com código (ou a senha de admin do dono). cheio = a pessoa precisa escolher qual dispositivo desconectar. */
  entrar: (email: string, prova: { codigo?: string; senha?: string }, opcoes?: { tirar?: string[]; temporario?: boolean }) => Promise<{ erro?: ErroEntrada | "unavailable"; cheio?: Cheio }>;
  /** O servidor tirou este dispositivo da conta: a tela de entrada explica e já traz o e-mail. */
  saida: Saida | null;
  /** Login com código ligado no servidor: mostra Meus dispositivos. */
  dispositivos: { avisos: Aviso[]; confirmado: boolean } | null;
  reconferir: () => void;
  signOut: () => void;
}

export interface Saida { motivo: "codigo" | "desconectado" | "bloqueado"; email: string }
/** De volta ao app depois deste tempo, confere de novo se o dispositivo continua conectado. */
const RECONFERIR_MS = 15 * 60_000;

export const AUTH_KEY = "fc-sermon-auth-email";

/**
 * "email" (padrão): login antigo, só confere se o e-mail está liberado.
 * "magiclink": Supabase Auth com link mágico — gera o JWT que o Worker de conteúdo confere.
 * "password": Supabase Auth com e-mail + senha — também gera JWT real, sem depender de SMTP.
 * Só ligue "magiclink" depois de configurar SMTP próprio no Supabase (ver relatório).
 */
type AuthMode = "email" | "magiclink" | "password";
export const AUTH_MODE: AuthMode =
  import.meta.env.VITE_AUTH_MODE === "magiclink"
    ? "magiclink"
    : import.meta.env.VITE_AUTH_MODE === "password"
      ? "password"
      : "email";

const RPC_STATUS: Record<string, AccessStatus> = {
  ok: "ok",
  not_approved: "notApproved",
  blocked: "blocked",
  expired: "expired",
};

interface AccessInfo {
  status: AccessStatus;
  plano: PlanoAcesso | null;
}

/**
 * Confere a liberação e o plano: RPC app_access_info (migração 20261114010000) → RPC app_access_status
 * (20261102010000) → leitura direta da tabela (instalações antigas). Falha de rede = "unavailable":
 * quem já estava logado continua (o app abre sem internet), quem está entrando vê um aviso.
 */
/** Momento em que o banco respondeu que a RPC app_access_info não existe (migração ainda não aplicada). */
export const SEM_ACCESS_INFO_KEY = "fc-sem-app-access-info";
/** Depois disso pergunta de novo: quando o SQL for aplicado, o plano passa a valer sem precisar fechar a aba/PWA. */
export const SEM_ACCESS_INFO_TTL_MS = 10 * 60 * 1000;

function rpcInexistente(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === "PGRST202";
}

function lembrouSemAccessInfo(): boolean {
  try {
    const desde = Number(sessionStorage.getItem(SEM_ACCESS_INFO_KEY));
    return desde > 0 && Date.now() - desde < SEM_ACCESS_INFO_TTL_MS;
  } catch {
    return false;
  }
}

async function checkAccess(email: string): Promise<AccessInfo> {
  // RPCs novas ainda fora dos tipos gerados. Se o banco já disse que app_access_info não existe,
  // não pergunta de novo por 10 min (evita um 404 a cada abertura até o SQL ser aplicado).
  const pularInfo = lembrouSemAccessInfo();
  const info = pularInfo
    ? { data: null, error: { code: "PGRST202" } }
    : ((await supabase.rpc("app_access_info" as never, { _email: email } as never)) as { data: unknown; error: unknown });
  if (!pularInfo && rpcInexistente(info.error)) {
    try { sessionStorage.setItem(SEM_ACCESS_INFO_KEY, String(Date.now())); } catch { /* modo privado */ }
  }
  if (!info.error && info.data && typeof info.data === "object") {
    const d = info.data as { status?: string; plan?: string | null; idiomas_liberados?: boolean; idiomas_extras?: unknown };
    const status = RPC_STATUS[d.status ?? ""];
    const extras = lerIdiomasExtras(d.idiomas_extras);
    if (status) return { status, plano: { plan: d.plan ?? null, idiomasLiberados: d.idiomas_liberados === true, ...(extras.length ? { idiomasExtras: extras } : {}) } };
  }

  const rpc = (await supabase.rpc("app_access_status" as never, { _email: email } as never)) as { data: unknown; error: unknown };
  if (!rpc.error && typeof rpc.data === "string" && RPC_STATUS[rpc.data]) return { status: RPC_STATUS[rpc.data], plano: null };

  const { data, error } = await supabase
    .from("approved_emails")
    .select("id, bloqueado, expires_at, plan")
    .eq("email", email)
    .maybeSingle();
  if (error) return { status: "unavailable", plano: null };
  if (!data) return { status: "notApproved", plano: null };
  const plano: PlanoAcesso = { plan: data.plan ?? null, idiomasLiberados: false };
  if (data.bloqueado) return { status: "blocked", plano };
  if (data.expires_at && new Date(data.expires_at) < new Date()) return { status: "expired", plano };
  return { status: "ok", plano };
}

/** Guarda o plano e, se o idioma em uso ficou fora dele, troca para o primeiro liberado. */
function aplicarPlano(plano: PlanoAcesso | null) {
  setPlanoAtual(plano);
  const liberados = idiomasLiberados(plano);
  const atual = matchAppLanguage(i18n.resolvedLanguage || i18n.language || "pt-PT");
  if (!liberados.includes(atual)) void setLanguageManually(liberados[0]);
}

/** Apaga deste dispositivo tudo o que é da conta (os esboços continuam, como sempre foi ao sair). */
function esquecerConta() {
  void esquecerPushAoSair().catch(() => {});
  lembrarAdmin(null);
  sairDoDispositivo();
  esquecerAssinatura();
  esquecerPerfil();
  localStorage.removeItem(AUTH_KEY);
  setPlanoAtual(null);
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const [email, setEmail] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState<AccessDenied | null>(null);
  const [saida, setSaida] = useState<Saida | null>(null);
  const [dispositivos, setDispositivos] = useState<{ avisos: Aviso[]; confirmado: boolean } | null>(null);
  const reconferir = useCallback(() => window.dispatchEvent(new Event(CONFERIR)), []);

  useEffect(() => {
    let active = true;

    // Resultado da conferência para alguém que já estava dentro (sessão salva ou Supabase Auth).
    const aplicarStatus = async (normalized: string, info: AccessInfo) => {
      if (!active) return;
      if (info.status === "ok") {
        aplicarPlano(info.plano);
        localStorage.setItem(AUTH_KEY, normalized);
        setEmail(normalized);
        return;
      }
      if (info.status === "unavailable") return; // sem rede: mantém como está
      localStorage.removeItem(AUTH_KEY);
      setPlanoAtual(null);
      setEmail(null);
      if (info.status === "blocked" || info.status === "expired") setDenied({ status: info.status, email: normalized, plan: info.plano?.plan ?? null });
      if (AUTH_MODE !== "email") await supabase.auth.signOut();
    };

    // Voltou do checkout de um idioma (aba/PWA visível de novo): confere o plano outra vez para o idioma
    // comprado aparecer sem sair e entrar. Só nas 2 h depois de abrir o checkout e no máximo 1x a cada 20 s.
    let ultimaConferencia = 0;
    const aoVoltar = () => {
      if (document.visibilityState !== "visible") return;
      let aberto = 0;
      try { aberto = Number(localStorage.getItem(CHECKOUT_IDIOMA_ABERTO_KEY)) || 0; } catch { /* sem armazenamento */ }
      if (!aberto || Date.now() - aberto > 2 * 60 * 60 * 1000 || Date.now() - ultimaConferencia < 20_000) return;
      const atual = localStorage.getItem(AUTH_KEY);
      if (!atual) return;
      ultimaConferencia = Date.now();
      void checkAccess(atual).then((info) => { if (active && info.status === "ok") setPlanoAtual(info.plano); }).catch(() => { /* sem rede */ });
    };
    document.addEventListener("visibilitychange", aoVoltar);
    window.addEventListener("focus", aoVoltar);
    const pararDeOuvir = () => {
      document.removeEventListener("visibilitychange", aoVoltar);
      window.removeEventListener("focus", aoVoltar);
    };

    if (AUTH_MODE === "email") {
      // "Este computador não é meu": o navegador foi fechado (ou passaram 12 h). Sai antes de mostrar qualquer coisa.
      if (emprestadoAcabou()) esquecerConta();
      const saved = localStorage.getItem(AUTH_KEY);
      if (saved) { guardarProva(saved); setEmail(saved); } // abre já (também sem internet) e confere em seguida
      setLoading(false);
      let ultima = 0;
      const conferir = async () => {
        const atual = localStorage.getItem(AUTH_KEY);
        if (!atual) return;
        ultima = Date.now();
        if (emprestadoAcabou()) { esquecerConta(); setDispositivos(null); setEmail(null); return; }
        const info = await checkAccess(atual);
        if (localStorage.getItem(AUTH_KEY) !== atual) return; // saiu enquanto a resposta vinha
        await aplicarStatus(atual, info);
        if (info.status !== "ok") return;
        const ap = await abrirDispositivo(atual, i18n.resolvedLanguage || i18n.language || "pt-PT");
        if (!active || localStorage.getItem(AUTH_KEY) !== atual) return;
        if (ap.exigir === false) { setDispositivos(null); return; }
        if (ap.status === "ok") { setDispositivos({ avisos: ap.avisos, confirmado: ap.confirmado }); return; }
        esquecerConta(); setDispositivos(null); setEmail(null); setSaida({ motivo: ap.status, email: atual });
      };
      const tentar = () => void conferir().catch(() => { /* sem rede: fica como está */ });
      const voltou = () => { if (document.visibilityState === "visible" && Date.now() - ultima > RECONFERIR_MS) tentar(); };
      tentar();
      window.addEventListener(CONFERIR, tentar);
      document.addEventListener("visibilitychange", voltou);
      return () => { active = false; pararDeOuvir(); window.removeEventListener(CONFERIR, tentar); document.removeEventListener("visibilitychange", voltou); };
    }

    const applySession = async (sessionEmail: string | null | undefined) => {
      if (!sessionEmail) {
        if (active) setEmail(null);
        return;
      }
      const normalized = sessionEmail.trim().toLowerCase();
      const info = await checkAccess(normalized);
      await aplicarStatus(normalized, info);
    };

    supabase.auth.getSession().then(async ({ data }) => {
      await applySession(data.session?.user.email);
      if (active) setLoading(false);
    });
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN") void applySession(session?.user.email);
      if (event === "SIGNED_OUT" && active) {
        localStorage.removeItem(AUTH_KEY);
        setEmail(null);
      }
    });
    return () => {
      active = false;
      pararDeOuvir();
      listener.subscription.unsubscribe();
    };
  }, []);

  const signIn = async (inputEmail: string, password?: string) => {
    const normalizedEmail = inputEmail.trim().toLowerCase();
    const info = await checkAccess(normalizedEmail);
    if (info.status === "blocked" || info.status === "expired") {
      setDenied({ status: info.status, email: normalizedEmail, plan: info.plano?.plan ?? null });
      return { error: info.status };
    }
    if (info.status !== "ok") return { error: info.status };

    if (AUTH_MODE === "password") {
      if (!password) return { error: "passwordEmpty" };
      const { error } = await supabase.auth.signInWithPassword({ email: normalizedEmail, password });
      if (error) return { error: "invalidCredentials" };
      // onAuthStateChange(SIGNED_IN) confere de novo a liberação e grava o e-mail.
      aplicarPlano(info.plano);
      localStorage.setItem(AUTH_KEY, normalizedEmail);
      setEmail(normalizedEmail);
      return { error: null };
    }

    if (AUTH_MODE === "magiclink") {
      const { error } = await supabase.auth.signInWithOtp({
        email: normalizedEmail,
        options: { emailRedirectTo: window.location.origin, shouldCreateUser: true },
      });
      if (error) return { error: error.message };
      return { error: null, pending: "checkEmail" as const };
    }

    try { if (await exigeCodigo()) return { error: null, pending: "codigo" as const }; } catch { return { error: "unavailable" }; }
    concluir(normalizedEmail, info.plano);
    return { error: null };
  };

  const concluir = (quem: string, plano: PlanoAcesso | null) => {
    aplicarPlano(plano);
    localStorage.setItem(AUTH_KEY, quem);
    setSaida(null);
    setEmail(quem);
  };

  const entrar: AuthContextType["entrar"] = async (inputEmail, prova, opcoes) => {
    const quem = inputEmail.trim().toLowerCase();
    const r = await entrarNoDispositivo(quem, prova, i18n.resolvedLanguage || i18n.language || "pt-PT", opcoes);
    if (r.ok === false && !("desligado" in r)) return "cheio" in r ? { cheio: r.cheio } : { erro: r.erro };
    // Desligado no servidor enquanto a pessoa digitava: entra como sempre, só com o e-mail.
    const info = await checkAccess(quem);
    if (info.status !== "ok") return { erro: info.status === "unavailable" ? "unavailable" : "sem_acesso" };
    if (r.ok) setDispositivos({ avisos: [], confirmado: true });
    concluir(quem, info.plano);
    return {};
  };

  const signOut = () => {
    // O aparelho para de receber as mensagens desta conta e o atalho Admin some.
    esquecerConta();
    setDispositivos(null);
    setEmail(null);
    if (AUTH_MODE !== "email") void supabase.auth.signOut();
  };

  const clearDenied = () => setDenied(null);

  return (
    <AuthContext.Provider value={{ email, loading, denied, clearDenied, signIn, entrar, saida, dispositivos, reconferir, signOut }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used within AuthProvider");
  return context;
};
