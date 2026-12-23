import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import "@/i18n";
import i18n from "i18next";
import { AppTour } from "@/components/AppTour";
import { AuthProvider } from "@/hooks/use-auth";
import { FontSizeProvider } from "@/hooks/use-font-size";
import { abrirTour, marcarTourVisto, passosDoTour, tourVisto } from "@/lib/tour";
import ptBR from "@/i18n/locales/pt-BR/translation.json";
import ptPT from "@/i18n/locales/pt-PT/translation.json";
import en from "@/i18n/locales/en/translation.json";
import es from "@/i18n/locales/es/translation.json";
import fr from "@/i18n/locales/fr/translation.json";
import it_ from "@/i18n/locales/it/translation.json";
import de from "@/i18n/locales/de/translation.json";

vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn(), from: vi.fn(), auth: { getSession: vi.fn(), onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe() {} } } })), signOut: vi.fn() } } }));

const EMAIL = "maria.souza@exemplo.com";

const Onde = () => <p data-testid="rota">{useLocation().pathname}</p>;
const mount = (path = "/") => render(
  <MemoryRouter initialEntries={[path]}>
    <FontSizeProvider><AuthProvider>
      <Routes><Route path="*" element={<><Onde /><AppTour /></>} /></Routes>
    </AuthProvider></FontSizeProvider>
  </MemoryRouter>,
);

describe("passo a passo: armazenamento e passos", () => {
  beforeEach(() => localStorage.clear());

  it("guarda por e-mail (sem diferenciar maiúsculas) e não vaza para outra conta", () => {
    expect(tourVisto(EMAIL)).toBe(false);
    marcarTourVisto("Maria.Souza@Exemplo.com", "pulou");
    expect(tourVisto(EMAIL)).toBe(true);
    expect(tourVisto("outra@exemplo.com")).toBe(false);
    expect(JSON.parse(localStorage.getItem(`fc-tour-v1:${EMAIL}`) || "{}").como).toBe("pulou");
  });

  it("7 passos sem o app instalado, 6 com ele; celular aponta para a barra de baixo e computador para o Dock", () => {
    const cel = passosDoTour("celular", "ios", false);
    expect(cel.map((p) => p.id)).toEqual(["etapas", "oficina", "raio-x", "biblia", "jornada", "menu", "instalar"]);
    expect(cel[1].alvos[0]).toContain(".bnav");
    expect(cel[6].texto).toBe("tour.instalar.textoIos");
    const pc = passosDoTour("computador", "outro", false);
    expect(pc[1].alvos[0]).toContain(".dock");
    expect(pc[5].titulo).toBe("dock.settings");
    expect(pc[6].alvos).toEqual([]); // no computador, o cartão de instalar fica no centro
    expect(passosDoTour("celular", "android", true)).toHaveLength(6);
  });

  it("todos os textos do passo a passo existem nos 7 idiomas, com as mesmas variáveis", () => {
    const vars = (s: string) => (s.match(/{{\w+}}/g) ?? []).sort().join(",");
    const flat = (o: Record<string, unknown>, pre = ""): Record<string, string> =>
      Object.entries(o).reduce((acc, [k, v]) => (typeof v === "string" ? { ...acc, [pre + k]: v } : { ...acc, ...flat(v as Record<string, unknown>, `${pre}${k}.`) }), {});
    const base = flat(ptBR.tour);
    expect(Object.keys(base).length).toBeGreaterThanOrEqual(20);
    for (const [lang, file] of Object.entries({ ptPT, en, es, fr, it_, de })) {
      const outro = flat((file as typeof ptBR).tour);
      expect(Object.keys(outro).sort(), lang).toEqual(Object.keys(base).sort());
      for (const k of Object.keys(base)) {
        expect(outro[k].trim().length, `${lang} ${k}`).toBeGreaterThan(0);
        expect(vars(outro[k]), `${lang} ${k}`).toBe(vars(base[k]));
      }
    }
  });
});

describe("passo a passo na tela", () => {
  beforeEach(async () => {
    localStorage.clear();
    localStorage.setItem("fc-sermon-auth-email", EMAIL);
    await i18n.changeLanguage("pt-BR");
  });

  it("abre sozinho no 1º acesso, anda com Próximo/Voltar e termina marcando como visto", async () => {
    mount("/");
    const dialog = await screen.findByRole("dialog", {}, { timeout: 2000 });
    expect(dialog).toHaveTextContent("Passo 1 de");
    expect(dialog).toHaveTextContent("Sua semana em 3 etapas");
    expect(dialog).toHaveTextContent("1) Preparação, 2) Estudo e biblioteca e 3) Vida e comunidade");
    expect(screen.queryByRole("button", { name: "Voltar" })).toBeNull();
    expect(screen.getByRole("button", { name: "Próximo" })).toHaveFocus();

    fireEvent.click(screen.getByRole("button", { name: "Próximo" }));
    expect(dialog).toHaveTextContent("Oficina de Sermões");
    fireEvent.click(screen.getByRole("button", { name: "Voltar" }));
    expect(dialog).toHaveTextContent("Sua semana em 3 etapas");

    const total = Number(/de (\d+)/.exec(dialog.textContent ?? "")?.[1]);
    for (let n = 1; n < total; n++) fireEvent.click(screen.getByRole("button", { name: "Próximo" }));
    expect(dialog).toHaveTextContent("Como usar o app"); // dica de onde reabrir, no último passo
    expect(dialog).toHaveTextContent("No computador, a opção fica em Ajustes"); // jsdom = tela de 1024 px → computador
    fireEvent.click(screen.getByRole("button", { name: "Começar" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(tourVisto(EMAIL)).toBe(true);
  });

  it("Pular e Escape fecham e não abre de novo para quem já viu", async () => {
    const { unmount } = mount("/");
    await screen.findByRole("dialog", {}, { timeout: 2000 });
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(tourVisto(EMAIL)).toBe(true);
    unmount();

    mount("/");
    await new Promise((r) => setTimeout(r, 900));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("não abre sozinho fora da Início; o Menu (abrirTour) leva à Início e abre", async () => {
    mount("/biblia");
    await new Promise((r) => setTimeout(r, 900));
    expect(screen.queryByRole("dialog")).toBeNull();
    act(() => abrirTour());
    const dialog = await screen.findByRole("dialog");
    expect(screen.getByTestId("rota")).toHaveTextContent(/^\/$/);
    fireEvent.click(screen.getByRole("button", { name: "Pular" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(dialog.isConnected).toBe(false);
  });
});
