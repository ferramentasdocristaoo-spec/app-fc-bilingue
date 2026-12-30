import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { procurarEAtualizar, VERSAO } from "@/lib/atualizacao";

const quando = () => new Date(VERSAO.em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

/** Versão instalada neste aparelho + "Atualizar agora". `classe` = estilo do botão (lateral ou folha "Mais"). */
export const VersaoApp = ({ classe, classeTexto }: { classe: string; classeTexto: string }) => {
  const [procurando, setProcurando] = useState(false);
  const atualizar = async () => {
    setProcurando(true);
    const r = await procurarEAtualizar();
    if (r === "atualizando") return; // a página vai recarregar
    setProcurando(false);
    if (r === "em-dia") toast.success("Você já está na versão mais nova."); else toast.error("Sem internet para procurar a versão nova.");
  };
  return (
    <>
      <button type="button" className={classe} onClick={() => void atualizar()} disabled={procurando}>
        <RefreshCw aria-hidden="true" className={procurando ? "animate-spin" : undefined} />{procurando ? "Procurando versão nova…" : "Atualizar agora"}
      </button>
      <p className={classeTexto}>Versão instalada: {quando()} ({VERSAO.id.split("-")[0]})</p>
    </>
  );
};
