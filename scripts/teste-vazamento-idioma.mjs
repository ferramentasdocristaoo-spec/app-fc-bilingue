// Abre todas as telas em fr/en/es/it/de (Supabase simulado) e aponta texto em português na tela.
// Uso: vite preview na porta 3195 e  node scripts/teste-vazamento-idioma.mjs [http://localhost:3195]
import { chromium, devices } from "playwright";
const BASE = process.argv[2] || "http://localhost:3195";
const ROTAS = ["/", "/oficina", "/esbocos", "/raio-x", "/devocional", "/nomes", "/garimpo", "/mural", "/voz-de-deus", "/pulpito", "/biblia", "/jornada", "/jornada/fontes",
  ...["old-testament/genesis", "old-testament/exodus", "old-testament/psalms", "new-testament/matthew", "new-testament/romans", "old-testament/leviticus", "old-testament/isaiah", "new-testament/john", "new-testament/revelation"].flatMap((l) => [`/jornada/${l}`, `/jornada/${l}/capitulos/1`]), "/livraria"];
// Só palavras que não existem nas outras línguas.
const PT = /[^\s]*(?:ção|ções|ães|ãos?|õe[s]?)(?![a-zà-ÿ])|(?<![a-zà-ÿ])(?:não|você|vocês|também|até|são|versículos?|capítulos|com o|do seu|da sua|em português|aplicativo|escolha|esboços?|orações|bíblicos?)(?![a-zà-ÿ])/gi;
const ES_OK = /^(capítulos|versículos?|bíblicos?|com o)$/i;
const b = await chromium.launch({ channel: "chrome" }); let achados = 0;
for (const lang of ["fr", "en", "es", "it", "de"]) {
  const ctx = await b.newContext({ ...devices["iPhone 14"] });
  await ctx.addInitScript((l) => { for (const [k, v] of Object.entries({ "fc-sermon-auth-email": "cliente@teste.fc", "fc-idioma-manual": l, i18nextLng: l, "fc-push-convite": JSON.stringify({ adiado: 99, vezes: 99 }) })) localStorage.setItem(k, v); }, lang);
  const p = await ctx.newPage();
  await p.route(/\.supabase\.co\//, (r) => { const u = r.request().url(); const j = (x) => r.fulfill({ status: 200, contentType: "application/json", headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, body: JSON.stringify(x) });
    if (/app_access_info/.test(u)) return j({ status: "ok", plan: "intl_anual", idiomas_liberados: true }); if (/app_access_status/.test(u)) return j("ok"); if (/session_admin/.test(u)) return j(null); return j(/functions\/v1/.test(u) ? {} : []); });
  let telas = 0;
  for (const r of ROTAS) {
    await p.goto(BASE + r, { waitUntil: "load" }); await p.waitForTimeout(450);
    const { t, h } = await p.evaluate(() => ({ t: document.body.innerText + "\n" + [...document.querySelectorAll("[aria-label],[placeholder],[alt],[title]")].map((e) => ["aria-label", "placeholder", "alt", "title"].map((a) => e.getAttribute(a) || "").join(" ")).join("\n"), h: document.documentElement.lang }));
    if (h !== lang) console.log(`!! ${lang} ${r}: html lang=${h}`);
    if (t.length > 300) telas++;
    const linhas = [...new Set(t.split("\n").filter((l) => [...l.matchAll(PT)].some((m) => !(lang === "es" && ES_OK.test(m[0])))).map((l) => l.trim().slice(0, 130)))];
    if (linhas.length) { achados += linhas.length; console.log(`${lang} ${r}: ${linhas.length}\n   ${linhas.slice(0, 5).join("\n   ")}`); }
  }
  console.log(`-- ${lang}: ${telas} telas com conteúdo`); await ctx.close();
}
await b.close(); console.log("achados:", achados); process.exit(achados ? 1 : 0);
