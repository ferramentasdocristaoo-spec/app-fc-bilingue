import { SectionHead, Vazio } from "../admin-ui";
import { SUBS, SubNav, type SubReceita } from "./ReceitaComum";
import type { Creds } from "./receita-dados";
import { ClientesView, FaturasView, UsoView } from "./ReceitaListas";
import { FinanceiroView } from "./FinanceiroView";
import { GastosView } from "./GastosView";
import { FichaView } from "./ReceitaFicha";
import "./Receita.css";
import "./Financeiro.css";

interface Props {
  creds: Creds;
  sub: SubReceita;
  onIr: (s: SubReceita) => void;
  onUnauthorized: () => void;
  clienteEmail: string;
  abrirCliente: (email: string) => void;
  /** Entrou pela conta de admin do app (sessão conferida no servidor). O login antigo por senha não abre a Receita. */
  sessao: boolean;
}

/** Financeiro do Admin (Receita de 27/12/2026, refeita em 29/12/2026, Jafé). Resposta antes do detalhe; número grande; linguagem simples. */
const ReceitaSection = (p: Props) => {
  const info = SUBS.find((s) => s.id === p.sub)!;
  const comum = { creds: p.creds, onUnauthorized: p.onUnauthorized, abrirCliente: p.abrirCliente };
  if (!p.sessao) {
    return (
      <div className="adm-rc">
        <SectionHead eyebrow="Financeiro" title="Financeiro" />
        <div className="adm-card"><Vazio titulo="Entre pela conta de admin do app" texto="O Financeiro mostra nomes, telefones e valores dos clientes, por isso só abre quando você entra no app com a sua conta de admin (não com a senha antiga do painel). Abra o app, entre com a sua conta e toque em Admin." /></div>
      </div>
    );
  }
  return (
    <div className="adm-rc">
      <SubNav atual={p.sub} onIr={p.onIr} />
      {p.sub !== "receita" && <SectionHead eyebrow="Financeiro" title={info.titulo} lede={info.lede} />}
      {p.sub === "receita" && <FinanceiroView {...comum} onIr={p.onIr} />}
      {p.sub === "receita-faturas" && <FaturasView {...comum} />}
      {(p.sub === "receita-clientes" || p.sub === "receita-mensalidades" || p.sub === "receita-inadimplentes") && <ClientesView {...comum} devendo={p.sub === "receita-inadimplentes"} onIr={p.onIr} />}
      {p.sub === "receita-gastos" && <GastosView {...comum} />}
      {p.sub === "receita-uso" && <UsoView {...comum} />}
      {p.sub === "receita-cliente" && <FichaView {...comum} email={p.clienteEmail} />}
    </div>
  );
};

export default ReceitaSection;
