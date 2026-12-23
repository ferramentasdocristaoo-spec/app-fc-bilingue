import { describe, expect, it, vi } from "vitest";
import {
  IDIOMAS_EMAIL, MODELOS, montarEmail, padrao, validarModelo, conteudoLivre, AVISO_ATENDIMENTO,
} from "../../supabase/functions/_shared/email/modelos";
import { idiomaDaVenda, normalizarIdioma } from "../../supabase/functions/_shared/email/idioma";
import { assinarSvix, avancar, emailValido, mascararEmail, nivelCota, statusDoEvento, verificarSvix, esperaTentativa } from "../../supabase/functions/_shared/email/status";
import { classificarErro, enviarResend, tagSegura } from "../../supabase/functions/_shared/email/resend";
import { enfileirar, processarFila, situacaoDoEndereco, type ConfigEmail } from "../../supabase/functions/_shared/email/fila";
import { aplicarEventoResend, detalheDoEvento } from "../../supabase/functions/_shared/email/eventos";
import { motivoManual } from "../../supabase/functions/_shared/email/motivos";
import { chaveDoEmail, modeloDaVenda, motivoDaVenda } from "../../supabase/functions/purchase-webhook/email-venda";
import { tiqueDoStatus } from "../components/admin/email-status";

// ---------- Banco falso (só o que a fila e o webhook usam) ----------
type Linha = Record<string, unknown>;
function bancoFalso() {
  const tabelas: Record<string, Linha[]> = { email_envios: [], email_eventos: [], email_modelos: [], email_automaticos: [] };
  let seq = 1;
  const unicos: Record<string, string[]> = { email_envios: ["chave", "resend_id"], email_eventos: ["aviso_id"] };

  function consulta(tabela: string) {
    const filtros: ((l: Linha) => boolean)[] = [];
    let op: "select" | "insert" | "update" = "select";
    let valores: Linha | null = null;
    let contar = false;
    let limite = Infinity;
    const q = {
      select(_c?: string, o?: { count?: string; head?: boolean }) { if (op === "select") contar = !!o?.count; return q; },
      insert(v: Linha) { op = "insert"; valores = v; return q; },
      update(v: Linha) { op = "update"; valores = v; return q; },
      eq(k: string, v: unknown) { filtros.push((l) => l[k] === v); return q; },
      neq(k: string, v: unknown) { filtros.push((l) => l[k] !== v); return q; },
      in(k: string, vs: unknown[]) { filtros.push((l) => vs.includes(l[k])); return q; },
      gte(k: string, v: string) { filtros.push((l) => typeof l[k] === "string" && (l[k] as string) >= v); return q; },
      order() { return q; },
      limit(n: number) { limite = n; return q; },
      async maybeSingle() { const r = await q.exec(); return { data: (r.data as Linha[] | null)?.[0] ?? null, error: r.error }; },
      async single() { const r = await q.exec(); return { data: (r.data as Linha[] | null)?.[0] ?? null, error: r.error }; },
      then(res: (v: unknown) => void, rej: (e: unknown) => void) { return q.exec().then(res, rej); },
      async exec(): Promise<{ data: unknown; error: { code: string } | null; count?: number }> {
        const t = tabelas[tabela];
        if (op === "insert") {
          for (const u of unicos[tabela] ?? []) {
            if (valores![u] != null && t.some((l) => l[u] === valores![u])) return { data: null, error: { code: "23505" } };
          }
          const nova = { id: seq++, tentativas: 0, criado_em: new Date().toISOString(), ...valores };
          t.push(nova);
          return { data: [nova], error: null };
        }
        const achadas = t.filter((l) => filtros.every((f) => f(l)));
        if (op === "update") { achadas.forEach((l) => Object.assign(l, valores)); return { data: achadas, error: null }; }
        return { data: achadas.slice(0, limite), error: null, count: contar ? achadas.length : undefined };
      },
    };
    return q;
  }
  return {
    tabelas,
    from: (t: string) => consulta(t),
    async rpc(nome: string, args: { _ids: number[] | null; _limite: number }) {
      if (nome !== "email_pegar_fila") return { data: null, error: { code: "x" } };
      const prontas = tabelas.email_envios.filter((l) => l.status === "na_fila" && (!args._ids || args._ids.includes(l.id as number))).slice(0, args._limite);
      prontas.forEach((l) => { l.status = "enviando"; l.tentativas = (l.tentativas as number) + 1; });
      return { data: prontas.map((l) => ({ ...l })), error: null };
    },
  };
}

const cfg: ConfigEmail = {
  apiKey: "re_teste", de: "Ferramentas do Cristão <noreply@ferramentadocristao.com>", responderPara: "ferramentasdocristaoo@gmail.com",
  appUrl: "https://app.ferramentadocristao.com", whatsapp: "https://wa.me/5521988763326",
};
const respostaJson = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: { "Content-Type": "application/json" } });

describe("modelos de e-mail", () => {
  it("tem os 3 modelos nos 7 idiomas, válidos e com o link e o suporte", () => {
    for (const m of MODELOS) for (const l of IDIOMAS_EMAIL) {
      const p = padrao(m, l);
      expect(validarModelo(p).ok).toBe(true);
      const e = montarEmail(p, l, { nome: "Maria Silva", email: "maria@exemplo.com" });
      expect(e.html).toContain("https://wa.me/5521988763326");
      expect(e.texto).toContain("https://wa.me/5521988763326");
      expect(e.html).not.toMatch(/\{(saudacao|nome|email|link)\}/);
      expect(e.html.toLowerCase()).not.toContain("grátis");
      expect(e.html.toLowerCase()).not.toContain("seu sermão");
    }
  });
  it("boas-vindas pede para entrar com o e-mail da compra e leva ao app", () => {
    const e = montarEmail(padrao("boas_vindas", "pt-BR"), "pt-BR", { nome: "Maria Silva", email: "maria@exemplo.com" });
    expect(e.html).toContain("https://app.ferramentadocristao.com");
    expect(e.texto).toContain("maria@exemplo.com");
    expect(e.texto).toContain("Olá, Maria!");
  });
  it("envio manual leva o aviso de atendimento (não é propaganda); o da venda não", () => {
    const livre = conteudoLivre("Seu acesso", "{saudacao}\n\nTeste", false, "pt-BR");
    const manual = montarEmail(livre, "pt-BR", { email: "a@b.com", manual: true });
    expect(manual.texto).toContain("Não é propaganda");
    expect(manual.html).toContain("Ferramentas do Cristão. Não é propaganda");
    const venda = montarEmail(padrao("boas_vindas", "en"), "en", { email: "a@b.com" });
    expect(venda.texto).not.toContain(AVISO_ATENDIMENTO.en.slice(0, 20));
  });
  it("escapa HTML do texto escrito no Admin", () => {
    const e = montarEmail(conteudoLivre("<b>x</b>", "<script>alert(1)</script>"), "pt-BR", { email: "a@b.com", manual: true });
    expect(e.html).not.toContain("<script>");
  });
});

describe("idioma da venda", () => {
  it("usa o idioma do aviso, depois o plano Brasil, depois o país", () => {
    expect(normalizarIdioma("fr_CA")).toBe("fr");
    expect(idiomaDaVenda({ events: [{ data: { checkout_language: "de" } }] }, "intl_mensal")).toBe("de");
    expect(idiomaDaVenda({ events: [{ data: {} }] }, "br_anual")).toBe("pt-BR");
    expect(idiomaDaVenda({ events: [{ data: { customer: { country: "IT" } } }] }, "intl")).toBe("it");
    expect(idiomaDaVenda({ events: [{ data: { country: "Portugal" } }] }, "intl")).toBe("pt-PT");
    expect(idiomaDaVenda({ events: [{ data: {} }] }, "intl")).toBe("en");
  });
});

describe("status, tiques e cota", () => {
  it("evento do Resend vira status e não volta atrás", () => {
    expect(statusDoEvento("email.delivered")).toBe("entregue");
    expect(statusDoEvento("opened")).toBe("aberto");
    expect(statusDoEvento("email.complained")).toBe("spam");
    expect(statusDoEvento("email.bounced")).toBe("devolvido");
    expect(avancar("aberto", "entregue")).toBe("aberto");
    expect(avancar("entregue", "spam")).toBe("spam");
  });
  it("tiques no estilo WhatsApp", () => {
    expect(tiqueDoStatus("enviado")).toMatchObject({ tipo: "tique", n: 1, azul: false });
    expect(tiqueDoStatus("entregue")).toMatchObject({ tipo: "tique", n: 2, azul: false });
    expect(tiqueDoStatus("aberto")).toMatchObject({ tipo: "tique", n: 2, azul: true });
    expect(tiqueDoStatus("spam")).toMatchObject({ tipo: "alerta", grave: true });
    expect(tiqueDoStatus("devolvido")).toMatchObject({ tipo: "alerta", rotulo: "Não entregue" });
    expect(tiqueDoStatus("na_fila").tipo).toBe("fila");
  });
  it("avisa perto do limite (80%)", () => {
    expect(nivelCota(79, 100)).toBe("ok");
    expect(nivelCota(80, 100)).toBe("perto");
    expect(nivelCota(100, 100)).toBe("esgotado");
    expect(nivelCota(2400, 3000)).toBe("perto");
  });
  it("e-mail, máscara para log e espera das tentativas", () => {
    expect(emailValido("maria@gmail.com")).toBe(true);
    expect(emailValido("maria@")).toBe(false);
    expect(mascararEmail("maria@gmail.com")).toBe("m***@gmail.com");
    expect(esperaTentativa(1)).toBe(60_000);
    expect(esperaTentativa(99)).toBe(6 * 3_600_000);
  });
});

describe("assinatura do webhook (Svix)", () => {
  const segredo = "whsec_" + btoa("segredo-de-teste-123456");
  it("aceita assinatura certa e recusa errada, velha ou sem segredo", async () => {
    const corpo = JSON.stringify({ type: "email.delivered" });
    const ts = String(Math.floor(Date.now() / 1000));
    const sig = await assinarSvix(segredo, "msg_1", ts, corpo);
    expect(await verificarSvix(segredo, { id: "msg_1", ts, assinatura: `v1,${sig}` }, corpo)).toBe(true);
    expect(await verificarSvix(segredo, { id: "msg_1", ts, assinatura: `v1,xxx v1,${sig}` }, corpo)).toBe(true);
    expect(await verificarSvix(segredo, { id: "msg_1", ts, assinatura: `v1,${sig}` }, corpo + " ")).toBe(false);
    expect(await verificarSvix(segredo, { id: "msg_2", ts, assinatura: `v1,${sig}` }, corpo)).toBe(false);
    const velho = String(Math.floor(Date.now() / 1000) - 3600);
    const sigVelha = await assinarSvix(segredo, "msg_1", velho, corpo);
    expect(await verificarSvix(segredo, { id: "msg_1", ts: velho, assinatura: `v1,${sigVelha}` }, corpo)).toBe(false);
    expect(await verificarSvix("", { id: "msg_1", ts, assinatura: `v1,${sig}` }, corpo)).toBe(false);
  });
});

describe("cliente do Resend", () => {
  it("classifica erros de cota, domínio e e-mail", () => {
    expect(classificarErro(429, { name: "daily_quota_exceeded" })).toMatchObject({ erro: "limite_diario", limite: "dia", temporario: true });
    expect(classificarErro(429, { name: "monthly_quota_exceeded" })).toMatchObject({ erro: "limite_mensal", limite: "mes" });
    expect(classificarErro(403, { message: "The ferramentadocristao.com domain is not verified" })).toMatchObject({ erro: "dominio_nao_verificado", temporario: false });
    expect(classificarErro(422, { name: "invalid_to_address" })).toMatchObject({ erro: "email_invalido" });
    expect(classificarErro(503, null)).toMatchObject({ erro: "resend_fora", temporario: true });
    expect(tagSegura("venda:açaí 1")).toMatch(/^[A-Za-z0-9_-]+$/);
  });
  it("manda reply-to, tags e Idempotency-Key; nunca põe a chave no corpo", async () => {
    const f = vi.fn(async () => respostaJson(200, { id: "re_1" }));
    const r = await enviarResend("re_secreta", { de: cfg.de, para: "a@b.com", responderPara: cfg.responderPara, assunto: "x", html: "<p>x</p>", texto: "x", tags: { tipo: "boas_vindas" }, chave: "fc-envio-1" }, f as unknown as typeof fetch);
    expect(r).toEqual({ ok: true, id: "re_1" });
    const [, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    const corpo = JSON.parse(String(init.body));
    expect(corpo.reply_to).toBe("ferramentasdocristaoo@gmail.com");
    expect(corpo.from).toContain("noreply@ferramentadocristao.com");
    expect((init.headers as Record<string, string>)["Idempotency-Key"]).toBe("fc-envio-1");
    expect(String(init.body)).not.toContain("re_secreta");
  });
});

describe("fila e registro de prova", () => {
  const novo = { tipo: "boas_vindas" as const, origem: "venda" as const, idioma: "pt-BR" as const, para: "Maria@Gmail.com", conteudo: padrao("boas_vindas", "pt-BR"), motivo: "Compra aprovada na KawaiPay — pedido p1", referencia: "pedido p1", chave: "venda:boas_vindas:x" };

  it("enfileira com motivo, registra 'criado' e não duplica o mesmo aviso", async () => {
    const sb = bancoFalso();
    const r = await enfileirar(sb, novo);
    expect(r.ok).toBe(true);
    expect(sb.tabelas.email_envios[0]).toMatchObject({ para: "maria@gmail.com", motivo: novo.motivo, referencia: "pedido p1", status: "na_fila" });
    expect(sb.tabelas.email_eventos[0]).toMatchObject({ tipo: "criado", origem: "sistema" });
    const de_novo = await enfileirar(sb, novo);
    expect(de_novo).toMatchObject({ ok: false, repetido: true });
    expect(sb.tabelas.email_envios).toHaveLength(1);
  });

  it("envia, guarda o conteúdo exato e registra 'aceito'", async () => {
    const sb = bancoFalso();
    const r = await enfileirar(sb, novo);
    const f = vi.fn(async () => respostaJson(200, { id: "re_abc" }));
    const res = await processarFila(sb, cfg, { ids: [(r as { id: number }).id], f: f as unknown as typeof fetch });
    expect(res.enviados).toBe(1);
    const l = sb.tabelas.email_envios[0];
    expect(l).toMatchObject({ status: "enviado", resend_id: "re_abc", remetente: cfg.de, responder_para: cfg.responderPara });
    expect(String(l.html_enviado)).toContain("https://app.ferramentadocristao.com");
    expect(String(l.texto_enviado)).toContain("maria@gmail.com");
    expect(sb.tabelas.email_eventos.map((e) => e.tipo)).toEqual(["criado", "aceito"]);
  });

  it("falha temporária volta para a fila e fica registrada; sem chave nada sai", async () => {
    const sb = bancoFalso();
    await enfileirar(sb, novo);
    const f = vi.fn(async () => respostaJson(503, {}));
    const res = await processarFila(sb, cfg, { f: f as unknown as typeof fetch });
    expect(res.adiados).toBe(1);
    expect(sb.tabelas.email_envios[0].status).toBe("na_fila");
    expect(sb.tabelas.email_eventos.at(-1)).toMatchObject({ tipo: "falha_envio" });

    const sem = await processarFila(sb, { ...cfg, apiKey: null }, { f: f as unknown as typeof fetch });
    expect(sem.enviados + sem.falhas + sem.adiados).toBe(0);
  });

  it("cota recusada pelo Resend não gasta tentativa nem vira falha", async () => {
    const sb = bancoFalso();
    await enfileirar(sb, novo);
    sb.tabelas.email_envios[0].tentativas = 5;
    const f = vi.fn(async () => respostaJson(429, { name: "daily_quota_exceeded" }));
    await processarFila(sb, cfg, { f: f as unknown as typeof fetch });
    expect(sb.tabelas.email_envios[0]).toMatchObject({ status: "na_fila", tentativas: 5, erro: "limite_diario" });
  });

  it("cota do dia esgotada: adia para amanhã sem chamar o Resend", async () => {
    const sb = bancoFalso();
    const hoje = new Date().toISOString();
    for (let i = 0; i < 100; i++) sb.tabelas.email_envios.push({ id: 1000 + i, status: "entregue", enviado_em: hoje, para: "x@y.com" });
    await enfileirar(sb, novo);
    const f = vi.fn();
    const res = await processarFila(sb, cfg, { f: f as unknown as typeof fetch });
    expect(f).not.toHaveBeenCalled();
    expect(res.adiados).toBe(1);
    expect(sb.tabelas.email_eventos.at(-1)).toMatchObject({ tipo: "adiado" });
  });
});

describe("eventos do webhook", () => {
  it("atualiza o status, registra data/hora do Resend, link clicado e não duplica o mesmo aviso", async () => {
    const sb = bancoFalso();
    sb.tabelas.email_envios.push({ id: 7, status: "enviado", resend_id: "re_7", para: "a@b.com" });
    const ev = { type: "email.clicked", created_at: "2026-12-23T12:00:00.000Z", data: { email_id: "re_7", click: { link: "https://app.ferramentadocristao.com", ipAddress: "1.2.3.4", userAgent: "x", timestamp: "2026-12-23T12:00:00Z" } } };
    expect(await aplicarEventoResend(sb, ev, "msg_1")).toMatchObject({ ok: true, status: "clicado", repetido: false });
    expect(sb.tabelas.email_eventos[0]).toMatchObject({ tipo: "clicked", origem: "resend", ocorreu_em: "2026-12-23T12:00:00.000Z", aviso_id: "msg_1" });
    expect(await aplicarEventoResend(sb, ev, "msg_1")).toMatchObject({ ok: true, repetido: true });
    expect(sb.tabelas.email_eventos).toHaveLength(1);
    // Entregue chegando depois de clicado não faz voltar.
    await aplicarEventoResend(sb, { type: "email.delivered", created_at: "2026-12-23T11:59:00Z", data: { email_id: "re_7" } }, "msg_2");
    expect(sb.tabelas.email_envios[0].status).toBe("clicado");
  });
  it("spam marca o endereço; e-mail de outro sistema é ignorado", async () => {
    const sb = bancoFalso();
    sb.tabelas.email_envios.push({ id: 8, status: "entregue", resend_id: "re_8", para: "c@d.com" });
    await aplicarEventoResend(sb, { type: "email.complained", created_at: "2026-12-23T13:00:00Z", data: { email_id: "re_8" } }, "msg_3");
    expect(sb.tabelas.email_envios[0]).toMatchObject({ status: "spam", erro: "complained" });
    expect(await situacaoDoEndereco(sb, "C@d.com")).toMatchObject({ spam: true });
    expect(await situacaoDoEndereco(sb, "outra@d.com")).toMatchObject({ spam: false });
    expect(await aplicarEventoResend(sb, { type: "email.delivered", data: { email_id: "re_outro" } }, "msg_4")).toMatchObject({ ok: false, motivo: "desconhecido" });
  });
  it("aviso repetido ainda aplica o status (o Resend reenvia depois de um 500)", async () => {
    const sb = bancoFalso();
    sb.tabelas.email_envios.push({ id: 9, status: "enviado", resend_id: "re_9", para: "e@f.com" });
    sb.tabelas.email_eventos.push({ id: 900, envio_id: 9, tipo: "delivered", aviso_id: "msg_9" });
    const r = await aplicarEventoResend(sb, { type: "email.delivered", created_at: "2026-12-23T10:00:00Z", data: { email_id: "re_9" } }, "msg_9");
    expect(r).toMatchObject({ ok: true, repetido: true, status: "entregue" });
    expect(sb.tabelas.email_envios[0].status).toBe("entregue");
  });
  it("aviso que chega antes do resend_id ser gravado acha o envio pela tag", async () => {
    const sb = bancoFalso();
    sb.tabelas.email_envios.push({ id: 12, status: "enviando", resend_id: null, para: "g@h.com" });
    const r = await aplicarEventoResend(sb, { type: "email.sent", data: { email_id: "re_12", tags: { tipo: "boas_vindas", envio: "12" } } }, "msg_12");
    expect(r).toMatchObject({ ok: true, envio: 12 });
    expect(sb.tabelas.email_envios[0].resend_id).toBe("re_12");
  });
  it("guarda o motivo do bounce", () => {
    expect(detalheDoEvento({ bounce: { type: "Permanent", subType: "General", message: "no such user" } })).toMatchObject({ bounce: { tipo: "Permanent", mensagem: "no such user" } });
    expect(detalheDoEvento({ email_id: "x" })).toBeNull();
  });
});

describe("e-mail da venda", () => {
  const periodo = { meses: 12, validoAte: null, assinaturaId: null, renovacaoNumero: null, pedidoId: "ped-9" };
  const planos = [{ plan_name: "br_anual", months: 12, principal: true }] as never;
  it("escolhe o modelo certo para cada aviso", () => {
    expect(modeloDaVenda({ acao: "liberar", evento: "compra_aprovada" }, planos)).toBe("boas_vindas");
    expect(modeloDaVenda({ acao: "liberar", evento: "assinatura_renovada" }, planos)).toBe("renovacao");
    expect(modeloDaVenda({ acao: "manter", evento: "assinatura_cancelada" }, planos)).toBe("cancelamento");
    expect(modeloDaVenda({ acao: "bloquear", evento: "reembolso" }, planos)).toBeNull();
    expect(modeloDaVenda({ acao: "liberar", evento: "compra_aprovada" }, [] as never)).toBeNull();
  });
  it("motivo com o número do pedido e chave contra repetição", () => {
    expect(motivoDaVenda({ evento: "compra_aprovada", periodo }, "br_anual")).toEqual({ motivo: "Compra aprovada na KawaiPay — pedido ped-9 · plano br_anual", referencia: "pedido ped-9" });
    expect(chaveDoEmail("boas_vindas", { evento: "compra_aprovada", periodo, email: "a@b.com" })).toBe("venda:boas_vindas:compra_aprovada:ped-9:a@b.com");
  });
  it("motivo manual obrigatório (em 'outro', descrito)", () => {
    expect(motivoManual("acesso", "", "dono@fc.com")).toBe("Envio manual por dono@fc.com: Ajuda com o acesso ao app");
    expect(motivoManual("outro", "oi", "dono@fc.com")).toBeNull();
    expect(motivoManual("inventado", "", "dono@fc.com")).toBeNull();
  });
});
