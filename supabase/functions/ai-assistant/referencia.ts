// Referência bíblica digitada → texto REAL do versículo nas Bíblias do idioma da pessoa. 28/12/2026.
// Antes, o Raio-X pedia sempre NVI, ACF, NVT e ARA (Bíblias em português), em qualquer idioma: cliente francês
// recebia o versículo em português. Módulo puro (sem Deno nem Supabase) para ser testado no vitest.

export const IDIOMAS = ["pt-BR", "pt-PT", "en", "es", "fr", "it", "de"] as const;
export type Idioma = (typeof IDIOMAS)[number];

/** "fr-FR" → fr, "pt_br" → pt-BR, "pt" → pt-PT. Idioma desconhecido → inglês (nunca português). */
export function normalizarIdioma(lang: unknown): Idioma {
  const l = String(lang ?? "").trim().toLowerCase().replace("_", "-");
  if (l === "" || l === "pt" || l.startsWith("pt-")) return l.startsWith("pt-br") ? "pt-BR" : "pt-PT";
  return IDIOMAS.find((i) => i === l.slice(0, 2)) ?? "en";
}

/** Nomes dos 66 livros, na ordem do bolls.life (1 a 66). Iguais aos do app: há teste comparando com as traduções. */
export const LIVROS: Record<Idioma, string[]> = {
  "pt-BR": ["Gênesis", "Êxodo", "Levítico", "Números", "Deuteronômio", "Josué", "Juízes", "Rute", "1 Samuel", "2 Samuel", "1 Reis", "2 Reis", "1 Crônicas", "2 Crônicas", "Esdras", "Neemias", "Ester", "Jó", "Salmos", "Provérbios", "Eclesiastes", "Cântico dos Cânticos", "Isaías", "Jeremias", "Lamentações", "Ezequiel", "Daniel", "Oseias", "Joel", "Amós", "Obadias", "Jonas", "Miqueias", "Naum", "Habacuque", "Sofonias", "Ageu", "Zacarias", "Malaquias", "Mateus", "Marcos", "Lucas", "João", "Atos", "Romanos", "1 Coríntios", "2 Coríntios", "Gálatas", "Efésios", "Filipenses", "Colossenses", "1 Tessalonicenses", "2 Tessalonicenses", "1 Timóteo", "2 Timóteo", "Tito", "Filemom", "Hebreus", "Tiago", "1 Pedro", "2 Pedro", "1 João", "2 João", "3 João", "Judas", "Apocalipse"],
  "pt-PT": ["Génesis", "Êxodo", "Levítico", "Números", "Deuteronómio", "Josué", "Juízes", "Rute", "1 Samuel", "2 Samuel", "1 Reis", "2 Reis", "1 Crónicas", "2 Crónicas", "Esdras", "Neemias", "Ester", "Job", "Salmos", "Provérbios", "Eclesiastes", "Cântico dos Cânticos", "Isaías", "Jeremias", "Lamentações", "Ezequiel", "Daniel", "Oséias", "Joel", "Amós", "Abdias", "Jonas", "Miqueias", "Naum", "Habacuque", "Sofonias", "Ageu", "Zacarias", "Malaquias", "Mateus", "Marcos", "Lucas", "João", "Atos", "Romanos", "1 Coríntios", "2 Coríntios", "Gálatas", "Efésios", "Filipenses", "Colossenses", "1 Tessalonicenses", "2 Tessalonicenses", "1 Timóteo", "2 Timóteo", "Tito", "Filemon", "Hebreus", "Tiago", "1 Pedro", "2 Pedro", "1 João", "2 João", "3 João", "Judas", "Apocalipse"],
  "en": ["Genesis", "Exodus", "Leviticus", "Numbers", "Deuteronomy", "Joshua", "Judges", "Ruth", "1 Samuel", "2 Samuel", "1 Kings", "2 Kings", "1 Chronicles", "2 Chronicles", "Ezra", "Nehemiah", "Esther", "Job", "Psalms", "Proverbs", "Ecclesiastes", "Song of Songs", "Isaiah", "Jeremiah", "Lamentations", "Ezekiel", "Daniel", "Hosea", "Joel", "Amos", "Obadiah", "Jonah", "Micah", "Nahum", "Habakkuk", "Zephaniah", "Haggai", "Zechariah", "Malachi", "Matthew", "Mark", "Luke", "John", "Acts", "Romans", "1 Corinthians", "2 Corinthians", "Galatians", "Ephesians", "Philippians", "Colossians", "1 Thessalonians", "2 Thessalonians", "1 Timothy", "2 Timothy", "Titus", "Philemon", "Hebrews", "James", "1 Peter", "2 Peter", "1 John", "2 John", "3 John", "Jude", "Revelation"],
  "es": ["Génesis", "Éxodo", "Levítico", "Números", "Deuteronomio", "Josué", "Jueces", "Rut", "1 Samuel", "2 Samuel", "1 Reyes", "2 Reyes", "1 Crónicas", "2 Crónicas", "Esdras", "Nehemías", "Ester", "Job", "Salmos", "Proverbios", "Eclesiastés", "Cantar de los Cantares", "Isaías", "Jeremías", "Lamentaciones", "Ezequiel", "Daniel", "Oseas", "Joel", "Amós", "Abdías", "Jonás", "Miqueas", "Nahúm", "Habacuc", "Sofonías", "Ageo", "Zacarías", "Malaquías", "Mateo", "Marcos", "Lucas", "Juan", "Hechos", "Romanos", "1 Corintios", "2 Corintios", "Gálatas", "Efesios", "Filipenses", "Colosenses", "1 Tesalonicenses", "2 Tesalonicenses", "1 Timoteo", "2 Timoteo", "Tito", "Filemón", "Hebreos", "Santiago", "1 Pedro", "2 Pedro", "1 Juan", "2 Juan", "3 Juan", "Judas", "Apocalipsis"],
  "fr": ["Genèse", "Exode", "Lévitique", "Nombres", "Deutéronome", "Josué", "Juges", "Ruth", "1 Samuel", "2 Samuel", "1 Rois", "2 Rois", "1 Chroniques", "2 Chroniques", "Esdras", "Néhémie", "Esther", "Job", "Psaumes", "Proverbes", "L'Ecclésiaste", "Le Cantique des Cantiques", "Ésaïe", "Jérémie", "Lamentations", "Ézéchiel", "Daniel", "Osée", "Joël", "Amos", "Abdias", "Jonas", "Michée", "Nahum", "Habacuc", "Sophonie", "Aggée", "Zacharie", "Malachie", "Matthieu", "Marc", "Luc", "Jean", "Actes", "Romains", "1 Corinthiens", "2 Corinthiens", "Galates", "Éphésiens", "Philippiens", "Colossiens", "1 Thessaloniciens", "2 Thessaloniciens", "1 Timothée", "2 Timothée", "Tite", "Philémon", "Hébreux", "Jacques", "1 Pierre", "2 Pierre", "1 Jean", "2 Jean", "3 Jean", "Jude", "Apocalypse"],
  "it": ["Genesi", "Esodo", "Levitico", "Numeri", "Deuteronomio", "Giosuè", "Giudici", "Rut", "1 Samuele", "2 Samuele", "1 Re", "2 Re", "1 Cronache", "2 Cronache", "Esdra", "Neemia", "Ester", "Giobbe", "Salmi", "Proverbi", "Ecclesiaste", "Cantico dei Cantici", "Isaia", "Geremia", "Lamentazioni", "Ezechiele", "Daniele", "Osea", "Gioele", "Amos", "Abdia", "Giona", "Michea", "Naum", "Abacuc", "Sofonia", "Aggeo", "Zaccaria", "Malachia", "Matteo", "Marco", "Luca", "Giovanni", "Atti", "Romani", "1 Corinzi", "2 Corinzi", "Galati", "Efesini", "Filippesi", "Colossesi", "1 Tessalonicesi", "2 Tessalonicesi", "1 Timoteo", "2 Timoteo", "Tito", "Filemone", "Ebrei", "Giacomo", "1 Pietro", "2 Pietro", "1 Giovanni", "2 Giovanni", "3 Giovanni", "Giuda", "Apocalisse"],
  "de": ["1. Mose", "2. Mose", "3. Mose", "4. Mose", "5. Mose", "Josua", "Richter", "Rut", "1. Samuel", "2. Samuel", "1. Könige", "2. Könige", "1. Chronik", "2. Chronik", "Esra", "Nehemia", "Ester", "Hiob", "Psalmen", "Sprüche", "Prediger", "Hoheslied", "Jesaja", "Jeremia", "Klagelieder", "Hesekiel", "Daniel", "Hosea", "Joel", "Amos", "Obadja", "Jona", "Micha", "Nahum", "Habakuk", "Zefanja", "Haggai", "Sacharja", "Maleachi", "Matthäus", "Markus", "Lukas", "Johannes", "Apostelgeschichte", "Römer", "1. Korinther", "2. Korinther", "Galater", "Epheser", "Philipper", "Kolosser", "1. Thessalonicher", "2. Thessalonicher", "1. Timotheus", "2. Timotheus", "Titus", "Philemon", "Hebräer", "Jakobus", "1. Petrus", "2. Petrus", "1. Johannes", "2. Johannes", "3. Johannes", "Judas", "Offenbarung"],
};

/**
 * Bíblias mostradas em cada idioma: [id no bolls.life, sigla na tela]. A primeira é a base dos esboços.
 * NVI/NIV não: a Biblica proibiu o bolls.life de usar, e ele devolve um AVISO no lugar do versículo.
 */
export const BIBLIAS: Record<Idioma, [string, string][]> = {
  "pt-BR": [["ACF11", "ACF"], ["NAA", "NAA"], ["NVT", "NVT"], ["ARA", "ARA"]],
  "pt-PT": [["ACF11", "ACF"], ["OL", "OL"], ["ARC09", "ARC"], ["NAA", "NAA"]],
  en: [["KJV", "KJV"], ["NKJV", "NKJV"], ["ESV", "ESV"], ["NLT", "NLT"]],
  es: [["RV1960", "RVR60"], ["NTV", "NTV"], ["LBLA", "LBLA"], ["PDT", "PDT"]],
  fr: [["FRLSG", "LSG"], ["NBS", "NBS"], ["BDS", "BDS"], ["FRDBY", "DBY"]],
  it: [["NR06", "NR06"]],
  de: [["LUT", "LUT"], ["S00", "SCH2000"], ["ELB", "ELB"], ["HFA", "HFA"]],
};

/** Outros jeitos comuns de escrever (já sem acento, ponto nem maiúscula) → número do livro. */
const APELIDOS: Record<string, number> = {
  salmo: 19, psalm: 19, psaume: 19, ps: 19, sl: 19, sal: 19, "song of solomon": 22, cantares: 22, "cantique des cantiques": 22, ecclesiaste: 21, qohelet: 21,
  genesis: 1, exodus: 2, levitikus: 3, numeri: 4, deuteronomium: 5, abdias: 31, obadias: 31, job: 18, jo: 43, jn: 43, gn: 1, mt: 40, mc: 41, mk: 41, lc: 42, lk: 42, rm: 45, ap: 66,
  revelations: 66, "actes des apotres": 44, "atos dos apostolos": 44, "hechos de los apostoles": 44, "acts of the apostles": 44, "atti degli apostoli": 44,
};

const limpo = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[.’']/g, " ").replace(/\s+/g, " ").trim()
  .replace(/^(iii|ii|i) (?=[a-z])/, (_, r: string) => `${r.length} `).replace(/^([123])(?=[a-z])/, "$1 ");

function acharLivro(nome: string, idioma: Idioma): number | null {
  const n = limpo(nome);
  if (!n) return null;
  const ordem = [idioma, ...IDIOMAS.filter((i) => i !== idioma)];
  for (const i of ordem) { const k = LIVROS[i].findIndex((l) => limpo(l) === n); if (k >= 0) return k + 1; }
  if (APELIDOS[n]) return APELIDOS[n];
  // Abreviação: só vale quando aponta para um livro só (primeiro no idioma da pessoa).
  if (n.replace(/^\d /, "").length < 3) return null;
  for (const i of ordem) {
    const k = LIVROS[i].map((l, x) => (limpo(l).startsWith(n) ? x + 1 : 0)).filter(Boolean);
    if (k.length === 1) return k[0];
  }
  return null;
}

export interface Referencia { livro: number; capitulo: number; de: number; ate: number }

/** "Psaumes 23:1", "1. Mose 1,1-3", "Jean 3.16" → livro, capítulo e versículos. Sem versículo ou sem livro → null. */
export function lerReferencia(texto: unknown, idioma: Idioma): Referencia | null {
  const m = /^\s*(.+?)\s*(\d{1,3})\s*[:.,]\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?\s*[a-c]?\s*$/i.exec(String(texto ?? ""));
  if (!m) return null;
  const livro = acharLivro(m[1], idioma);
  if (!livro) return null;
  const capitulo = Number(m[2]), de = Number(m[3]), ate = Number(m[4] ?? m[3]);
  if (!capitulo || !de || ate < de || ate - de > 11) return null;
  return { livro, capitulo, de, ate };
}

export const escreverReferencia = (r: Referencia, idioma: Idioma) =>
  `${LIVROS[idioma][r.livro - 1]} ${r.capitulo}${idioma === "de" ? "," : ":"}${r.de}${r.ate > r.de ? `-${r.ate}` : ""}`;

/** Tira as marcas do bolls.life (números de Strong, notas, quebras de linha). */
export const limparTexto = (t: string) => t.replace(/<S>.*?<\/S>/gi, "").replace(/<(sup|f|h\d)>.*?<\/\1>/gi, "").replace(/<p align='center'>.*?<\/p>/gi, " ").replace(/<[^>]+>/g, " ")
  .replace(/\[\d+\]/g, "").replace(/[[\]¶•]/g, " ").replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&amp;/g, "&").replace(/\s+([,.;:!?])/g, "$1").replace(/\s+/g, " ").trim().replace(/^'\s*/, "").replace(/\s*'$/, "");

/** Aviso do provedor no lugar do versículo (direitos autorais) nunca pode ir para a tela. */
const ehAviso = (t: string) => /biblica, inc|bolls\.life|copyright|https?:/i.test(t);

export interface VersaoReal { sigla: string; texto: string }

/** Texto real em cada Bíblia do idioma. Bíblia que falhar ou demorar fica de fora; se nenhuma responder → []. */
export async function buscarVersoes(r: Referencia, idioma: Idioma, opcoes: { buscar?: typeof fetch; ms?: number; quantas?: number } = {}): Promise<VersaoReal[]> {
  const { buscar = fetch, ms = 6000, quantas = 4 } = opcoes;
  const achadas = await Promise.all(BIBLIAS[idioma].slice(0, quantas).map(async ([id, sigla]): Promise<VersaoReal | null> => {
    const corte = new AbortController();
    const relogio = setTimeout(() => corte.abort(), ms);
    try {
      const url = `https://bolls.life/get-text/${id}/${r.livro}/${r.capitulo}/`;
      let res = await buscar(url, { signal: corte.signal });
      // O bolls.life responde 429 quando recebe vários de uma vez: espera um pouco e tenta de novo uma vez.
      if (!res.ok) { await new Promise((ok) => setTimeout(ok, 700)); res = await buscar(url, { signal: corte.signal }); }
      if (!res.ok) return null;
      const linhas = (await res.json()) as { verse: number; text: string }[];
      if (!Array.isArray(linhas)) return null;
      const texto = linhas.filter((l) => l.verse >= r.de && l.verse <= r.ate).map((l) => limparTexto(String(l.text ?? ""))).filter(Boolean).join(" ");
      return texto && !ehAviso(texto) ? { sigla, texto } : null;
    } catch { return null; } finally { clearTimeout(relogio); }
  }));
  return achadas.filter((v): v is VersaoReal => v !== null);
}

/**
 * Respostas guardadas antes de 28/12/2026 podem ter português dentro. Fora do pt-BR (que divide o cache com o FC
 * Brasil e sempre esteve certo), o Raio-X e o esboço com texto base usam chave nova e são gerados de novo.
 */
export function payloadDoCache(action: string, payload: Record<string, unknown>, idioma: Idioma): Record<string, unknown> {
  const muda = action === "raio-x" || (action === "gerar-esboco" && !!payload.textoBase);
  return muda && idioma !== "pt-BR" ? { ...payload, _v: 2 } : payload;
}

/** A resposta veio em português para quem usa outro idioma? Só palavras que não existem em en/es/fr/it/de. */
export function veioEmPortugues(resposta: unknown, idioma: Idioma): boolean {
  if (idioma === "pt-BR" || idioma === "pt-PT") return false;
  const textos: string[] = [];
  const juntar = (v: unknown): void => {
    if (typeof v === "string") textos.push(v);
    else if (v && typeof v === "object") Object.values(v).forEach(juntar);
  };
  juntar(resposta);
  const achados = textos.join("\n").match(/(?<![\p{L}])(?:não|você|vocês|são|também|uma|porém|então|coração|às|aos|pelo|pela)(?![\p{L}])|\p{L}(?:ção|ções)(?![\p{L}])/giu);
  return (achados?.length ?? 0) >= 3;
}

type Esquema = { type?: string; properties?: Record<string, Esquema>; items?: Esquema; required?: string[]; [k: string]: unknown };
type Obj = Record<string, unknown>;
const ehObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/** Distância de edição (nomes de campo são curtos). */
function distancia(a: string, b: string): number {
  let linha = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const nova = [i];
    for (let j = 1; j <= b.length; j++) nova[j] = Math.min(nova[j - 1] + 1, linha[j] + 1, linha[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    linha = nova;
  }
  return linha[b.length];
}

/**
 * Em italiano a IA às vezes traduz o NOME do campo ("contesto_storico" no lugar de "contexto_historico") e a parte
 * sumia da tela. Devolve o nome certo quando o parecido é claro e tira campo que não existe no esquema.
 */
export function acertarCampos(v: unknown, esquema: Esquema): unknown {
  if (esquema.items && Array.isArray(v)) return v.map((x) => acertarCampos(x, esquema.items!));
  if (!esquema.properties || !ehObj(v)) return v;
  const certo: Obj = {};
  const sobras = Object.keys(v).filter((k) => !(k in esquema.properties!));
  for (const [campo, sub] of Object.entries(esquema.properties)) {
    let de: string | undefined = campo in v ? campo : undefined;
    if (!de) {
      const perto = sobras.map((k) => ({ k, d: distancia(k.toLowerCase(), campo) })).sort((a, b) => a.d - b.d)[0];
      if (perto && perto.d <= Math.floor(campo.length * 0.34)) { de = perto.k; sobras.splice(sobras.indexOf(perto.k), 1); }
    }
    if (de !== undefined) certo[campo] = acertarCampos(v[de], sub);
  }
  return certo;
}

/** Campos obrigatórios que não vieram (ou vieram vazios), em qualquer nível. */
export function camposFaltando(v: unknown, esquema: Esquema, onde = ""): string[] {
  if (esquema.items) return Array.isArray(v) ? v.flatMap((x, i) => camposFaltando(x, esquema.items!, `${onde}[${i}]`)) : [onde || "(lista)"];
  if (!esquema.properties) return [];
  if (!ehObj(v)) return [onde || "(tudo)"];
  return Object.entries(esquema.properties).flatMap(([campo, sub]) => {
    const x = v[campo];
    // Só o obrigatório é cobrado: nome sem forma em grego vem nulo de propósito, e lista vazia é resposta válida.
    if (!esquema.required?.includes(campo)) return [];
    if (x === undefined || x === null || x === "") return [`${onde}.${campo}`];
    return camposFaltando(x, sub, `${onde}.${campo}`);
  });
}

/** Junta duas respostas incompletas (vale a mais nova) e põe vazio no obrigatório que não veio, para a tela não quebrar. */
export function juntarRespostas(nova: unknown, antiga: unknown, esquema: Esquema): unknown {
  if (!esquema.properties) return nova;
  const n = ehObj(nova) ? nova : {}, a = ehObj(antiga) ? antiga : {};
  const r: Obj = {};
  for (const [campo, sub] of Object.entries(esquema.properties)) {
    const cheio = [n[campo], a[campo]].find((x) => x !== undefined && x !== null && x !== "" && !(Array.isArray(x) && x.length === 0));
    if (cheio !== undefined) r[campo] = sub.properties ? juntarRespostas(cheio, a[campo], sub) : cheio;
    else if (esquema.required?.includes(campo)) r[campo] = sub.items ? [] : sub.properties ? juntarRespostas({}, {}, sub) : "";
  }
  return r;
}

/** Campos que cada tela precisa. Resposta guardada sem algum deles (ou em português) é ignorada e gerada de novo. */
const DA_TELA: Record<string, string[]> = {
  "raio-x": ["referencia", "versoes", "palavras_chave", "contexto_historico", "contexto_literario", "aplicacao"],
  "gerar-esboco": ["titulo", "texto_base", "introducao", "pontos", "aplicacao_pratica", "conclusao"],
  devocional: ["titulo", "leitura", "versiculo_chave", "meditacao", "oracao"],
  garimpo: ["tema", "resumo", "versiculos"],
  nomes: ["significado_geral", "etimologia", "historia", "variacoes"],
};
/** O pt-BR divide o cache com o FC Brasil e sempre esteve certo: não mexe. */
export const guardadaServe = (action: string, resposta: unknown, idioma: Idioma): boolean =>
  idioma === "pt-BR" || !DA_TELA[action] || (ehObj(resposta) && DA_TELA[action].every((c) => resposta[c] !== undefined && resposta[c] !== null && resposta[c] !== "" && !(Array.isArray(resposta[c]) && (resposta[c] as unknown[]).length === 0)) && !veioEmPortugues(resposta, idioma));
