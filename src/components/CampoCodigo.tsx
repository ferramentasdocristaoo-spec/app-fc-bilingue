import { useState } from "react";

/** Os 6 números: o celular sugere o código que chegou (one-time-code) e colar "Seu código é 123 456" funciona. */
export const soCodigo = (texto: string) => texto.replace(/\D/g, "").slice(0, 6);

/**
 * Um quadradinho por número (dono, 01/01/2027). Por baixo é UM campo só, transparente, por cima dos quadrados: com seis
 * campos separados, a sugestão do celular, o colar e o leitor de tela falham.
 */
export function CampoCodigo({ id, valor, aoMudar, erroId, focar }: { id: string; valor: string; aoMudar: (v: string) => void; erroId?: string; focar?: boolean }) {
  const [foco, setFoco] = useState(false);
  const vez = Math.min(valor.length, 5);
  return (
    <div className={`campo-codigo${erroId ? " is-erro" : ""}`}>
      <input id={id} name="codigo" type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus={focar} value={valor} aria-describedby={erroId} aria-invalid={!!erroId}
        onFocus={() => setFoco(true)} onBlur={() => setFoco(false)}
        // O cursor fica sempre no fim: apagar tira o último número e digitar preenche o próximo quadrado.
        onSelect={(e) => { const c = e.currentTarget; if (c.selectionStart === c.selectionEnd && c.selectionStart !== c.value.length) c.setSelectionRange(c.value.length, c.value.length); }}
        onChange={(e) => aoMudar(soCodigo(e.target.value))}
        onPaste={(e) => {
          const texto = e.clipboardData.getData("text");
          const c = /(?<!\d)\d{3}[\s-]?\d{3}(?!\d)/.exec(texto)?.[0];
          if (c) { e.preventDefault(); aoMudar(soCodigo(c)); }
        }} />
      {Array.from({ length: 6 }, (_, i) => <span key={i} aria-hidden="true" className={foco && i === vez ? "is-vez" : undefined}>{valor[i] ?? ""}</span>)}
    </div>
  );
}
