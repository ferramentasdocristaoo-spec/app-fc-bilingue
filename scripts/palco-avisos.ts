// Gera a prévia dos e-mails de assinatura e dos avisos de exclusão (7 idiomas) para o palco do Jarvis.
// Uso: npx vite-node scripts/palco-avisos.ts -- <pasta de saída>
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { IDIOMAS_EMAIL, montarEmail, NOME_IDIOMA_EMAIL, NOME_MODELO, padrao, type ModeloAuto } from "../supabase/functions/_shared/email/modelos";
import { exemploDados } from "../src/components/admin/email-exemplo";

const saida = process.argv[process.argv.length - 1];
const modelos: { m: ModeloAuto; nota: string }[] = [
  { m: "aviso_exclusao_15", nota: "Dia 15 depois de vencer, sem renovar. DESLIGADO até o dono confirmar." },
  { m: "aviso_exclusao_7", nota: "Dia 23 depois de vencer. DESLIGADO até o dono confirmar." },
  { m: "aviso_exclusao_1", nota: "Dia 29 depois de vencer (a conta é apagada no dia 30). DESLIGADO até o dono confirmar." },
  { m: "renovacao", nota: "Renovação paga (já ligado): agora com plano, valor pago, data do pagamento e validade." },
  { m: "suspensa", nota: "assinatura_suspensa: acesso pausado, nada apagado. Liga ao publicar." },
  { m: "reativada", nota: "assinatura_reativada: pagamento recebido, acesso voltou. Liga ao publicar." },
  { m: "atrasada", nota: "assinatura_atrasada: modelo pronto, DESLIGADO (a cobrança da KawaiPay já avisa)." },
];
const BANDEIRA: Record<string, string> = { "pt-BR": "🇧🇷", en: "🇺🇸", es: "🇪🇸", fr: "🇫🇷", de: "🇩🇪", it: "🇮🇹", "pt-PT": "🇵🇹" };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const blocos: string[] = [];
for (const { m, nota } of modelos) for (const l of IDIOMAS_EMAIL) {
  const e = montarEmail({ ...padrao(m, l), ...exemploDados(m, l) }, l, { nome: "Maria", email: "maria@exemplo.com" });
  blocos.push(`<section class="e" data-m="${m}" data-l="${l}"><p class="nota">${esc(nota)}</p><p class="as">Assunto: <b>${esc(e.assunto)}</b></p><iframe title="${esc(NOME_MODELO[m])} ${l}" srcdoc="${esc(e.html)}"></iframe></section>`);
}

const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>FC · avisos de exclusão e e-mails da assinatura</title>
<style>body{margin:0;background:#efe9dc;font-family:system-ui}.bar{position:sticky;top:0;background:#0e1c2e;padding:8px;display:flex;flex-wrap:wrap;gap:6px;justify-content:center;z-index:2}
button{font:600 14px system-ui;border:0;border-radius:999px;padding:8px 12px;background:#16283f;color:#f3ead2;cursor:pointer}button.on{background:#e2c26a;color:#0e1c2e}
.e{display:none;padding:12px 8px 30px;max-width:640px;margin:0 auto}.e.on{display:block}.as,.nota{text-align:center;color:#6b5a3a;font-size:14px;margin:0 0 8px}.nota{color:#0e1c2e;font-weight:600}
iframe{width:100%;height:1100px;border:0;border-radius:14px;background:#f3ecdf}</style>
<div class="bar">${modelos.map(({ m }) => `<button data-bm="${m}">${esc(NOME_MODELO[m])}</button>`).join("")}</div>
<div class="bar" style="top:46px">${IDIOMAS_EMAIL.map((l) => `<button data-bl="${l}">${BANDEIRA[l]} ${esc(NOME_IDIOMA_EMAIL[l])}</button>`).join("")}</div>
${blocos.join("\n")}
<script>let m="aviso_exclusao_15",l="pt-BR";function v(){document.querySelectorAll(".e").forEach(e=>e.classList.toggle("on",e.dataset.m===m&&e.dataset.l===l));document.querySelectorAll("[data-bm]").forEach(b=>b.classList.toggle("on",b.dataset.bm===m));document.querySelectorAll("[data-bl]").forEach(b=>b.classList.toggle("on",b.dataset.bl===l))}
document.querySelectorAll("[data-bm]").forEach(b=>b.onclick=()=>{m=b.dataset.bm;v()});document.querySelectorAll("[data-bl]").forEach(b=>b.onclick=()=>{l=b.dataset.bl;v()});v()</script></html>`;

mkdirSync(saida, { recursive: true });
writeFileSync(join(saida, "index.html"), html);
console.log(`ok: ${blocos.length} e-mails em ${join(saida, "index.html")}`);
