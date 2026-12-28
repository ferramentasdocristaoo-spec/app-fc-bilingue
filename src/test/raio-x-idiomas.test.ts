import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { VERSIONS_BY_LANG } from "@/data/bible-versions";
import { BIBLIAS, IDIOMAS, acertarCampos, camposFaltando, guardadaServe, juntarRespostas, LIVROS, buscarVersoes, escreverReferencia, lerReferencia, limparTexto, normalizarIdioma, payloadDoCache, veioEmPortugues } from "../../supabase/functions/ai-assistant/referencia";

const livrosDoApp = (l: string) => JSON.parse(readFileSync(`src/i18n/locales/${l}/translation.json`, "utf8")).biblia.books;

describe("Raio-X no idioma da pessoa", () => {
  it("os livros da função são os mesmos do app, e cada Bíblia existe naquele idioma no app", () => {
    for (const l of IDIOMAS) {
      expect(LIVROS[l]).toEqual(livrosDoApp(l));
      const doApp = [...VERSIONS_BY_LANG[l], ...(l === "pt-PT" ? VERSIONS_BY_LANG["pt-BR"] : [])].map((v) => v.id);
      for (const [id] of BIBLIAS[l]) expect(doApp).toContain(id);
    }
  });
  it("lê qualquer um dos 66 livros em qualquer idioma, e os três exemplos da tela", () => {
    for (const l of IDIOMAS) LIVROS[l].forEach((nome, i) => expect(lerReferencia(`${nome} 3:2`, l), `${l} ${nome}`).toEqual({ livro: i + 1, capitulo: 3, de: 2, ate: 2 }));
    expect(lerReferencia("Psaumes 23:1", "fr")).toEqual({ livro: 19, capitulo: 23, de: 1, ate: 1 });
  });
  it("aceita jeitos comuns de escrever", () => {
    expect(lerReferencia("psaume 23.1", "fr")?.livro).toBe(19);
    expect(lerReferencia("1. Mose 1,1-3", "de")).toEqual({ livro: 1, capitulo: 1, de: 1, ate: 3 });
    expect(lerReferencia("II Corintios 5:17", "es")?.livro).toBe(47);
    expect(lerReferencia("1john 4:8", "en")?.livro).toBe(62);
    expect(lerReferencia("Rom 8:28", "en")?.livro).toBe(45);
    expect(lerReferencia("João 3:16", "fr")?.livro).toBe(43); // referência em português com o app em francês
  });
  it("não inventa: sem livro, sem versículo, ambíguo ou longo demais vira null", () => {
    for (const x of ["119.105", "Romanos 8", "amor", "", "J 3:16", "Salmos 119:1-60", "João 3:18-16"]) expect(lerReferencia(x, "pt-BR"), x).toBeNull();
  });
  it("idioma com região funciona, e desconhecido cai no inglês, nunca no português", () => {
    expect(["fr-FR", "FR", "es_419", "de-AT", "pt_br", "pt", "nl"].map(normalizarIdioma)).toEqual(["fr", "fr", "es", "de", "pt-BR", "pt-PT", "en"]);
  });
  it("busca nas Bíblias do idioma, limpa as marcas e deixa de fora a que falhar", async () => {
    const buscar = vi.fn(async (u: string | URL | Request) => String(u).includes("/NBS/") ? new Response("x", { status: 500 })
      : new Response(JSON.stringify([{ verse: 1, text: "Cantique <S>12</S>de David.<br/> L’Éternel est mon berger" }, { verse: 2, text: "outro" }])));
    const v = await buscarVersoes(lerReferencia("Psaumes 23:1", "fr")!, "fr", { buscar: buscar as unknown as typeof fetch });
    expect(v.map((x) => x.sigla)).toEqual(["LSG", "BDS", "DBY"]);
    expect(v[0].texto).toBe("Cantique de David. L’Éternel est mon berger");
    expect((buscar.mock.calls as unknown as [string][]).every(([u]) => !/ACF|NVIPT|NVT|ARA/.test(String(u)))).toBe(true);
  });
  it("respostas antigas com português não voltam do cache; o português do Brasil continua com a chave de sempre", () => {
    const p = { referencia: "Psaumes 23:1", lang: "fr" };
    expect(payloadDoCache("raio-x", p, "fr")).toEqual({ ...p, _v: 2 });
    expect(payloadDoCache("raio-x", { ...p, lang: "pt-BR" }, "pt-BR")).not.toHaveProperty("_v");
    expect(payloadDoCache("devocional", p, "fr")).toBe(p);
  });
  it("tira notas e títulos sem perder palavra, e nunca mostra o aviso de direitos autorais do provedor", async () => {
    expect(limparTexto("Denn so [sehr]<f> [27]</f> hat <i>Gott</i> die Welt geliebt")).toBe("Denn so sehr hat Gott die Welt geliebt");
    expect(limparTexto("'<p align='center'><b><i>El Señor es mi pastor</i></b></p> </p><p align='center'><i>Canción de David.</i></p> El SEÑOR es mi pastor.'")).toBe("El SEÑOR es mi pastor.");
    const aviso = async () => new Response(JSON.stringify([{ verse: 16, text: "A Biblica, Inc. me proibiu de usar a tradução NIV/NVI" }]));
    expect(await buscarVersoes(lerReferencia("João 3:16", "pt-BR")!, "pt-BR", { buscar: aviso as unknown as typeof fetch })).toEqual([]);
    for (const l of IDIOMAS) expect(BIBLIAS[l].map(([id]) => id).filter((id) => /^(NVI|NIV)/.test(id))).toEqual([]);
  });
  it("percebe resposta em português fora do português, sem confundir italiano e espanhol", () => {
    const pt = { contexto_historico: "A carta não foi escrita em Roma. São palavras de consolação para você e também para uma igreja." };
    for (const l of ["fr", "de", "it", "es", "en"] as const) expect(veioEmPortugues(pt, l)).toBe(true);
    expect(veioEmPortugues(pt, "pt-BR")).toBe(false);
    expect(veioEmPortugues({ a: "La sua fedeltà e la sua pace nascono dalla presenza di Dio, a sua volta" }, "it")).toBe(false);
    expect(veioEmPortugues({ a: "La paz de Dios guarda su corazón; no es una emoción, sino una persona. También para ti." }, "es")).toBe(false);
  });
  it("nome de campo traduzido pela IA volta ao certo, em qualquer nível; faltou de verdade, acusa", () => {
    const txt = { type: "string" };
    const esquema = { type: "object", properties: { contexto_historico: txt, contexto_literario: txt, aplicacao: txt, palavras_chave: { type: "array", items: { type: "object", properties: { palavra: txt, significado: txt }, required: ["palavra", "significado"] } } }, required: ["contexto_historico", "contexto_literario", "aplicacao", "palavras_chave"] };
    // Os dois casos reais do italiano em 28/12/2026.
    for (const h of ["contesto_historico", "contesto_storico"]) {
      const r = acertarCampos({ [h]: "H", contesto_letterario: "L", aplicacao: "A", palavras_chave: [{ parola: "Dio", significato: "S" }], palavre_chave_placeholder: "none" }, esquema);
      expect(r).toEqual({ contexto_historico: "H", contexto_literario: "L", aplicacao: "A", palavras_chave: [{ significado: "S" }] });
      expect(camposFaltando(r, esquema)).toEqual([".palavras_chave[0].palavra"]);
    }
    expect(camposFaltando({ contexto_historico: "" }, esquema)).toEqual([".contexto_historico", ".contexto_literario", ".aplicacao", ".palavras_chave"]);
  });
  it("campo opcional vazio (nome sem forma em grego) e lista vazia não são cobrados", () => {
    const e = { type: "object", properties: { grego: { type: "object", properties: { original: { type: "string" } }, required: ["original"] }, places: { type: "array", items: { type: "string" } } }, required: ["places"] };
    expect(camposFaltando({ grego: { original: null }, places: [] }, e)).toEqual([]);
  });
  it("duas respostas incompletas se completam, e o que faltar não quebra a tela", () => {
    const e = { type: "object", properties: { historia: { type: "string" }, variacoes: { type: "array", items: { type: "string" } }, grego: { type: "object", properties: { original: { type: "string" } }, required: ["original"] } }, required: ["historia", "variacoes"] };
    expect(juntarRespostas({ variacoes: ["Pierre"] }, { historia: "H" }, e)).toEqual({ historia: "H", variacoes: ["Pierre"] });
    expect(juntarRespostas({}, null, e)).toEqual({ historia: "", variacoes: [] });
    expect(guardadaServe("nomes", { significado_geral: "x", etimologia: "x", historia: "x", variacoes: [] }, "fr")).toBe(false);
  });
  it("resposta guardada incompleta ou em português é refeita; a completa e as do Brasil são aproveitadas", () => {
    const boa = { titulo: "La pace", leitura: "x", versiculo_chave: "x", meditacao: "x", oracao: "x" };
    expect(guardadaServe("devocional", boa, "it")).toBe(true);
    expect(guardadaServe("devocional", { ...boa, oracao: undefined, orazione: "x" }, "it")).toBe(false);
    expect(guardadaServe("devocional", { ...boa, meditacao: "Você não está só, também são muitos" }, "it")).toBe(false);
    expect(guardadaServe("devocional", {}, "pt-BR")).toBe(true);
  });
  it("limpa Strong e escreve a referência no idioma", () => {
    expect(limparTexto("For<S>1063</S> God<S>2316</S> so<S>3779</S>, loved")).toBe("For God so, loved");
    expect(escreverReferencia({ livro: 1, capitulo: 1, de: 1, ate: 3 }, "de")).toBe("1. Mose 1,1-3");
  });
});
