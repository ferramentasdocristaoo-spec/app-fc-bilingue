import { lazy, Suspense, useEffect, useState } from "react";
import { Search } from "lucide-react";
import { Esqueleto, Vazio } from "../admin-ui";
import type { Creds } from "./receita-dados";

const FichaCliente = lazy(() => import("./FichaCliente").then((m) => ({ default: m.FichaCliente })));

/**
 * Sub-opção "Ficha do cliente": busca por e-mail e mostra a ficha completa aqui mesmo.
 * (Tocar no nome em qualquer lista abre a mesma ficha em tela cheia, com "Voltar para a lista".)
 */
export function FichaView({ creds, onUnauthorized, email }: { creds: Creds; onUnauthorized: () => void; abrirCliente: (e: string) => void; email: string }) {
  const [busca, setBusca] = useState(email);
  const [aberto, setAberto] = useState(email);
  useEffect(() => { setBusca(email); setAberto(email); }, [email]);

  return (
    <div>
      <form className="adm-rc-linha" onSubmit={(e) => { e.preventDefault(); const v = busca.trim().toLowerCase(); if (v.includes("@")) setAberto(v); }}>
        <label className="adm-rc-busca"><Search aria-hidden="true" /><span className="sr-only">E-mail do cliente</span>
          <input type="email" inputMode="email" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="E-mail do cliente" autoComplete="off" />
        </label>
        <button type="submit" className="adm-btn adm-rc-btn">Abrir ficha</button>
      </form>
      {aberto
        ? <Suspense fallback={<div className="adm-card"><Esqueleto linhas={8} label="Abrindo a ficha" /></div>}><FichaCliente key={aberto} creds={creds} email={aberto} onUnauthorized={onUnauthorized} /></Suspense>
        : <div className="adm-card"><Vazio titulo="Escolha uma pessoa" texto="Digite o e-mail acima ou toque no nome de alguém em Faturas, Mensalidades, Inadimplentes, Uso ou Assinantes." /></div>}
    </div>
  );
}
