// Código por e-mail da tela "Minha assinatura" (30/12/2026, Jafé). Sem Deno: tudo chega por parâmetro (vitest).
// O login do app é só o e-mail digitado, então ele não prova quem é a pessoa. Aqui ela recebe um código no e-mail da compra e
// o troca por uma chave do aparelho (180 dias). O código e a chave nunca vão para o log nem para a fila de e-mails do Admin
// (a fila guarda o texto enviado): o envio é direto pelo Resend.
// 01/01/2027: o mesmo código entra no app ("entrar") quando login_config.exigir está ligado. A chave nasce no aparelho e vem no
// pedido: se a resposta se perder no caminho, repetir o mesmo pedido não gasta outro código nem ocupa outra vaga.
import { ehIdioma, montarEmail, type IdiomaEmail, type TextoModelo } from "../_shared/email/modelos.ts";
import type { ConfigEmail, Supa } from "../_shared/email/fila.ts";
import { enviarResend } from "../_shared/email/resend.ts";
import { emailDoAviso, nomeDoAparelho, TEXTO_PUSH, type Aparelho } from "./aviso.ts";

export const TEXTO_CODIGO: Record<IdiomaEmail, TextoModelo> = {
  "pt-BR": { assunto: "Seu código: {codigo}", titulo: "Seu código é {codigo}", texto: "Digite este código no app para confirmar que é você. Ele vale por 15 minutos.\n\nNão pediu este código? Pode ignorar esta mensagem. Não passe o código para ninguém.", botao: "" },
  "pt-PT": { assunto: "O seu código: {codigo}", titulo: "O seu código é {codigo}", texto: "Escreva este código na aplicação para confirmar que é você. É válido durante 15 minutos.\n\nNão pediu este código? Pode ignorar esta mensagem. Não dê o código a ninguém.", botao: "" },
  en: { assunto: "Your code: {codigo}", titulo: "Your code is {codigo}", texto: "Enter this code in the app to confirm it's you. It is valid for 15 minutes.\n\nDidn't ask for this code? You can ignore this message. Don't share the code with anyone.", botao: "" },
  es: { assunto: "Tu código: {codigo}", titulo: "Tu código es {codigo}", texto: "Escribe este código en la aplicación para confirmar que eres tú. Vale durante 15 minutos.\n\n¿No pediste este código? Puedes ignorar este mensaje. No compartas el código con nadie.", botao: "" },
  fr: { assunto: "Votre code : {codigo}", titulo: "Votre code est {codigo}", texto: "Saisissez ce code dans l'application pour confirmer que c'est bien vous. Il est valable 15 minutes.\n\nVous n'avez pas demandé ce code ? Ignorez ce message. Ne donnez ce code à personne.", botao: "" },
  de: { assunto: "Ihr Code: {codigo}", titulo: "Ihr Code lautet {codigo}", texto: "Geben Sie diesen Code in der App ein, um zu bestätigen, dass Sie es sind. Er ist 15 Minuten gültig.\n\nSie haben keinen Code angefordert? Dann ignorieren Sie diese Nachricht. Geben Sie den Code an niemanden weiter.", botao: "" },
  it: { assunto: "Il tuo codice: {codigo}", titulo: "Il tuo codice è {codigo}", texto: "Inserisci questo codice nell'app per confermare che sei tu. È valido per 15 minuti.\n\nNon hai chiesto questo codice? Ignora questo messaggio. Non dare il codice a nessuno.", botao: "" },
};

export function emailDoCodigo(codigo: string, idioma: IdiomaEmail, para: string, cfg: Pick<ConfigEmail, "appUrl" | "whatsapp" | "responderPara">) {
  const t = TEXTO_CODIGO[idioma];
  const por = (s: string) => s.replace("{codigo}", codigo);
  return montarEmail({ ...t, assunto: por(t.assunto), titulo: por(t.titulo) }, idioma, { nome: null, email: para, link: cfg.appUrl, whatsapp: cfg.whatsapp, suporteEmail: cfg.responderPara });
}

export async function sha256(texto: string): Promise<string> {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(texto));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
const hashDoCodigo = (email: string, codigo: string) => sha256(`${email}:${codigo}`);

/** 6 dígitos sem viés (descarta a sobra acima do maior múltiplo de 1.000.000). */
export function novoCodigo(): string {
  const n = new Uint32Array(1);
  do crypto.getRandomValues(n); while (n[0] >= 4_294_000_000);
  return String(n[0] % 1_000_000).padStart(6, "0");
}
const novaChave = () => [...crypto.getRandomValues(new Uint8Array(32))].map((x) => x.toString(16).padStart(2, "0")).join("");

/** Manda a notificação a estes tokens; devolve quantas o Firebase aceitou e quais tokens morreram. */
export type EnviarPush = (tokens: string[], c: { titulo: string; texto: string; link: string; tag: string }) => Promise<number>;
export interface Deps { sb: Supa; cfg: ConfigEmail; origem: string; f?: typeof fetch; push?: EnviarPush; depois?: (p: Promise<unknown>) => void }
export interface Resposta { status: number; corpo: { ok: boolean; erro?: string; chave?: string; detalhe?: string } & Record<string, unknown> }
const falha = (status: number, erro: string): Resposta => ({ status, corpo: { ok: false, erro } });

const CHAVE = /^[0-9a-f]{64}$/, UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
/** IPv6: conta a rede da casa (/64), não o aparelho, que troca de endereço sozinho. */
export function redeDe(ip: string): string {
  if (!ip.includes(":") || ip.includes(".")) return ip;
  const [a, b = ""] = ip.toLowerCase().split("::");
  const ini = a ? a.split(":") : [], fim = ip.includes("::") && b ? b.split(":") : [];
  const todos = [...ini, ...Array(Math.max(0, 8 - ini.length - fim.length)).fill("0"), ...fim];
  return todos.slice(0, 4).map((x) => x.replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

/** "Foi você?": notificação para os dispositivos confirmados; sem nenhuma entregue, um e-mail (se ainda couber no dia). */
async function avisar({ sb, cfg, f, push }: Pick<Deps, "sb" | "cfg" | "f" | "push">, email: string, idioma: IdiomaEmail, tokens: string[], aparelho: Aparelho, token: string) {
  const caminho = `/foi-voce#t=${token}`, nome = nomeDoAparelho(aparelho, idioma);
  if (push && tokens.length) {
    const t = TEXTO_PUSH[idioma];
    const entregues = await push(tokens, { titulo: t.titulo, texto: t.texto.replace("{aparelho}", nome), link: caminho, tag: "fc-foi-voce" }).catch(() => 0);
    if (entregues > 0) return;
  }
  if (!cfg.apiKey) return;
  const { data: cabe } = await sb.rpc("fc_aviso_email", {});
  if (cabe !== true) { console.warn("[minha-assinatura] aviso sem e-mail: teto do dia"); return; }
  const m = emailDoAviso(nome, idioma, email, `${cfg.appUrl}${caminho}`, cfg);
  const r = await enviarResend(cfg.apiKey, { de: cfg.de, para: email, responderPara: cfg.responderPara, assunto: m.assunto, html: m.html, texto: m.texto, tags: { tipo: "foi_voce" } }, f);
  if (r.ok === false) console.error(`[minha-assinatura] envio do aviso: ${r.erro} (HTTP ${r.status})`);
}

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function atender(body: any, { sb, cfg, origem: endereco, f, push, depois }: Deps): Promise<Resposta> {
  const origem = redeDe(endereco);
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) return falha(400, "email");

  if (body.acao === "pedir") {
    if (!cfg.apiKey) return falha(503, "envio");
    const codigo = novoCodigo();
    const { data, error } = await sb.rpc("fc_login_codigo_criar", { _email: email, _origem: origem, _hash: await hashDoCodigo(email, codigo) });
    if (error) { console.error("[minha-assinatura] criar código:", error.code ?? "erro"); return falha(503, "banco"); }
    // espera = esta pessoa já pediu vários; limite = acabou a cota do dia (o suporte libera pelo Admin). E-mail sem cadastro: não conta.
    if (!data?.enviar) return data?.motivo === "sem_cadastro" ? { status: 200, corpo: { ok: true } } : { status: 429, corpo: { ok: false, erro: "limite", detalhe: data?.motivo } };
    const idioma: IdiomaEmail = ehIdioma(body.idioma) ? body.idioma : "pt-BR";
    const m = emailDoCodigo(codigo, idioma, email, cfg);
    const r = await enviarResend(cfg.apiKey, { de: cfg.de, para: email, responderPara: cfg.responderPara, assunto: m.assunto, html: m.html, texto: m.texto, tags: { tipo: "codigo" } }, f);
    if (r.ok === false) { console.error(`[minha-assinatura] envio do código: ${r.erro} (HTTP ${r.status})`); return r.limite ? falha(429, "limite") : falha(503, "envio"); }
    return { status: 200, corpo: { ok: true } };
  }

  if (body.acao === "entrar") {
    const codigo = String(body.codigo ?? "").replace(/\D/g, ""), senha = typeof body.senha === "string" ? body.senha : "";
    if (!CHAVE.test(body.chave ?? "")) return falha(400, "acao");
    if (senha) {
      const { data: pode } = await sb.rpc("verify_admin", { _email: email, _password: senha });
      if (pode !== true) return falha(400, "errado");
    }
    const aviso = novaChave();
    const { data, error } = await sb.rpc("fc_login_entrar", {
      _email: email, _origem: origem, _hash: codigo.length === 6 ? await hashDoCodigo(email, codigo) : null, _admin: !!senha,
      _chave_hash: await sha256(body.chave), _anterior_hash: CHAVE.test(body.anterior ?? "") ? await sha256(body.anterior) : null,
      _ap: body.aparelho && typeof body.aparelho === "object" ? body.aparelho : {},
      _tirar: (Array.isArray(body.tirar) ? body.tirar : []).filter((x: unknown) => typeof x === "string" && UUID.test(x)).slice(0, 20), _aviso_hash: await sha256(aviso),
    });
    if (error || !data) { console.error("[minha-assinatura] entrar:", error?.code ?? "erro"); return falha(503, "banco"); }
    if (!data.ok) {
      if (data.motivo === "cheio") return { status: 200, corpo: { ok: false, erro: "cheio", grupo: data.grupo, max: data.max, faltam: data.faltam, aparelhos: data.aparelhos } };
      return falha(400, data.motivo);
    }
    if (data.aviso) {
      const idioma: IdiomaEmail = ehIdioma(data.idioma) ? data.idioma : ehIdioma(body.aparelho?.idioma) ? body.aparelho.idioma : "pt-BR";
      // Quem entrou não espera o aviso, e falha no aviso não desfaz a entrada.
      const tarefa = avisar({ sb, cfg, f, push }, email, idioma, data.tokens ?? [], data.aparelho, aviso).catch(() => console.error("[minha-assinatura] aviso: erro"));
      if (depois) depois(tarefa); else await tarefa;
    }
    return { status: 200, corpo: { ok: true } };
  }

  if (body.acao === "confirmar") {
    const codigo = String(body.codigo ?? "").replace(/\D/g, "");
    if (codigo.length !== 6) return falha(400, "errado");
    const chave = novaChave();
    const { data, error } = await sb.rpc("fc_codigo_confirmar", { _email: email, _hash: await hashDoCodigo(email, codigo), _chave_hash: await sha256(chave) });
    if (error) { console.error("[minha-assinatura] confirmar:", error.code ?? "erro"); return falha(503, "banco"); }
    if (data !== "ok") return falha(400, data === "errado" ? "errado" : "vencido");
    return { status: 200, corpo: { ok: true, chave } };
  }
  return falha(400, "acao");
}
