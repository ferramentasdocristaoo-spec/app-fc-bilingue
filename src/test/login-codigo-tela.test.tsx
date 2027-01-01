import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import i18n from "i18next";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AUTH_KEY, AuthProvider, useAuth } from "@/hooks/use-auth";
import { chaveDoDispositivo, descrever, esquecerDispositivo } from "@/lib/aparelho";
import { CONFERIR } from "@/lib/minha-assinatura";
import { contentAuthHeaders } from "@/lib/content-api";
import { useAi } from "@/hooks/use-ai";
import { MeusDispositivos } from "@/components/MeusDispositivos";
import FoiVocePage from "@/pages/FoiVocePage";
import LoginPage from "@/pages/LoginPage";

const rpc = vi.fn(), invoke = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({ supabase: {
  rpc: (...a: unknown[]) => rpc(...a), functions: { invoke: (...a: unknown[]) => invoke(...a) },
  auth: { getSession: async () => ({ data: { session: null } }), onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }), signOut: vi.fn() },
} }));
const ANA = "ana@exemplo.com", HEX = /^[0-9a-f]{64}$/;
type R = { data: unknown; error: unknown };
let bd: Record<string, (a: Record<string, unknown>) => R | Promise<R>>, fn: (b: Record<string, unknown>) => R;
const ok = (data: unknown): R => ({ data, error: null }), sem: R = { data: null, error: { code: "PGRST202" } }, rede: R = { data: null, error: { message: "Failed to fetch" } };
const chamou = (n: string) => rpc.mock.calls.filter((c) => c[0] === n).map((c) => c[1]);
const UA = Object.getOwnPropertyDescriptor(Navigator.prototype, "userAgent")!;
const usar = (ua: string) => Object.defineProperty(navigator, "userAgent", { value: ua, configurable: true });
const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Safari/605.1.15", IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";
const disp = (id: string, x: object = {}) => ({ id, grupo: "celular", tipo: "celular", sistema: "iphone", navegador: "safari", instalado: false, temporario: false, confirmado: true, desde: "2027-01-01T12:00:00Z", ultimo_uso: "2027-01-02T12:00:00Z", bloqueado_em: null, este: false, ...x });

const App = () => { const { email, loading, dispositivos, signOut } = useAuth(); return loading ? null : email ? <><p>dentro: {email} {dispositivos ? "com dispositivos" : ""}</p><button onClick={signOut}>sair</button></> : <LoginPage />; };
const tela = () => render(<AuthProvider><App /></AuthProvider>);
const entrarCom = (e = ANA) => { fireEvent.change(screen.getByLabelText("E-mail"), { target: { value: e } }); fireEvent.click(screen.getByRole("button", { name: "Entrar" })); };
const digitar = (c: string) => { fireEvent.change(screen.getByLabelText("Código de 6 números"), { target: { value: c } }); fireEvent.click(screen.getByRole("button", { name: "Entrar" })); };

beforeEach(async () => {
  localStorage.clear(); sessionStorage.clear(); esquecerDispositivo(); await i18n.changeLanguage("pt-BR"); usar(IPHONE);
  bd = { app_access_info: () => ok({ status: "ok", plan: "br_3m", expires_at: "2027-04-01T00:00:00Z", idiomas_liberados: false, idiomas_extras: [] }), login_exige_codigo: () => ok(true), aparelho_abrir: () => ok({ exigir: true, status: "ok", confirmado: true, avisos: [] }), aparelho_sair: () => ok(true) };
  fn = () => ok({ ok: true });
  rpc.mockReset().mockImplementation(async (n: string, a: Record<string, unknown>) => (bd[n] ? bd[n](a) : sem));
  invoke.mockReset().mockImplementation(async (_f: string, o: { body: Record<string, unknown> }) => fn(o.body));
});
afterEach(() => { cleanup(); Object.defineProperty(Navigator.prototype, "userAgent", UA); delete (navigator as unknown as Record<string, unknown>).userAgent; });

describe("desligado no servidor = como hoje", () => {
  it.each([["sem o SQL", () => sem], ["com a chave desligada", () => ok(false)]])("entra só com o e-mail (%s)", async (_n, r) => {
    bd.login_exige_codigo = r; bd.aparelho_abrir = () => ok({ exigir: false }); tela(); entrarCom();
    expect(await screen.findByText(/dentro: ana@exemplo.com/)).toBeInTheDocument();
    expect(invoke).not.toHaveBeenCalled(); expect(localStorage.getItem("fc-dispositivo")).toBeNull();
    expect(await contentAuthHeaders()).toEqual({ "X-FC-Email": ANA });
  });
  it("quem já estava dentro continua, sem chave guardada e sem aba de dispositivos", async () => {
    localStorage.setItem(AUTH_KEY, ANA); bd.aparelho_abrir = () => ok({ exigir: false }); tela();
    await waitFor(() => expect(chamou("aparelho_abrir")).toHaveLength(1)); await act(async () => {});
    expect(screen.getByText("dentro: ana@exemplo.com")).toBeInTheDocument(); expect(localStorage.getItem("fc-dispositivo")).toBeNull();
  });
  it("sem internet ao entrar não deixa passar sem código", async () => { bd.login_exige_codigo = () => rede; tela(); entrarCom(); expect(await screen.findByText(/Não foi possível conferir/)).toBeInTheDocument(); });
});

describe("entrar com código", () => {
  it("e-mail → código colado → dentro; a chave nasce aqui e vale para IA, biblioteca e perfil", async () => {
    tela(); entrarCom(" Ana@Exemplo.com ");
    const campo = await screen.findByLabelText("Código de 6 números"); expect(campo).toHaveAttribute("autocomplete", "one-time-code"); expect(campo).toHaveAttribute("inputmode", "numeric");
    expect(invoke.mock.calls[0][1].body).toEqual({ acao: "pedir", email: ANA, idioma: "pt-BR" });
    expect(screen.queryByText("Este computador não é meu")).toBeNull();
    fireEvent.paste(campo, { clipboardData: { getData: () => "Seu código: 123 456. Vale por 15 minutos" } }); expect(campo).toHaveValue("123456");
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    expect(await screen.findByText(/dentro: ana@exemplo.com com dispositivos/)).toBeInTheDocument();
    const b = invoke.mock.calls[1][1].body; expect(b).toMatchObject({ acao: "entrar", email: ANA, codigo: "123456", aparelho: { sistema: "iphone", tipo: "celular", navegador: "safari", temporario: false }, tirar: [] }); expect(b.chave).toMatch(HEX);
    expect(chaveDoDispositivo(ANA)).toBe(b.chave); expect(JSON.parse(localStorage.getItem("fc-assinatura-chave")!)).toEqual({ email: ANA, chave: b.chave });
    expect(await contentAuthHeaders()).toEqual({ "X-FC-Email": ANA, Authorization: `Bearer ${b.chave}` });
    fireEvent.click(screen.getByText("sair")); expect(chamou("aparelho_sair")).toEqual([{ _chave: b.chave }]); expect(JSON.stringify({ ...localStorage })).not.toContain("ana@");
  });
  it("o código sai sozinho; reenviar só depois de 1:30, e a contagem recomeça", async () => {
    tela(); entrarCom(); await screen.findByLabelText("Código de 6 números");
    const pedidos = () => invoke.mock.calls.filter((c) => c[1].body.acao === "pedir").length;
    expect(pedidos()).toBe(1); expect(screen.getByRole("timer")).toHaveTextContent(/1:(30|29)/); expect(screen.queryByRole("button", { name: "Reenviar código" })).toBeNull();
    const agora = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 90_500);
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    fireEvent.click(screen.getByRole("button", { name: "Reenviar código" }));
    await waitFor(() => expect(pedidos()).toBe(2)); expect(await screen.findByRole("timer")).toHaveTextContent("1:30"); agora.mockRestore();
  });
  it("sem vaga: lista, dois toques para desconectar e entra com a mesma chave; errado e limite têm saída", async () => {
    fn = (b) => b.acao === "pedir" ? ok({ ok: false, erro: "limite", detalhe: "limite" }) : ok({ ok: false, erro: "errado" });
    tela(); entrarCom();
    expect(await screen.findByText(/Hoje não dá mais para mandar código/)).toBeInTheDocument(); expect(decodeURIComponent(screen.getByRole("link", { name: "Falar no WhatsApp" }).getAttribute("href")!)).toContain("ana@exemplo.com");
    digitar("000000"); expect(await screen.findByText(/Código errado/)).toBeInTheDocument();
    fn = (b) => (b.tirar as string[]).length ? ok({ ok: true }) : ok({ ok: false, erro: "cheio", grupo: "celular", max: 3, faltam: 1, aparelhos: [disp("a"), disp("b", { sistema: "android", navegador: "chrome" }), disp("c", { sistema: "ipad", tipo: "tablet" })] });
    digitar("123456"); expect(await screen.findByRole("heading", { name: "Você já está em 3 celulares ou tablets" })).toHaveFocus();
    expect(screen.getByText(/este mesmo iPhone no Safari/)).toBeInTheDocument();
    const n = invoke.mock.calls.length; fireEvent.click(screen.getByRole("button", { name: /Desconectar e entrar aqui: Android · Chrome/ })); expect(invoke.mock.calls.length).toBe(n);
    fireEvent.click(screen.getByRole("button", { name: /Toque de novo para confirmar: Android/ }));
    expect(await screen.findByText(/dentro:/)).toBeInTheDocument(); expect(invoke.mock.calls.at(-1)![1].body.tirar).toEqual(["b"]);
    expect(new Set(invoke.mock.calls.filter((c) => c[1].body.acao === "entrar").map((c) => c[1].body.chave)).size).toBe(1);
  });
  it("computador emprestado: fechou o navegador ou passou de 12 h, sai antes de mostrar a conta", async () => {
    usar(MAC); tela(); entrarCom(); fireEvent.click(await screen.findByLabelText(/Este computador não é meu/)); digitar("123456"); await screen.findByText(/dentro:/);
    expect(invoke.mock.calls.at(-1)![1].body.aparelho).toMatchObject({ tipo: "computador", temporario: true }); cleanup();
    const r = tela(); expect(await screen.findByText(/dentro:/)).toBeInTheDocument(); r.unmount(); // outra aba, navegador ainda aberto
    document.cookie = "fc-temporario=; path=/; max-age=0";
    tela(); expect(screen.queryByText(/dentro:/)).toBeNull(); expect(await screen.findByLabelText("E-mail")).toBeInTheDocument(); expect(chamou("aparelho_sair")).toHaveLength(1); expect(JSON.stringify({ ...localStorage })).not.toContain("ana@");
  });
});

describe("conferência ao abrir", () => {
  const dentro = (chave = "c".repeat(64)) => { localStorage.setItem(AUTH_KEY, ANA); localStorage.setItem("fc-dispositivo", JSON.stringify({ email: ANA, chave, registrado: true })); };
  it("já conectado: registra sozinho, com a prova de uso antigo; se a resposta se perde, repete com a mesma chave", async () => {
    localStorage.setItem(AUTH_KEY, ANA); localStorage.setItem("fc-uso-sessao", JSON.stringify({ id: "sessaoantiga01", email: ANA })); bd.aparelho_abrir = () => rede;
    const r = tela(); await waitFor(() => expect(chamou("aparelho_abrir")).toHaveLength(1)); expect(screen.getByText(/dentro/)).toBeInTheDocument(); r.unmount();
    bd.aparelho_abrir = () => ok({ exigir: true, status: "ok", confirmado: false, avisos: [] }); tela(); await screen.findByText(/com dispositivos/);
    const [a, b] = chamou("aparelho_abrir"); expect(a._provas).toEqual(["sessaoantiga01"]); expect(a._chave).toMatch(HEX); expect(b._chave).toBe(a._chave);
    expect(chaveDoDispositivo(ANA)).toBe(a._chave); expect(JSON.parse(localStorage.getItem("fc-assinatura-chave")!).chave).toBe(a._chave); // conectado já edita o perfil
  });
  it.each([["codigo", /foi desconectado da sua conta/], ["bloqueado", /foi bloqueado pelo dono da conta/]])("%s: sai, explica e traz o e-mail; sem internet continua dentro", async (status, texto) => {
    dentro(); bd.aparelho_abrir = () => rede; tela(); await waitFor(() => expect(chamou("aparelho_abrir")).toHaveLength(1)); await act(async () => {}); expect(screen.getByText(/dentro/)).toBeInTheDocument();
    bd.aparelho_abrir = () => ok({ exigir: true, status }); act(() => { window.dispatchEvent(new Event(CONFERIR)); });
    expect(await screen.findByText(texto)).toBeInTheDocument(); expect(screen.getByLabelText("E-mail")).toHaveValue(ANA); expect(chaveDoDispositivo()).toBeNull();
    if (status === "bloqueado") { entrarCom(); await screen.findByLabelText("Código de 6 números"); digitar("123456"); await waitFor(() => expect(invoke.mock.calls.at(-1)![1].body).toMatchObject({ anterior: "c".repeat(64) })); }
  });
  it("sem chave nenhuma, fora da transição: pede o código com calma, sem falar em desconectado", async () => {
    localStorage.setItem(AUTH_KEY, ANA); bd.aparelho_abrir = () => ok({ exigir: true, status: "codigo" }); tela(); expect(await screen.findByText(/confirme uma vez que é você/)).toBeInTheDocument();
  });
  it("IA recusada por dispositivo desconectado faz conferir na hora", async () => {
    dentro(); tela(); await waitFor(() => expect(chamou("aparelho_abrir")).toHaveLength(1));
    const Ia = () => { const { callAi } = useAi(); return <button onClick={() => void callAi("nomes", { nome: "Ana" })}>ia</button>; };
    fn = () => ok({ error: "aparelho" }); bd.aparelho_abrir = () => ok({ exigir: true, status: "codigo" }); render(<Ia />); fireEvent.click(screen.getByText("ia"));
    expect(await screen.findByText(/foi desconectado da sua conta/)).toBeInTheDocument(); expect(invoke.mock.calls[0][1].body.aparelho).toBe("c".repeat(64));
  });
});

describe("Meus dispositivos e Foi você?", () => {
  it("grupos com contagem, este primeiro, desconectar em dois toques e a pergunta de quem entrou", async () => {
    localStorage.setItem("fc-dispositivo", JSON.stringify({ email: ANA, chave: "c".repeat(64), registrado: true }));
    const dados = { aparelhos: [disp("eu", { este: true }), disp("pc", { grupo: "computador", tipo: "computador", sistema: "windows", navegador: "chrome", temporario: true })], bloqueados: [disp("x", { bloqueado_em: "2027-01-02T00:00:00Z" })], avisos: [{ id: "v1", em: "2027-01-02T10:00:00Z", aparelho: disp("pc", { sistema: "windows", navegador: "chrome", tipo: "computador" }) }], max: { celular: 3, computador: 2 }, dias_computador: 30 };
    bd.meus_aparelhos = () => ok(dados); bd.aparelho_desconectar = () => ok(1); bd.aparelho_responder = () => { dados.avisos = []; return ok(true); };
    const sair = vi.fn(); render(<MeusDispositivos email={ANA} aoPerderSessao={vi.fn()} aoMudar={vi.fn()} aoSair={sair} />);
    expect(await screen.findByText("Foi você que entrou?")).toBeInTheDocument(); expect(screen.getByText("1 de 3")).toBeInTheDocument(); expect(screen.getByText("1 de 2")).toBeInTheDocument(); expect(screen.getByText("Este dispositivo")).toBeInTheDocument(); expect(screen.getByText(/até 12 horas/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Não fui eu" })); expect(await screen.findByText(/Aquele dispositivo perdeu o acesso/)).toBeInTheDocument(); expect(screen.getByText(/troque a senha do seu e-mail/)).toBeInTheDocument(); expect(chamou("aparelho_responder")[0]).toMatchObject({ _aviso: "v1", _resposta: "nao" });
    fireEvent.click(screen.getByRole("button", { name: /^Desconectar: Windows/ })); expect(chamou("aparelho_desconectar")).toHaveLength(0); fireEvent.click(screen.getByRole("button", { name: /Toque de novo para desconectar: Windows/ }));
    expect(await screen.findByText(/Dispositivo desconectado/)).toBeInTheDocument(); expect(chamou("aparelho_desconectar")).toEqual([{ _chave: "c".repeat(64), _id: "pc" }]);
    fireEvent.click(screen.getByRole("button", { name: /^Desconectar: iPhone/ })); fireEvent.click(screen.getByRole("button", { name: /Toque de novo para desconectar: iPhone/ })); expect(sair).toHaveBeenCalled();
  });
  it("página do link: abrir só mostra; responder é no botão; link ruim não chama o servidor", async () => {
    const tk = "d".repeat(64); bd.aparelho_aviso = (a) => a._resposta ? ok({ status: "respondido", resposta: a._resposta }) : ok({ status: "aberto", em: "2027-01-02T10:00:00Z", email: "a***@exemplo.com", aparelho: disp("z") });
    const pagina = (h: string) => render(<MemoryRouter initialEntries={[`/foi-voce${h}`]}><Routes><Route path="/foi-voce" element={<FoiVocePage />} /></Routes></MemoryRouter>);
    const r = pagina(`#t=${tk}`); expect(await screen.findByRole("heading", { level: 1, name: "Foi você que entrou?" })).toBeInTheDocument(); expect(chamou("aparelho_aviso")).toEqual([{ _token: tk, _resposta: null }]);
    fireEvent.click(screen.getByRole("button", { name: "Não fui eu" })); expect(await screen.findByText(/perdeu o acesso/)).toBeInTheDocument(); expect(chamou("aparelho_aviso")[1]).toEqual({ _token: tk, _resposta: "nao" }); r.unmount();
    pagina("#t=abc"); expect(await screen.findByText(/não vale mais/)).toBeInTheDocument(); expect(chamou("aparelho_aviso")).toHaveLength(2);
  });
});

it("tipo do dispositivo: iPad que se diz Mac é tablet; Mac e Windows com toque, computador; Android em modo computador, celular", () => {
  expect(descrever(MAC, 5)).toEqual({ sistema: "ipad", tipo: "tablet", navegador: "safari" }); expect(descrever(MAC, 0)).toMatchObject({ sistema: "mac", tipo: "computador" }); expect(descrever(IPHONE, 5)).toMatchObject({ sistema: "iphone", tipo: "celular" });
  expect(descrever("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36 Edg/130.0", 10)).toEqual({ sistema: "windows", tipo: "computador", navegador: "edge" });
  expect(descrever("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36", 5)).toMatchObject({ sistema: "android", tipo: "celular" }); expect(descrever("Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0 Safari/537.36", 0)).toMatchObject({ sistema: "linux", tipo: "computador" });
  expect(descrever("Mozilla/5.0 (Linux; Android 14; SM-X200) AppleWebKit/537.36 SamsungBrowser/25.0 Chrome/121.0 Safari/537.36", 5)).toEqual({ sistema: "android", tipo: "tablet", navegador: "samsung" });
});
