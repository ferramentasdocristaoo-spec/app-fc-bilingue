// Receita, etapa 2 (28/12/2026, Jafé): contas puras da ficha do cliente (consumo). Testes: src/test/receita-consumo.test.ts.
// O consumo NUNCA tem conteúdo (tema, anotação, pedido de oração): só o que foi feito, quantas vezes e quando.
import { costFor } from "../cost-map";
import { dataBr, diasDesde, dinheiro, ehBrasil, ehInadimplente, linkParaPagar, linkWhatsapp, quantoDeve, textoCobranca, type Assinante, type Cobranca } from "./receita-util";

export interface Consumo {
  email: string; hoje: string; contando_desde: string | null; via_aparelho?: number; aberturas_desde: string | null; primeiro_acesso: string | null;
  ferramentas: Record<"30" | "90" | "tudo", { ferramenta: string; usos: number }[]>;
  feitos: { acao: string; total: number; d30: number; ia_geradas: number; ia_geradas_30: number; primeira: string; ultima: string }[];
  ultimo_capitulo: { capitulo: string; em: string } | null;
  dias: { dia: string; n: number }[];
  dias_ativos: string[];
  horas: { h: number; n: number }[];
  sessoes: { d30: number; seg_30: number; total: number };
  aparelhos: { aparelho: string | null; sistema: string | null; instalado: boolean; sessoes: number; ultima: string }[];
}

// ---------- Rótulos ----------
export const ROTULO_ACAO: Record<string, { nome: string; dica?: string }> = {
  esboco_montado: { nome: "Esboços montados", dica: "na Oficina de Sermões" },
  esboco_salvo: { nome: "Esboços salvos", dica: "em Meus Esboços" },
  pdf_gerado: { nome: "PDFs gerados", dica: "esboço em PDF" },
  versiculo_analisado: { nome: "Versículos analisados", dica: "no Raio-X" },
  devocional_gerado: { nome: "Devocionais", dica: "no Devocional Diário" },
  promessa_garimpada: { nome: "Promessas garimpadas", dica: "no Garimpo" },
  nome_pesquisado: { nome: "Nomes pesquisados", dica: "em Significado de Nomes" },
  capitulo_concluido: { nome: "Capítulos da Jornada concluídos" },
  anotacao_salva: { nome: "Anotações na Jornada", dica: "só a quantidade; o texto fica no aparelho" },
  mural_pedido: { nome: "Pedidos no Mural de Oração" },
  mural_orou: { nome: "Orou por alguém", dica: "no Mural de Oração" },
};
/** Ordem fixa na tela (o que mais importa para quem prega primeiro). */
export const ORDEM_ACOES = ["esboco_montado", "esboco_salvo", "pdf_gerado", "versiculo_analisado", "devocional_gerado", "capitulo_concluido",
  "anotacao_salva", "promessa_garimpada", "nome_pesquisado", "mural_pedido", "mural_orou"];

/** Ação do registro → ação da função de IA (para o custo do cost-map). */
export const IA_DA_ACAO: Record<string, string> = {
  esboco_montado: "gerar-esboco", versiculo_analisado: "raio-x", devocional_gerado: "devocional", promessa_garimpada: "garimpo", nome_pesquisado: "nomes",
};

const LIVRO: Record<string, string> = {
  genesis: "Gênesis", exodus: "Êxodo", leviticus: "Levítico", numbers: "Números", deuteronomy: "Deuteronômio", joshua: "Josué", judges: "Juízes",
  ruth: "Rute", "1-samuel": "1 Samuel", "2-samuel": "2 Samuel", "1-kings": "1 Reis", "2-kings": "2 Reis", "1-chronicles": "1 Crônicas",
  "2-chronicles": "2 Crônicas", ezra: "Esdras", nehemiah: "Neemias", esther: "Ester", job: "Jó", psalms: "Salmos", proverbs: "Provérbios",
  ecclesiastes: "Eclesiastes", "song-of-songs": "Cântico dos Cânticos", isaiah: "Isaías", jeremiah: "Jeremias", lamentations: "Lamentações",
  ezekiel: "Ezequiel", daniel: "Daniel", hosea: "Oseias", joel: "Joel", amos: "Amós", obadiah: "Obadias", jonah: "Jonas", micah: "Miqueias",
  nahum: "Naum", habakkuk: "Habacuque", zephaniah: "Sofonias", haggai: "Ageu", zechariah: "Zacarias", malachi: "Malaquias", matthew: "Mateus",
  mark: "Marcos", luke: "Lucas", john: "João", acts: "Atos", romans: "Romanos", "1-corinthians": "1 Coríntios", "2-corinthians": "2 Coríntios",
  galatians: "Gálatas", ephesians: "Efésios", philippians: "Filipenses", colossians: "Colossenses", "1-thessalonians": "1 Tessalonicenses",
  "2-thessalonians": "2 Tessalonicenses", "1-timothy": "1 Timóteo", "2-timothy": "2 Timóteo", titus: "Tito", philemon: "Filemom", hebrews: "Hebreus",
  james: "Tiago", "1-peter": "1 Pedro", "2-peter": "2 Pedro", "1-john": "1 João", "2-john": "2 João", "3-john": "3 João", jude: "Judas", revelation: "Apocalipse",
};

/** "genesis:5" → "Gênesis 5". */
export function nomeCapitulo(c: string | null | undefined): string {
  const m = String(c ?? "").match(/^([a-z0-9-]+):(\d+)$/);
  if (!m) return "—";
  const livro = LIVRO[m[1]] ?? m[1].replace(/-/g, " ").replace(/^./, (x) => x.toUpperCase());
  return `${livro} ${Number(m[2])}`;
}

// ---------- Tempo ----------
/** 7800 → "2h10"; 720 → "12 min"; 20 → "menos de 1 min". */
export function duracao(seg: number | null | undefined): string {
  const s = Math.max(0, Math.round(Number(seg) || 0));
  if (s < 60) return s === 0 ? "0 min" : "menos de 1 min";
  const min = Math.round(s / 60);
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60), r = min % 60;
  return r ? `${h}h${String(r).padStart(2, "0")}` : `${h}h`;
}

const somaDia = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

/** Dias seguidos: o trecho que termina hoje ou ontem (atual) e o maior da lista (melhor). */
export function diasSeguidos(dias: string[], hoje: string): { atual: number; melhor: number } {
  const set = new Set(dias);
  const ordenados = [...set].sort();
  let melhor = 0, corrida = 0, anterior: string | null = null;
  for (const d of ordenados) {
    corrida = anterior && somaDia(anterior, 1) === d ? corrida + 1 : 1;
    melhor = Math.max(melhor, corrida);
    anterior = d;
  }
  let atual = 0;
  let cursor = set.has(hoje) ? hoje : somaDia(hoje, -1);
  while (set.has(cursor)) { atual += 1; cursor = somaDia(cursor, -1); }
  return { atual, melhor };
}

/** Horário preferido: faixa do dia com mais uso e a hora de pico ("Noite, perto das 21h"). Pouco dado = null. */
export function horarioPreferido(horas: { h: number; n: number }[]): string | null {
  const total = horas.reduce((a, x) => a + x.n, 0);
  if (total < 3) return null;
  const faixa = (h: number) => (h >= 5 && h < 12 ? "Manhã" : h >= 12 && h < 18 ? "Tarde" : h >= 18 && h < 24 ? "Noite" : "Madrugada");
  const porFaixa = new Map<string, number>();
  for (const x of horas) porFaixa.set(faixa(x.h), (porFaixa.get(faixa(x.h)) ?? 0) + x.n);
  const melhor = [...porFaixa.entries()].sort((a, b) => b[1] - a[1])[0][0];
  const pico = horas.filter((x) => faixa(x.h) === melhor).sort((a, b) => b.n - a.n || a.h - b.h)[0];
  return `${melhor}, perto das ${pico.h}h`;
}

/** Intensidade do quadradinho do calendário: 0 nada, 1 pouco, 2 médio, 3 muito (relativo ao melhor dia da pessoa). */
export function intensidade(n: number, max: number): 0 | 1 | 2 | 3 {
  if (n <= 0) return 0;
  if (max <= 2) return n >= 2 ? 2 : 1;
  const r = n / max;
  return r > 0.66 ? 3 : r > 0.33 ? 2 : 1;
}

// ---------- Custo de IA (estimativa) ----------
/** Soma das gerações de IA (não as que vieram do cache) × custo médio do cost-map, em dólar. */
export function custoIa(feitos: Consumo["feitos"], periodo: "30" | "tudo"): { usd: number; geracoes: number } {
  let usd = 0, geracoes = 0;
  for (const f of feitos) {
    const ia = IA_DA_ACAO[f.acao];
    if (!ia) continue;
    const n = periodo === "30" ? f.ia_geradas_30 : f.ia_geradas;
    geracoes += n;
    usd += n * costFor(ia);
  }
  return { usd, geracoes };
}

// ---------- Aparelho ----------
const SISTEMA: Record<string, string> = { iphone: "iPhone/iPad", android: "Android", windows: "Windows", mac: "Mac", linux: "Linux", outro: "outro sistema" };
export function nomeAparelho(a: { aparelho: string | null; sistema: string | null; instalado: boolean } | undefined): string {
  if (!a) return "—";
  const tipo = a.aparelho === "celular" ? "Celular" : a.aparelho === "tablet" ? "Tablet" : a.aparelho === "computador" ? "Computador" : "Aparelho";
  return `${tipo}${a.sistema ? ` · ${SISTEMA[a.sistema] ?? a.sistema}` : ""}${a.instalado ? " · app instalado" : " · pelo navegador"}`;
}

// ---------- A frase da saúde ----------
export type Saude = "usando" | "parou" | "nunca_entrou" | "atrasado" | "nao_pagou" | "cancelado" | "teste" | "sem_assinatura";
export function saudeDoCliente(a: Assinante | null, cobrancas: Cobranca[], agora: Date = new Date()): { tipo: Saude; tom: "ok" | "warn" | "bad" | ""; titulo: string; texto: string } {
  if (!a) {
    const tentou = cobrancas.find((c) => ["recusada", "expirada", "em_aberto", "vencida"].includes(c.status));
    if (tentou) {
      const como = tentou.status === "recusada" ? "o cartão foi recusado" : tentou.status === "em_aberto" ? "o pagamento ainda está em aberto" : "o pagamento venceu sem ser pago";
      return { tipo: "nao_pagou", tom: "bad", titulo: "Tentou comprar e não concluiu.", texto: `Em ${dataBr(tentou.criada_em)} ${como}. Vale chamar e oferecer outra forma de pagar.` };
    }
    return { tipo: "sem_assinatura", tom: "", titulo: "Sem assinatura.", texto: "Esse e-mail não tem acesso liberado agora." };
  }
  if (a.situacao === "teste") return { tipo: "teste", tom: "", titulo: "Conta de teste.", texto: "Não entra nas contas da receita." };
  if (a.situacao === "cancelado") return { tipo: "cancelado", tom: "", titulo: "Cancelou a assinatura.", texto: a.expires_at ? `Acesso até ${dataBr(a.expires_at)}.` : "Sem acesso." };
  if (ehInadimplente(a)) {
    const deve = quantoDeve(a);
    const dias = a.dias_atraso ? ` há ${a.dias_atraso} ${a.dias_atraso === 1 ? "dia" : "dias"}` : "";
    return { tipo: "atrasado", tom: "bad", titulo: `Atrasado${dias}.`, texto: `Falta pagar ${dinheiro(deve.valor, deve.moeda)}${deve.estimado ? " (valor do último pagamento)" : ""}${a.situacao === "suspenso" ? " e o acesso está pausado" : ""}. Vale mandar o link de pagamento.` };
  }
  if (!a.ultimo_uso || !a.usou_depois_da_compra) {
    return { tipo: "nunca_entrou", tom: "bad", titulo: "Pagou e nunca entrou.", texto: "Pode estar com dificuldade para entrar. Vale mandar o acesso de novo e um passo a passo antes que peça reembolso." };
  }
  const d = diasDesde(a.ultimo_uso, agora) ?? 0;
  if (d >= 7) {
    return { tipo: "parou", tom: "warn", titulo: `Em dia, mas parou de usar há ${d} dias.`, texto: a.expires_at ? `Vale uma mensagem antes da próxima cobrança (${dataBr(a.expires_at)}).` : "Vale uma mensagem para lembrar do app." };
  }
  return { tipo: "usando", tom: "ok", titulo: "Em dia e usando.", texto: `${a.dias_ativos_30d} ${a.dias_ativos_30d === 1 ? "dia" : "dias"} de uso nos últimos 30. Cliente saudável.` };
}

/** Mensagem pronta para o WhatsApp conforme a saúde (abre a conversa; nada é enviado sozinho). */
export function mensagemPronta(a: Assinante | null, saude: Saude, nome: string | null, telefone: string | null, cobrancas: Pick<Cobranca, "moeda">[] = []): { texto: string; link: string | null } {
  const primeiro = (nome ?? "").trim().split(/\s+/)[0];
  const ola = primeiro ? `Olá, ${primeiro}!` : "Olá!";
  let texto: string;
  if (a && saude === "atrasado") texto = textoCobranca(a, "whatsapp");
  else if (saude === "nunca_entrou") texto = `${ola} Aqui é da equipe do Ferramentas do Cristão. Vi que sua assinatura está ativa, mas você ainda não entrou no app. Posso te ajudar a entrar? É só abrir o link do e-mail de acesso, ou me responder aqui que eu te mando de novo. Deus abençoe!`;
  else if (saude === "parou") texto = `${ola} Aqui é da equipe do Ferramentas do Cristão. Sentimos sua falta no app! Lembrando que a Oficina de Sermões, o Raio-X e a Jornada pela Bíblia estão à sua espera. Se tiver qualquer dificuldade, é só responder aqui. Deus abençoe!`;
  else if (saude === "nao_pagou") texto = `${ola} Aqui é da equipe do Ferramentas do Cristão. Vi que sua compra não foi concluída. Posso te ajudar a finalizar, com outro cartão ou no Pix? Deus abençoe!`;
  else texto = `${ola} Aqui é da equipe do Ferramentas do Cristão. Passando para agradecer por estar com a gente e saber se está tudo certo com o app. Qualquer dúvida, é só responder aqui. Deus abençoe!`;
  // Sem assinatura: só põe o 55 se a compra foi em real; sem moeda, não monta o link (fica o "copiar").
  const moeda = cobrancas.find((c) => c.moeda)?.moeda ?? null;
  if (!a && !moeda) return { texto, link: null };
  const brasil = a ? ehBrasil(a) : moeda === "BRL";
  return { texto, link: linkWhatsapp(telefone, texto, brasil) };
}

/** Link de pagamento para copiar: só quando há fatura aberta ou atraso (nunca para quem está em dia). */
export function linkDePagamento(a: Assinante | null): string | null {
  if (!a) return null;
  if (a.pend_link) return a.pend_link;
  if (ehInadimplente(a)) return linkParaPagar(a).url;
  return null;
}

// ---------- Idioma / bandeira ----------
const IDIOMA_SKU: Record<string, [string, string]> = {
  KS10834: ["🇺🇸", "Inglês"], KS10835: ["🇬🇧", "Inglês"], KS10837: ["🇪🇸", "Espanhol"], KS10838: ["🇪🇸", "Espanhol"],
  KS10839: ["🇵🇹", "Português de Portugal"], KS10840: ["🇩🇪", "Alemão"], KS10841: ["🇫🇷", "Francês"], KS10842: ["🇮🇹", "Italiano"],
};
/** Bandeira e idioma do plano: Brasil pelo br_/real; internacional pelo SKU do produto. */
export function idiomaDoCliente(a: Pick<Assinante, "plano" | "sku" | "ultima_moeda"> | null, cobrancas: Pick<Cobranca, "produto_sku" | "moeda" | "plano">[] = []): { bandeira: string; nome: string } {
  const sku = a?.sku ?? cobrancas.find((c) => c.produto_sku && IDIOMA_SKU[c.produto_sku])?.produto_sku ?? null;
  if (sku && IDIOMA_SKU[sku]) return { bandeira: IDIOMA_SKU[sku][0], nome: IDIOMA_SKU[sku][1] };
  const plano = a?.plano ?? cobrancas.find((c) => c.plano)?.plano ?? "";
  if (plano.startsWith("br_") || (a?.ultima_moeda ?? cobrancas[0]?.moeda) === "BRL") return { bandeira: "🇧🇷", nome: "Português (Brasil)" };
  if (plano.startsWith("intl_")) return { bandeira: "🌐", nome: "Internacional" };
  return { bandeira: "🌐", nome: "Idioma não informado" };
}

// ---------- Linha do tempo ----------
export interface ItemTempo { quando: string | null; titulo: string; texto?: string; tom?: "ok" | "warn" | "bad"; futuro?: boolean; soDia?: boolean }

interface FichaTempo {
  assinante: Assinante | null; cobrancas: Cobranca[];
  emails: { criado_em: string; tipo: string; status: string }[];
}
const EMAIL_TIPO: Record<string, string> = {
  boas_vindas: "E-mail de acesso", renovacao: "E-mail de renovação", cancelamento: "E-mail de cancelamento", suspensa: "E-mail de acesso pausado",
  reativada: "E-mail de reativação", atrasada: "E-mail de pagamento atrasado", livre: "Mensagem do painel", aviso_15: "Aviso: vence em 15 dias",
  aviso_7: "Aviso: vence em 7 dias", aviso_1: "Aviso: vence amanhã",
};
const EMAIL_STATUS: Record<string, string> = {
  entregue: "entregue", aberto: "entregue e aberto", clicado: "aberto e clicado", enviado: "enviado", na_fila: "na fila", falhou: "não foi entregue",
  devolvido: "voltou (endereço com problema)", spam: "marcado como spam", cancelado: "cancelado",
};
const MARCO: Record<string, string> = {
  esboco_montado: "Montou o primeiro esboço", esboco_salvo: "Salvou o primeiro esboço", pdf_gerado: "Gerou o primeiro PDF",
  versiculo_analisado: "Primeiro Raio-X de versículo", devocional_gerado: "Primeiro devocional", capitulo_concluido: "Concluiu o primeiro capítulo da Jornada",
  mural_pedido: "Primeiro pedido no Mural", mural_orou: "Orou por alguém no Mural pela primeira vez", anotacao_salva: "Primeira anotação na Jornada",
  promessa_garimpada: "Primeiro Garimpo de Promessas", nome_pesquisado: "Primeira pesquisa de nome",
};

/** Compra, e-mails, primeiro acesso, primeiras vezes de cada ação, cobranças e a próxima cobrança. Mais recente primeiro. */
export function linhaDoTempo(f: FichaTempo, c: Consumo | null, agora: Date = new Date()): ItemTempo[] {
  const itens: ItemTempo[] = [];
  for (const x of f.cobrancas) {
    const valor = dinheiro(x.valor, x.moeda);
    if (x.status === "paga" || x.status === "regularizada" || x.status === "reembolsada" || x.status === "contestada") {
      itens.push({ quando: x.paga_em ?? x.criada_em, titulo: x.tipo === "primeira" ? "Comprou o plano" : x.tipo === "renovacao" ? "Renovou" : x.tipo === "pendencia" ? "Pagou a mensalidade atrasada" : "Comprou um extra",
        texto: `${nomePlanoCurto(x)} · ${valor}`, tom: "ok" });
    }
    if (x.status === "reembolsada" || x.status === "contestada") itens.push({ quando: x.devolvida_em ?? x.criada_em, titulo: x.status === "reembolsada" ? "Pediu reembolso" : "Contestou a compra (chargeback)", texto: valor, tom: "bad" });
    if (x.status === "recusada") itens.push({ quando: x.criada_em, titulo: "Cartão recusado", texto: valor, tom: "bad" });
    if (x.status === "em_aberto") itens.push({ quando: x.criada_em, titulo: "Pagamento em aberto", texto: valor, tom: "warn" });
    if (x.status === "vencida" || x.status === "expirada") itens.push({ quando: x.criada_em, titulo: x.tipo === "pendencia" ? "Mensalidade atrasada" : "Pagamento não concluído", texto: valor, tom: "warn" });
  }
  for (const e of f.emails) itens.push({ quando: e.criado_em, titulo: EMAIL_TIPO[e.tipo] ?? "E-mail", texto: EMAIL_STATUS[e.status] ?? e.status, tom: ["falhou", "devolvido", "spam"].includes(e.status) ? "bad" : undefined });
  if (c?.primeiro_acesso) itens.push({ quando: c.primeiro_acesso, titulo: "Entrou no app pela primeira vez", tom: "ok" });
  for (const x of c?.feitos ?? []) if (MARCO[x.acao]) itens.push({ quando: x.primeira, titulo: MARCO[x.acao] });
  if (c?.ultimo_capitulo) itens.push({ quando: c.ultimo_capitulo.em, titulo: `Concluiu ${nomeCapitulo(c.ultimo_capitulo.capitulo)}`, texto: "último capítulo da Jornada" });
  const ordenados = itens.filter((i) => i.quando).sort((a, b) => Date.parse(b.quando!) - Date.parse(a.quando!));
  const a = f.assinante;
  if (a?.expires_at && ["em_dia", "vence_logo"].includes(a.situacao) && Date.parse(a.expires_at) > agora.getTime()) {
    ordenados.unshift({ quando: a.expires_at, titulo: "Próxima cobrança", texto: a.ultimo_valor != null ? dinheiro(a.ultimo_valor, a.ultima_moeda) : undefined, futuro: true, soDia: true });
  }
  return ordenados;
}
const nomePlanoCurto = (x: Cobranca) => {
  const p = x.plano ?? "";
  const m = p.match(/^(br|intl)_(mensal|(\d+)m)$/);
  if (m) return m[2] === "mensal" ? "mensal" : `${m[3]} meses`;
  return x.produto_nome ?? (p || "plano");
};
