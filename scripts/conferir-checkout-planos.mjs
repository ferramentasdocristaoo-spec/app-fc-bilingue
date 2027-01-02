// Confere os links de "Mudar de plano" com o KawaiPay ao vivo, SEM comprar nada (01/01/2027).
//   node scripts/conferir-checkout-planos.mjs            preço, moeda e id de cada plano (rota pública do checkout)
//   node scripts/conferir-checkout-planos.mjs --abrir    também abre cada link no Chrome e confere o plano marcado e o e-mail
// No Chrome só passam leituras (GET) da KawaiPay: pixel, carrinho e pagamento ficam barrados.
import { planosParaMudar } from "../supabase/functions/_shared/email/renovar.ts";

const SKUS = { 10609: "KS10594", 10849: "KS10834", 10850: "KS10835", 10852: "KS10837", 10853: "KS10838", 10854: "KS10839", 10855: "KS10840", 10856: "KS10841", 10857: "KS10842" };
const MESES = { monthly: 1, quarterly: 3, semiannual: 6, yearly: 12 };
const EMAIL = "teste.exemplo@example.com";
const links = []; let erros = 0;
for (const [produto, sku] of Object.entries(SKUS)) {
  const d = await (await fetch(`https://app.kawaipay.com/api/checkout-data?id=${produto}`)).json();
  const { moeda, lista } = planosParaMudar(sku, "x_mensal"); lista.unshift(planosParaMudar(sku, "x_12m").lista[0]); // o mensal só aparece para quem está em outro plano
  if (d.product?.currency && d.product.currency !== moeda) { erros++; console.log(`✗ ${produto}: moeda ${d.product.currency}, no app ${moeda}`); }
  for (const o of lista) {
    const id = new URL(o.url).searchParams.get("price");
    const vivo = (d.prices ?? []).find((p) => p.active !== false && MESES[p.interval] === o.meses);
    const ok = vivo?.id === id && Number(vivo.amount) === o.valor && o.url.includes(`/checkout/${produto}?`);
    if (!ok) erros++;
    console.log(`${ok ? "✓" : "✗"} ${produto} ${o.meses} meses: app ${o.valor} ${moeda}, checkout ${vivo?.amount ?? "sem plano"}${vivo?.id === id ? "" : " (id diferente)"}`);
    links.push({ produto, ...o });
  }
}
if (process.argv.includes("--abrir")) {
  const { chromium } = await import("playwright");
  const b = await chromium.launch({ channel: "chrome", headless: true });
  for (const l of links) {
    const ctx = await b.newContext({ viewport: { width: 390, height: 844 } });
    const barrados = new Set();
    await ctx.route("**/*", (r) => {
      const q = r.request(), h = new URL(q.url()).hostname;
      if (q.method() === "GET" && (h === "app.kawaipay.com" || h.endsWith(".supabase.co"))) return r.continue();
      barrados.add(`${q.method()} ${h}`); return r.abort();
    });
    const p = await ctx.newPage(); const u = new URL(l.url); u.searchParams.set("email", EMAIL);
    await p.goto(u.toString(), { waitUntil: "domcontentloaded" }); await p.waitForTimeout(3500);
    const r = await p.evaluate(() => ({ texto: document.body.innerText, emails: [...document.querySelectorAll("input")].map((i) => i.value) }));
    if (process.env.PRINTS) await p.screenshot({ path: `${process.env.PRINTS}/ck-${l.produto}-${l.meses}.png`, fullPage: true });
    const num = l.valor.toFixed(2), temPreco = [num, num.replace(".", ",")].some((n) => r.texto.includes(n)) || r.texto.includes(String(l.valor)), temEmail = r.emails.includes(EMAIL);
    if (!temPreco || !temEmail) erros++;
    console.log(`${temPreco && temEmail ? "✓" : "✗"} abriu ${l.produto} ${l.meses} meses · valor ${temPreco ? "na tela" : "NÃO achado"} · e-mail ${temEmail ? "preenchido" : "NÃO preenchido"} · barrados: ${[...barrados].join(", ")}`);
    await ctx.close();
  }
  await b.close();
}
console.log(erros ? `\n${erros} divergência(s).` : "\nTudo bate.");
process.exit(erros ? 1 : 0);
