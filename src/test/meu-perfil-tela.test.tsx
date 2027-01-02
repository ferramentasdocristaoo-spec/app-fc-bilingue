import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Navigate, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import i18n from "i18next";
import { APP_LANGUAGES } from "@/i18n/app-languages";
import { RENEW_URL } from "@/lib/planos";
import { diaBrasilia, esquecerAssinatura } from "@/lib/minha-assinatura";
import { esquecerPerfil, nomeDoEmail } from "@/lib/perfil";
import { ladoDoCorte, prender } from "@/lib/recorte";
import MeuPerfilPage from "@/pages/MeuPerfilPage";
import { planosParaMudar } from "../../supabase/functions/_shared/email/renovar";

const rpc = vi.fn(), invoke = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: (...a: unknown[]) => rpc(...a), functions: { invoke: (...a: unknown[]) => invoke(...a) } } }));
// O canvas de verdade é testado no Chrome (scripts/teste-minha-assinatura.mjs); aqui só o caminho da tela.
const abrirFoto = vi.fn();
vi.mock("@/lib/recorte", async (orig) => ({ ...(await orig<object>()), abrirFoto: (...a: unknown[]) => abrirFoto(...a), exportar: () => ({ base64: "QUJD", mini: "data:image/jpeg;base64,QUJD" }), soltarFoto: () => {}, miniatura: () => "data:x" }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ email: "ana+fc@exemplo.com" }) }));

let datas: Record<string, unknown> | null, abre = true;
let acesso: Record<string, unknown>, detalhe: Record<string, unknown> | null, rede: boolean, moedas: string[] | null, perfil: Record<string, unknown>, envios: Record<string, unknown>[];
const tela = (rota = "/meu-perfil") => render(<MemoryRouter initialEntries={[rota]}><Routes><Route path="/meu-perfil" element={<MeuPerfilPage />} /><Route path="/meu-perfil/:aba" element={<MeuPerfilPage />} /><Route path="/minha-assinatura" element={<Navigate to="/meu-perfil/planos" replace />} /></Routes></MemoryRouter>);
const aba = (nome: string) => fireEvent.click(screen.getByRole("link", { name: nome }));
const FIM = "2027-01-20T12:00:00Z";
const comChave = () => localStorage.setItem("fc-assinatura-chave", JSON.stringify({ email: "ana+fc@exemplo.com", chave: "a".repeat(64) }));
const links = () => screen.getAllByRole("link").map((a) => a.getAttribute("href")!).filter((h) => h.includes("/checkout/"));

beforeEach(async () => {
  localStorage.clear(); await i18n.changeLanguage("pt-BR"); rede = true; abre = true;
  acesso = { status: "ok", plan: "br_mensal", expires_at: FIM, idiomas_liberados: false, idiomas_extras: [] };
  detalhe = { email: "ana+fc@exemplo.com", plano: "br_mensal", sku: "KS10594", expires_at: FIM, moeda: "BRL", valor: 19.9, meses: 1, renova: "sim" };
  moedas = ["BRL", "EUR", "GBP", "USD"]; envios = []; datas = null;
  perfil = { ok: true, email: "ana+fc@exemplo.com", nome: null, sugestao: "Ana Lima", foto: null };
  rpc.mockReset().mockImplementation(async (n: string) => {
    if (!rede) return { data: null, error: { message: "Failed to fetch" } };
    if (n === "fc_troca_moedas") return moedas ? { data: moedas, error: null } : { data: null, error: { code: "PGRST202" } };
    if (n === "perfil_abrir") return { data: abre, error: null };
    if (n === "meu_plano") return { data: datas, error: null };
    return { data: n === "app_access_info" ? acesso : detalhe, error: null };
  });
  invoke.mockReset().mockImplementation(async (f: string, o: { body: Record<string, unknown> }) => {
    envios.push({ f, ...o.body });
    if (f === "minha-assinatura") return { data: { ok: true, chave: "a".repeat(64) }, error: null };
    if (o.body.acao === "nome") { perfil = { ...perfil, nome: o.body.nome }; return { data: { ok: true, nome: o.body.nome }, error: null }; }
    if (o.body.acao === "foto") return { data: { ok: true, foto: "https://x/foto.jpg" }, error: null };
    return { data: o.body.acao === "ler" ? perfil : { ok: true }, error: null };
  });
  abrirFoto.mockReset().mockResolvedValue(Object.assign(new Image(), { src: "data:image/png;base64,QQ==" }));
});
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("Meu perfil: foto e nome", () => {
  it("conectado: abre e edita direto, sem pedir código (dono, 01/01/2027)", async () => {
    tela();
    const campo = await screen.findByLabelText("Seu nome");
    fireEvent.change(campo, { target: { value: "Ana" } }); fireEvent.submit(campo.closest("form")!);
    await waitFor(() => expect(envios.at(-1)).toMatchObject({ f: "perfil", acao: "nome", nome: "Ana" }));
    aba("Planos"); expect(await screen.findByText("Renova sozinho no cartão.")).toBeInTheDocument(); expect(links()).toHaveLength(3);
    expect(screen.queryByRole("button", { name: "Receber o código" })).toBeNull(); expect(envios.some((e) => e.f === "minha-assinatura")).toBe(false);
    const abriu = rpc.mock.calls.filter((c) => c[0] === "perfil_abrir"); expect(abriu).toHaveLength(1);
    expect(abriu[0][1]).toEqual({ _email: "ana+fc@exemplo.com", _chave: expect.stringMatching(/^[0-9a-f]{64}$/) }); expect(envios[0]).toEqual({ f: "perfil", acao: "ler", chave: abriu[0][1]._chave });
    esquecerAssinatura(); esquecerPerfil();
    expect(localStorage.length === 0 || !JSON.stringify({ ...localStorage }).includes("ana+fc")).toBe(true);
  });
  it("nome da compra vem preenchido e a pessoa confirma; link e HTML são recusados na hora", async () => {
    comChave(); tela();
    const campo = await screen.findByLabelText("Seu nome");
    expect(screen.getByText(/nome da sua compra/)).toBeInTheDocument();
    fireEvent.change(campo, { target: { value: "www.golpe.com" } }); fireEvent.click(screen.getByRole("button", { name: "Salvar nome" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Use de 2 a 40 letras/);
    fireEvent.change(campo, { target: { value: "Ana Lima" } }); fireEvent.click(screen.getByRole("button", { name: "Confirmar nome" }));
    expect(await screen.findByText("Nome salvo.")).toBeInTheDocument();
    expect(envios.filter((e) => e.acao === "nome").map((e) => e.nome)).toEqual(["Ana Lima"]);
    expect(screen.queryByRole("button", { name: /nome/ })).toBeNull();
  });
  it("foto: escolher, recortar, usar, trocar e remover em dois toques", async () => {
    comChave(); tela();
    const arq = new File(["x"], "eu.png", { type: "image/png" });
    fireEvent.change(await screen.findByLabelText("Escolher foto"), { target: { files: [arq] } });
    expect(await screen.findByRole("dialog", { name: "Ajuste a foto" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Usar esta foto" }));
    expect(await screen.findByText("Foto salva.")).toBeInTheDocument();
    expect(envios.at(-1)).toMatchObject({ f: "perfil", acao: "foto", foto: "QUJD" });
    expect(document.querySelector(".mperfil-foto img")).toHaveAttribute("src", "https://x/foto.jpg");
    expect(screen.getByLabelText("Trocar foto")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remover foto" }));
    expect(envios.at(-1)!.acao).toBe("foto");
    fireEvent.click(screen.getByRole("button", { name: "Toque de novo para remover" }));
    expect(await screen.findByText("Foto removida.")).toBeInTheDocument();
    expect(document.querySelector(".mperfil-foto img")).toBeNull();
  });
  it("chave recusada: abre outra sozinha; função fora do ar não derruba o plano nem pede código", async () => {
    comChave(); invoke.mockResolvedValueOnce({ data: { ok: false, erro: "sessao" }, error: null });
    const r = tela(); expect(await screen.findByLabelText("Seu nome")).toBeInTheDocument(); expect(rpc.mock.calls.filter((c) => c[0] === "perfil_abrir")).toHaveLength(1);
    r.unmount(); comChave(); perfil = { ok: false, erro: "banco" };
    tela();
    expect(await screen.findByText(/Não conseguimos abrir sua foto/)).toBeInTheDocument(); expect(screen.queryByRole("button", { name: "Receber o código" })).toBeNull();
    aba("Planos"); expect(await screen.findByText("Mensal", { selector: ".massin-plano" })).toBeInTheDocument(); expect(links()).toHaveLength(3);
  });
  it("recorte nunca sai da foto", () => {
    const t = { w: 1000, h: 600 };
    expect(prender({ cx: 0, cy: 0, zoom: 1 }, t)).toEqual({ cx: 300, cy: 300, zoom: 1 });
    expect(prender({ cx: 9999, cy: 9999, zoom: 9 }, t)).toEqual({ cx: 925, cy: 525, zoom: 4 });
    expect(ladoDoCorte(t, 2)).toBe(300);
    expect(nomeDoEmail("joao.pereira@x.com")).toBe("Joao Pereira");
  });
});

describe("Meu plano", () => {
  beforeEach(comChave);
  it("Brasil: botão direto com preço, por mês, e-mail e plano no link; sem o plano que ela já tem", async () => {
    tela("/meu-perfil/planos");
    expect(await screen.findByText("Mensal", { selector: ".massin-plano" })).toBeInTheDocument();
    expect(screen.getByText("20 de janeiro de 2027")).toBeInTheDocument();
    expect(screen.getByText(/não se perde: vira dias a mais/)).toBeInTheDocument();
    expect(screen.getByText(/encerrado quando o novo for pago/)).toBeInTheDocument();
    expect(screen.getByText(/R\$\s159,90/)).toBeInTheDocument();
    for (const v of ["16,63", "14,98", "13,33"]) expect(screen.getByText(new RegExp(`Sai por R\\$\\s${v} por mês`))).toBeInTheDocument();
    expect(screen.queryByText("Mudar para 1 meses")).toBeNull();
    expect(links()[2]).toBe("https://app.kawaipay.com/checkout/10609?price=531a4dfd-e800-4e88-a764-eec0974c0def&email=ana%2Bfc%40exemplo.com");
  });
  const soWhats = async () => {
    const a = await screen.findByRole("link", { name: "Quero mudar de plano" });
    expect(links()).toEqual([]);
    expect(decodeURIComponent(a.getAttribute("href")!)).toMatch(/wa\.me.*Meu e-mail: ana\+fc@exemplo\.com\. Meu plano hoje: /);
  };
  it("Brasil desligado na configuração: WhatsApp com a mensagem pronta", async () => { moedas = ["EUR", "GBP", "USD"]; tela("/meu-perfil/planos"); await soWhats(); });
  it("produto antigo do Brasil (a KawaiPay não encerra o plano de outro produto): WhatsApp", async () => {
    acesso.plan = "br_3m"; detalhe = { ...detalhe, sku: "KS10595", plano: "br_3m", meses: 3 }; tela("/meu-perfil/planos"); await soWhats();
  });
  it("acesso do Brasil liberado à mão, sem pagamento: links do checkout; com pagamento sem produto ou fora do Brasil, WhatsApp", async () => {
    acesso.plan = "br_3m"; detalhe = { ...detalhe, sku: null, plano: "br_3m", moeda: null, valor: null, meses: null, renova: "nao_sei" };
    const r = tela("/meu-perfil/planos"); await screen.findByText("Mudar para 12 meses"); expect(links()).toHaveLength(3); expect(screen.getByText("Mudar para o mensal")).toBeInTheDocument(); expect(screen.getByText("Seu plano atual").closest("li")).toHaveTextContent("3 meses");
    for (const l of links()) { expect(l).toContain("/10609?price="); expect(l).toContain("email=ana%2Bfc%40exemplo.com"); } expect(screen.queryByText(/plano atual é encerrado/)).toBeNull(); expect(screen.getByText(/Não renova sozinho/)).toBeInTheDocument(); r.unmount();
    detalhe = { ...detalhe, valor: 49.9 }; const s = tela("/meu-perfil/planos"); await soWhats(); s.unmount();
    acesso.plan = "intl_3m"; detalhe = { ...detalhe, valor: null, plano: "intl_3m" }; tela("/meu-perfil/planos"); await soWhats();
  });
  it("produto desconhecido: WhatsApp", async () => { detalhe = { ...detalhe, sku: "XX" }; tela("/meu-perfil/planos"); await soWhats(); });
  it("cancelada: compra direta, sem a frase de encerrar o plano atual", async () => {
    detalhe = { ...detalhe, renova: "nao" }; moedas = []; tela("/meu-perfil/planos");
    await screen.findByText(/Não renova sozinho/);
    expect(links()).toHaveLength(4); expect(screen.queryByText(/encerrado quando o novo/)).toBeNull();
    // Renovar leva ao mesmo plano, no checkout do produto dela, com o e-mail da conta.
    expect(screen.getByRole("link", { name: "Renovar agora" })).toHaveAttribute("href", "https://app.kawaipay.com/checkout/10609?price=c9346b4c-05d2-4de4-bf26-16863c42d1d9&email=ana%2Bfc%40exemplo.com");
  });
  it("fora do Brasil usa a moeda da compra, não o idioma", async () => {
    acesso.plan = "intl_mensal"; detalhe = { ...detalhe, plano: "intl_mensal", sku: "KS10838", moeda: "EUR" };
    await i18n.changeLanguage("en"); tela("/meu-perfil/planos");
    expect(await screen.findByText("€108.00")).toBeInTheDocument();
    expect(links()[2]).toMatch(/^https:\/\/app\.kawaipay\.com\/checkout\/10853\?price=58a5c42f-/);
  });
  it("sem data de fim não oferece compra; plano de 12 meses não tem maior", async () => {
    acesso = { status: "ok", plan: "br_mensal", expires_at: null };
    const r = tela("/meu-perfil/planos");
    await screen.findByText("Seu acesso não tem data para acabar."); expect(links()).toEqual([]); r.unmount();
    acesso = { status: "ok", plan: "br_12m", expires_at: FIM };
    tela("/meu-perfil/planos");
    await screen.findByText("Mudar para o mensal"); expect(links()).toHaveLength(3); expect(screen.getByText("Seu plano atual").closest("li")).toHaveTextContent("12 meses");
  });
  it("servidor não abriu a sessão: avisa com tentar de novo, não pede código e o plano manda para o WhatsApp", async () => {
    abre = false; moedas = null; detalhe = null; localStorage.clear(); tela("/meu-perfil");
    expect(await screen.findByText(/Não conseguimos abrir sua foto/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Receber o código" })).toBeNull(); aba("Planos"); await soWhats();
  });
  it("abre em Perfil; /minha-assinatura e #plano abrem em Planos; Dispositivos só com o login por código ligado", async () => {
    const r = tela("/meu-perfil"); await screen.findByLabelText("Seu nome"); expect(screen.getByRole("link", { name: "Perfil" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByText("Mensal", { selector: ".massin-plano" })).toBeNull(); expect(screen.queryByRole("link", { name: "Meus dispositivos" })).toBeNull(); r.unmount();
    for (const rota of ["/minha-assinatura", "/meu-perfil#plano"]) { const x = tela(rota); await screen.findByText("Mensal", { selector: ".massin-plano" }); expect(screen.getByRole("link", { name: "Planos" })).toHaveAttribute("aria-current", "page"); x.unmount(); }
  });
  it("datas do período, próxima cobrança e dias de bônus só quando o servidor comprova", async () => {
    const fim = diaBrasilia(new Date(Date.now() + 392 * 86_400_000)), inicio = diaBrasilia();
    acesso = { ...acesso, plan: "br_12m", expires_at: `${fim}T12:00:00Z` }; detalhe = { ...detalhe, plano: "br_12m", meses: 12 };
    datas = { inicio, fim, cobranca: diaBrasilia(new Date(Date.now() + 365 * 86_400_000)), bonus: 27 };
    const r = tela("/meu-perfil/planos");
    expect(await screen.findByText("12 meses + 27 dias de bônus")).toBeInTheDocument();
    expect(screen.getByText("Faltam 392 dias")).toBeInTheDocument(); expect(screen.getByText("Próxima cobrança")).toBeInTheDocument(); expect(screen.getByText("Começou em")).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "0");
    expect(screen.getByText("Oficina de Sermões")).toBeInTheDocument(); expect(screen.queryByText("Livraria")).toBeNull();
    r.unmount();
    datas = { ...datas, bonus: null }; const s = tela("/meu-perfil/planos"); await screen.findByText("12 meses", { selector: ".massin-plano" }); expect(screen.queryByText(/bônus/)).toBeNull(); s.unmount();
    // Datas de outro período (renovou no meio da leitura): só a validade.
    datas = { ...datas, fim: "2026-01-01", bonus: 27 }; tela("/meu-perfil/planos"); await screen.findByText("12 meses", { selector: ".massin-plano" }); expect(screen.queryByText("Começou em")).toBeNull();
  });
  it("volta do checkout: confere sozinha até o pagamento entrar", async () => {
    tela("/meu-perfil/planos");
    const link = (await screen.findByText("Mudar para 12 meses")).closest("a")!;
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    link.addEventListener("click", (e) => e.preventDefault()); fireEvent.click(link);
    await act(async () => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(screen.getByText(/Conferindo o pagamento/)).toBeInTheDocument();
    // Renovou o mesmo plano enquanto isso: não é a troca.
    acesso = { ...acesso, expires_at: "2027-02-20T12:00:00Z" };
    await act(async () => { await vi.advanceTimersByTimeAsync(5_100); });
    expect(screen.getByText(/Conferindo o pagamento/)).toBeInTheDocument();
    acesso = { ...acesso, plan: "br_12m", expires_at: "2028-01-20T12:00:00Z" };
    await act(async () => { await vi.advanceTimersByTimeAsync(5_100); });
    expect(screen.getByText("Pagamento confirmado. Seu plano já mudou.")).toBeInTheDocument();
    expect(screen.getByText("12 meses", { selector: ".massin-plano" })).toBeInTheDocument();
    expect(screen.queryByText(/Conferindo o pagamento/)).toBeNull();
    const n = rpc.mock.calls.length;
    await act(async () => { await vi.advanceTimersByTimeAsync(20_000); });
    expect(rpc.mock.calls.length).toBe(n);
  });
  it("sem internet avisa e tenta de novo", async () => {
    rede = false; tela("/meu-perfil/planos");
    const b = await screen.findByRole("button", { name: "Tentar de novo" });
    rede = true; fireEvent.click(b);
    await waitFor(() => expect(screen.getByText("Mensal", { selector: ".massin-plano" })).toBeInTheDocument());
  });
});

describe("catálogo e textos", () => {
  it("cada produto muda dentro da própria moeda, com o plano travado no link", () => {
    const casos: [string, string, number, string][] = [["KS10594", "br_mensal", 10609, "BRL"], ["KS10595", "br_3m", 10609, "BRL"], ["KS10834", "intl_mensal", 10849, "USD"], ["KS10835", "intl_mensal", 10850, "GBP"], ["KS10837", "intl_mensal", 10852, "USD"],
      ["KS10838", "intl_mensal", 10853, "EUR"], ["KS10839", "intl_mensal", 10854, "EUR"], ["KS10840", "intl_mensal", 10855, "EUR"], ["KS10841", "intl_mensal", 10856, "EUR"], ["KS10842", "intl_6m", 10857, "EUR"]];
    for (const [sku, plano, id, moeda] of casos) {
      const p = planosParaMudar(sku, plano)!, l = p.lista;
      expect(p.mesmoProduto, sku).toBe(sku !== "KS10595"); expect(p.moeda).toBe(moeda);
      expect(l.map((o) => o.meses), sku).toEqual(plano.endsWith("3m") ? [1, 6, 12] : plano.endsWith("6m") ? [1, 3, 12] : [3, 6, 12]);
      for (const o of l) { expect(o.moeda).toBe(moeda); expect(o.url).toMatch(new RegExp(`/checkout/${id}\\?price=[0-9a-f-]{36}$`)); }
    }
    expect(planosParaMudar(null, "intl_mensal")).toBeNull();
    expect(RENEW_URL).toBe("https://br.ferramentadocristao.com/#planos");
  });
  it.each(["assinatura", "perfil", "dispositivos", "login"])("os 7 idiomas têm todas as frases de %s, sem repetir o português", (grupo) => {
    const br = i18n.getResourceBundle("pt-BR", "translation")[grupo] as Record<string, string>;
    for (const { code } of APP_LANGUAGES) {
      const t = i18n.getResourceBundle(code, "translation")[grupo] as Record<string, string>;
      expect(Object.keys(t), code).toEqual(Object.keys(br));
      for (const [k, v] of Object.entries(t)) expect((v.match(/\{\{\w+\}\}/g) ?? []).join(), `${code}.${k}`).toBe((br[k].match(/\{\{\w+\}\}/g) ?? []).join());
      if (!code.startsWith("pt")) for (const k of ["soma", "confirmar", "erro_nome"]) if (br[k]) expect(t[k], code).not.toBe(br[k]);
    }
  });
});
