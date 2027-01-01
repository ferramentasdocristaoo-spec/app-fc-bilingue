// Regras do "Meu perfil" (01/01/2027, Jafé). Puro: usado pela função perfil (que decide) e pelo app (que avisa antes).

export const NOME_MIN = 2, NOME_MAX = 40;
/** A foto sai do aparelho com 512 px e até ~200 KB; o servidor aceita uma folga pequena. */
export const FOTO_LADO = 512, FOTO_MAX = 260_000;

const LINK = /:\/\/|\bwww\.|@|\b[\w-]+\.(com|net|org|br|pt|io|me|app|info|site|online|link|ly|gg|co|shop|xyz|store|tv|us|es|fr|de|it|uk)\b/iu;
/** Controle, invisíveis e marcas que invertem a escrita. */
const INVISIVEL = /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}]/gu;

/** Nome pronto para gravar, ou null se não serve: 2 a 40 caracteres, com pelo menos uma letra, sem link nem HTML. */
export function nomeValido(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 400) return null;
  const n = v.normalize("NFC").replace(/\s+/gu, " ").replace(INVISIVEL, "").trim();
  const t = [...n].length;
  if (t < NOME_MIN || t > NOME_MAX || !/\p{L}/u.test(n) || /[<>{}[\]\\/|`]/.test(n) || LINK.test(n)) return null;
  return n;
}

/** Nome da compra como sugestão: cortado em palavra inteira se passar de 40. */
export function sugestaoDeNome(v: unknown): string {
  let n = typeof v === "string" ? v.replace(/\s+/gu, " ").trim() : "";
  while ([...n].length > NOME_MAX && n.includes(" ")) n = n.slice(0, n.lastIndexOf(" "));
  // "MARIA DA SILVA" e "maria da silva" viram "Maria da Silva".
  if (n && (n === n.toUpperCase() || n === n.toLowerCase())) {
    n = n.toLowerCase().split(" ").map((p, i) => (i && /^(d[aeo]s?|e|y|von|van|di|del|la)$/.test(p) ? p : p.charAt(0).toUpperCase() + p.slice(1))).join(" ");
  }
  return nomeValido(n) ?? "";
}

/**
 * Confere que os bytes são mesmo um JPEG inteiro, de no máximo 1024 px, e devolve uma cópia SEM metadados: fora Exif (com a
 * localização), XMP, IPTC, comentários, miniaturas e qualquer coisa colada depois do fim. null = não serve (PNG, SVG, HTML...).
 */
export function limparJpeg(b: Uint8Array): Uint8Array | null {
  if (b.length < 100 || b.length > FOTO_MAX || b[0] !== 0xff || b[1] !== 0xd8) return null;
  const partes: Uint8Array[] = [b.subarray(0, 2)];
  let i = 2, tamanho = false, dados = false;
  while (i + 1 < b.length) {
    if (b[i] !== 0xff) return null;
    while (b[i + 1] === 0xff) i++;
    const m = b[i + 1];
    if (m === 0xd9) {
      if (!tamanho || !dados) return null;
      partes.push(new Uint8Array([0xff, 0xd9]));
      const fim = new Uint8Array(partes.reduce((s, p) => s + p.length, 0));
      let o = 0; for (const p of partes) { fim.set(p, o); o += p.length; }
      return fim;
    }
    if (i + 3 >= b.length) return null;
    const n = (b[i + 2] << 8) | b[i + 3];
    let ate = i + 2 + n;
    if (n < 2 || ate > b.length) return null;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      if (n < 8) return null;
      const alto = (b[i + 5] << 8) | b[i + 6], largo = (b[i + 7] << 8) | b[i + 8];
      if (!alto || !largo || alto > 1024 || largo > 1024) return null;
      tamanho = true;
    }
    if (m === 0xda) {
      dados = true;
      while (ate + 1 < b.length && !(b[ate] === 0xff && b[ate + 1] !== 0 && !(b[ate + 1] >= 0xd0 && b[ate + 1] <= 0xd7))) ate++;
    }
    // Só as peças da imagem passam: APP0 (JFIF) fica, APP1 a APP15 e comentário saem.
    if (!((m >= 0xe1 && m <= 0xef) || m === 0xfe)) partes.push(b.subarray(i, ate));
    i = ate;
  }
  return null;
}
