/** Os 6 números: o celular sugere o código que chegou (one-time-code) e colar "Seu código é 123 456" funciona. */
export const soCodigo = (texto: string) => texto.replace(/\D/g, "").slice(0, 6);

export function CampoCodigo({ id, valor, aoMudar, erroId, focar }: { id: string; valor: string; aoMudar: (v: string) => void; erroId?: string; focar?: boolean }) {
  return (
    <input id={id} name="codigo" className="massin-codigo" type="text" inputMode="numeric" autoComplete="one-time-code" autoFocus={focar} value={valor} aria-describedby={erroId} aria-invalid={!!erroId}
      onChange={(e) => aoMudar(soCodigo(e.target.value))}
      onPaste={(e) => {
        const texto = e.clipboardData.getData("text");
        const c = /(?<!\d)\d{3}[\s-]?\d{3}(?!\d)/.exec(texto)?.[0];
        if (c) { e.preventDefault(); aoMudar(soCodigo(c)); }
      }} />
  );
}
