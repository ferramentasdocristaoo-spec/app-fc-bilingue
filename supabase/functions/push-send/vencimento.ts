// Aviso de vencimento por notificação (01/01/2027, Jafé): planos de 3, 6 e 12 meses. Quem avisar, quando e com que texto é o banco
// que decide (migração 20270103010000); aqui só os textos e o envio. Sem Deno. Nasce desligado (vencimento_config.ligado).
import type { ResultadoFcm } from "./fcm.ts";

export type Tipo = "termina" | "renova" | "neutro";
export interface AvisoVencimento { tipo: Tipo; data: string; dias: number; etapa: number }
type Idioma = "pt-BR" | "pt-PT" | "en" | "es" | "fr" | "de" | "it";
/** {n} dias · {data} dia e mês. umDia: falta 1 dia. Quem renova sozinho nunca é chamado a pagar. */
const TEXTOS: Record<Idioma, { termina: [string, string]; umDia: string; renova: [string, string]; neutro: [string, string] }> = {
  "pt-BR": { termina: ["Seu plano termina em {n} dias", "Renove para continuar usando. Toque para ver."], umDia: "Seu plano termina amanhã", renova: ["Seu plano renova em {data}", "É automático. Você não precisa fazer nada."], neutro: ["Seu plano vence em {data}", "Confira no Meu perfil."] },
  "pt-PT": { termina: ["O seu plano termina em {n} dias", "Renove para continuar a usar. Toque para ver."], umDia: "O seu plano termina amanhã", renova: ["O seu plano renova a {data}", "É automático. Não precisa de fazer nada."], neutro: ["O seu plano vence a {data}", "Confirme no seu perfil."] },
  en: { termina: ["Your plan ends in {n} days", "Renew to keep using the app. Tap to see."], umDia: "Your plan ends tomorrow", renova: ["Your plan renews on {data}", "It's automatic. You don't need to do anything."], neutro: ["Your plan is valid until {data}", "Check it in My profile."] },
  es: { termina: ["Tu plan termina en {n} días", "Renueva para seguir usando la aplicación. Toca para ver."], umDia: "Tu plan termina mañana", renova: ["Tu plan se renueva el {data}", "Es automático. No tienes que hacer nada."], neutro: ["Tu plan vence el {data}", "Revísalo en Mi perfil."] },
  fr: { termina: ["Votre formule se termine dans {n} jours", "Renouvelez-la pour continuer. Touchez pour voir."], umDia: "Votre formule se termine demain", renova: ["Votre formule se renouvelle le {data}", "C'est automatique. Vous n'avez rien à faire."], neutro: ["Votre formule arrive à échéance le {data}", "Vérifiez dans Mon profil."] },
  de: { termina: ["Ihr Tarif endet in {n} Tagen", "Verlängern Sie ihn, um die App weiter zu nutzen. Zum Ansehen tippen."], umDia: "Ihr Tarif endet morgen", renova: ["Ihr Tarif verlängert sich am {data}", "Das geschieht automatisch. Sie müssen nichts tun."], neutro: ["Ihr Tarif läuft am {data} ab", "Sehen Sie in Ihrem Profil nach."] },
  it: { termina: ["Il tuo piano termina tra {n} giorni", "Rinnova per continuare a usare l'app. Tocca per vedere."], umDia: "Il tuo piano termina domani", renova: ["Il tuo piano si rinnova il {data}", "È automatico. Non devi fare nulla."], neutro: ["Il tuo piano scade il {data}", "Controlla nel tuo profilo."] },
};
export function textoDoVencimento(a: AvisoVencimento, lang: string | null): { titulo: string; texto: string } {
  const idioma = (lang && lang in TEXTOS ? lang : "en") as Idioma, t = TEXTOS[idioma];
  const data = new Intl.DateTimeFormat(idioma, { day: "numeric", month: "long", timeZone: "UTC" }).format(new Date(`${a.data}T12:00:00Z`));
  const [titulo, texto] = t[a.tipo];
  return { titulo: (a.tipo === "termina" && a.dias === 1 ? t.umDia : titulo).replace("{n}", String(a.dias)).replace("{data}", data), texto };
}

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Supa = any;
type Mandar = (token: string, c: { titulo: string; texto: string; link: string; envio: number; tag: string }) => Promise<ResultadoFcm>;
/** Uma rodada. Chamar fora de hora ou duas vezes não repete aviso: a reserva no banco só deixa passar uma vez. */
export async function mandarVencimentos(sb: Supa, mandar: Mandar): Promise<{ pessoas: number; entregues: number }> {
  const { data, error } = await sb.rpc("fc_vencimentos_agora", {});
  if (error) throw new Error(`vencimentos_${error.code ?? "erro"}`);
  let pessoas = 0, entregues = 0;
  for (const x of (data ?? []) as { conta: string; aviso: AvisoVencimento; aparelhos: { token: string; lang: string | null }[] }[]) {
    const { data: vale } = await sb.rpc("fc_vencimento_reservar", { _conta: x.conta, _aviso: x.aviso });
    if (vale !== true) continue;
    const r = await Promise.all(x.aparelhos.slice(0, 10).map((a) => mandar(a.token, { ...textoDoVencimento(x.aviso, a.lang), link: "/meu-perfil/planos", envio: 0, tag: "fc-vencimento" })));
    const ok = r.filter((y) => y.tipo === "ok").length, mortos = x.aparelhos.filter((_, i) => r[i]?.tipo === "invalido").map((a) => a.token);
    if (mortos.length) await sb.from("push_inscricoes").delete().in("token", mortos);
    await sb.rpc("fc_vencimento_feito", { _conta: x.conta, _aviso: x.aviso, _entregues: ok });
    pessoas++; entregues += ok;
  }
  return { pessoas, entregues };
}
