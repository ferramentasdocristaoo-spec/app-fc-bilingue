import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AUTH_MODE, useAuth } from "@/hooks/use-auth";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { Loader2 } from "lucide-react";
import { appLogo } from "@/lib/branding";
import { toast } from "@/hooks/use-toast";
import { emailEDoDono, lembrarAdmin } from "@/hooks/use-is-admin";
import { supabase } from "@/integrations/supabase/client";
import { CampoCodigo } from "@/components/CampoCodigo";
import { ESPERA_REENVIO_MS, Reenviar } from "@/components/Reenviar";
import { BotaoCerteza, LinhaDispositivo } from "@/components/ListaDispositivos";
import { esteNavegador, nomeDoDispositivo, type Cheio, type ErroEntrada } from "@/lib/aparelho";
import { pedirCodigo, type ErroCodigo } from "@/lib/minha-assinatura";
import { WHATSAPP_PADRAO } from "../../supabase/functions/_shared/email/modelos";
import "./MeuPerfil.css";

const LoginPage = () => {
  const { t, i18n } = useTranslation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  // Dono (23/12/2026): todo mundo entra só com o e-mail; no e-mail do dono a tela pede também a senha de admin,
  // que já deixa o painel Admin aberto nesta sessão do app.
  const [senhaDono, setSenhaDono] = useState(false);
  const usePassword = AUTH_MODE === "password" || senhaDono;
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const { signIn, entrar, saida } = useAuth();
  // Login com código (só quando ligado no servidor): e-mail → código → (sem vaga) escolher quem desconectar.
  const [passo, setPasso] = useState<"email" | "codigo" | "cheio">("email");
  const [codigo, setCodigo] = useState("");
  const [reenviarAte, setReenviarAte] = useState(0);
  const [alheio, setAlheio] = useState(false);
  const [cheio, setCheio] = useState<Cheio | null>(null);
  const [erroCodigo, setErroCodigo] = useState<ErroCodigo | ErroEntrada | "unavailable" | null>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const idioma = i18n.resolvedLanguage || i18n.language;
  const navegador = esteNavegador();
  useEffect(() => { if (saida) setEmail(saida.email); }, [saida]);
  useEffect(() => { if (passo === "cheio") titulo.current?.focus(); }, [passo]);

  const mandarCodigo = async () => {
    setLoading(true); setErroCodigo(null); setCodigo("");
    const e = await pedirCodigo(email.trim().toLowerCase(), idioma);
    // Mesmo sem conseguir mandar, o campo aparece: o suporte pode passar um código.
    setReenviarAte(e ? 0 : Date.now() + ESPERA_REENVIO_MS);
    setErroCodigo(e); setPasso("codigo"); setLoading(false);
  };
  const tentarEntrar = async (tirar: string[] = []) => {
    setLoading(true); setErroCodigo(null);
    const r = await entrar(email, senhaDono ? { senha: password } : { codigo }, { tirar, temporario: alheio });
    setLoading(false);
    if (r.cheio) { setCheio(r.cheio); setPasso("cheio"); }
    else if (r.erro) { setErroCodigo(r.erro); if (!senhaDono) setPasso("codigo"); else setPasso("email"); }
  };

  const confirmarCodigo = (e: React.FormEvent) => {
    e.preventDefault();
    if (codigo.length === 6 && !loading) void tentarEntrar();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");

    if (!email.trim()) {
      setError(t("login.errorEmpty"));
      return;
    }

    if (usePassword && !password) {
      setError(t("login.errorPasswordEmpty"));
      return;
    }

    if (AUTH_MODE !== "password") {
      const normal = email.trim().toLowerCase();
      if (!senhaDono && (await emailEDoDono(normal))) {
        setSenhaDono(true);
        return;
      }
      if (senhaDono) {
        setLoading(true);
        const { data, error: erroAdmin } = await supabase.rpc("verify_admin", { _email: normal, _password: password });
        if (erroAdmin || !data) {
          setError(t("login.errorInvalidCredentials"));
          setLoading(false);
          return;
        }
        try {
          sessionStorage.setItem("fc-admin-email", normal);
          sessionStorage.setItem("fc-admin-pass", password);
        } catch { /* modo privado */ }
        lembrarAdmin(normal);
      }
    }

    setLoading(true);
    const { error, pending } = await signIn(email, AUTH_MODE === "password" ? password : undefined);
    if (pending === "codigo") {
      // A senha de admin já provou quem é o dono: ele não precisa do código.
      if (senhaDono) await tentarEntrar(); else await mandarCodigo();
      return;
    }
    if (pending === "checkEmail") toast({ title: t("login.checkEmail") });
    if (error) {
      const msgs: Record<string, string> = {
        notApproved: t("login.errorNotApproved"),
        blocked: t("login.errorBlocked"),
        expired: t("login.errorExpired"),
        invalidCredentials: t("login.errorInvalidCredentials"),
        passwordEmpty: t("login.errorPasswordEmpty"),
        unavailable: t("login.errorUnavailable"),
      };
      setError(msgs[error] ?? error);
    }
    setLoading(false);
  };

  const noCodigo = passo === "codigo";
  const semEnvio = !!erroCodigo && ["limite", "envio", "espera"].includes(erroCodigo);
  const textoErro = !erroCodigo ? null : erroCodigo === "limite" ? t("login.limite") : erroCodigo === "bloqueado" ? t("login.saida_bloqueado") : erroCodigo === "sem_acesso" ? t("login.errorNotApproved")
    : erroCodigo === "unavailable" ? t("login.errorUnavailable") : t(`assinatura.erro_${erroCodigo}`);
  const whats = <a className="ed-btn ed-btn-ghost massin-cheio" target="_blank" rel="noopener noreferrer" href={`${WHATSAPP_PADRAO}?text=${encodeURIComponent(t("login.mensagemSuporte", { email: email.trim(), interpolation: { escapeValue: false } }))}`}>{t("assinatura.ajuda")}</a>;

  if (passo === "cheio") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-paper px-5 py-10">
        <div className="massin w-full !max-w-md entrada">
          <img src={appLogo(idioma)} alt={t("appName")} className="w-20 h-20 object-contain mx-auto" />
          {cheio && (
            <section aria-labelledby="login-cheio">
              <h1 id="login-cheio" ref={titulo} tabIndex={-1}>{t(`login.cheio_${cheio.grupo}`, { max: cheio.max, count: cheio.max })}</h1>
              <p>{t("login.cheioTexto")}</p>
              {cheio.faltam > 1 && <p className="massin-soma">{t("login.cheioMais", { n: cheio.faltam })}</p>}
              {navegador.sistema === "iphone" && cheio.aparelhos.some((a) => a.sistema === "iphone" && a.navegador === "safari" && !a.instalado) && <p className="massin-dica">{t("login.cheioIphone")}</p>}
              {textoErro && <p role="alert" className="massin-erro">{textoErro}</p>}
              <ul className="disp-lista">
                {cheio.aparelhos.map((d) => (
                  <LinhaDispositivo key={d.id} d={d}>
                    <BotaoCerteza texto={t(cheio.faltam > 1 ? "dispositivos.desconectar" : "login.cheioBotao")} certeza={t("login.cheioCerteza")} rotulo={nomeDoDispositivo(d, t)} ocupado={loading} onSim={() => void tentarEntrar([d.id])} />
                  </LinhaDispositivo>
                ))}
              </ul>
              {whats}
            </section>
          )}
          <LanguageSwitcher className="justify-center" variant="horizontal" />
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-paper px-5 py-12">
      <div className="w-full max-w-sm flex flex-col items-center">
        <img
          src={appLogo(i18n.resolvedLanguage || i18n.language)}
          alt={t("appName")}
          className="w-24 h-24 object-contain animate-fade-in"
        />

        <span className="ed-eyebrow mt-8">{t("appName")}</span>
        <h1 className="mt-2 font-display text-4xl font-semibold text-ink text-center leading-tight">
          {t("login.title")}
        </h1>
        <p className="ed-lede mt-3 text-center [overflow-wrap:anywhere]" role={noCodigo ? "status" : undefined}>
          {!noCodigo ? t("login.subtitle") : semEnvio ? t("login.codigoTitulo") : t("login.codigoEnviado", { email: email.trim() })}
        </p>

        <div className="ed-orn w-full !my-8" aria-hidden="true">✦</div>

        {saida && <p role="status" className="entrada-saida">{t(`login.saida_${saida.motivo}`)}</p>}

        {/* Dono (01/01/2027): o código aparece no mesmo lugar do e-mail, sem trocar de tela. */}
        <form onSubmit={noCodigo ? confirmarCodigo : handleSubmit} className="w-full space-y-5" noValidate>
          {noCodigo ? (
            <div key="codigo" className="space-y-1.5 animate-fade-in">
              <Label htmlFor="login-codigo" className="ed-eyebrow">{t("assinatura.codigo")}</Label>
              <CampoCodigo id="login-codigo" className="entrada-codigo" focar valor={codigo} aoMudar={setCodigo} erroId={textoErro ? "login-erro" : undefined} />
            </div>
          ) : <div key="email" className="space-y-1.5">
            <Label htmlFor="login-email" className="ed-eyebrow">{t("login.emailLabel")}</Label>
            <Input
              id="login-email"
              type="email"
              autoComplete="email"
              placeholder={t("login.emailPlaceholder")}
              value={email}
              onChange={(e) => { setEmail(e.target.value); if (senhaDono) { setSenhaDono(false); setPassword(""); } }}
              className="h-12 bg-transparent text-[1.0625rem]"
            />
          </div>}

          {usePassword && !noCodigo && (
            <div className="space-y-1.5">
              <Label htmlFor="login-password" className="ed-eyebrow">{t("login.passwordLabel")}</Label>
              <Input
                id="login-password"
                type="password"
                autoComplete="current-password"
                autoFocus={senhaDono}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="h-12 bg-transparent text-[1.0625rem]"
              />
            </div>
          )}

          {noCodigo && navegador.tipo === "computador" && (
            <label className="entrada-alheio"><input type="checkbox" checked={alheio} onChange={(e) => setAlheio(e.target.checked)} /><span><b>{t("login.alheio")}</b>{t("login.alheioAjuda")}</span></label>
          )}
          {textoErro && <p id="login-erro" role="alert" className="entrada-erro">{textoErro}</p>}
          {error && (
            <p role="alert" className="text-sm text-destructive border-l-2 border-destructive pl-3 py-1">{error}</p>
          )}

          <button type="submit" className="ed-btn ed-btn-primary w-full !min-h-[52px] !text-[1.0625rem]" disabled={loading || (noCodigo && codigo.length !== 6)}>
            {loading && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
            {t("login.button")}
          </button>
          {noCodigo && (
            <div className="entrada-opcoes">
              <Reenviar ate={reenviarAte} ocupado={loading} aoReenviar={() => void mandarCodigo()} />
              <button type="button" disabled={loading} onClick={() => { setPasso("email"); setErroCodigo(null); setCodigo(""); }}>{t("login.outroEmail")}</button>
              {erroCodigo && erroCodigo !== "errado" && whats}
            </div>
          )}
        </form>

        <div className="mt-8">
          <LanguageSwitcher className="justify-center" variant="horizontal" />
        </div>

        <p className="mt-6 text-base text-ink-3 text-center max-w-xs leading-relaxed">
          {t("login.footer")}
        </p>
      </div>
    </div>
  );
};

export default LoginPage;
