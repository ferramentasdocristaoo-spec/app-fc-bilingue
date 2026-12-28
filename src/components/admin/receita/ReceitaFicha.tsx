import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { Vazio } from "../admin-ui";
import { FichaCliente } from "./FichaCliente";
import type { Creds } from "./receita-dados";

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
        ? <FichaCliente key={aberto} creds={creds} email={aberto} onUnauthorized={onUnauthorized} />
        : <div className="adm-card"><Vazio titulo="Escolha uma pessoa" texto="Digite o e-mail acima ou toque no nome de alguém em Faturas, Mensalidades, Inadimplentes, Uso ou Assinantes." /></div>}
    </div>
  );
}
