// Importa as vendas antigas do FC (exportadas da KawaiPay) para o setor Receita. 27/12/2026, Jafé.
//
// SIMULA POR PADRÃO: mostra quantas entrariam, quantas já existem (o webhook já gravou) e quantas foram puladas,
// sem gravar nada. Só grava com --aplicar. Pode rodar de novo: nada é somado duas vezes (mesma chave do webhook).
//
// Uso (na pasta do projeto; a chave de serviço vem do ambiente e NUNCA é mostrada nem fica no histórico do terminal):
//   export SUPABASE_URL=https://rwyyggtsjbwnwzsnlkgy.supabase.co
//   read -s SUPABASE_SERVICE_ROLE_KEY && export SUPABASE_SERVICE_ROLE_KEY   # cola a chave (não aparece)
//   npx vite-node --script scripts/receita-importar.ts vendas.json            # simulação
//   npx vite-node --script scripts/receita-importar.ts vendas.json --aplicar  # grava
//   unset SUPABASE_SERVICE_ROLE_KEY; rm vendas.json                      # o arquivo tem e-mails e telefones
//
// vendas.json: lista de vendas no formato do kawaipay_listar_vendas (ou { "data": [...] }, ou várias páginas
// [{ data: [...] }, …]). Só produtos do FC (10609–10612, 10849–10857, 10889–10896).
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { lancamentosDaVenda, type Lancamento } from "../supabase/functions/purchase-webhook/receita";

export function vendasDoArquivo(json: unknown): unknown[] {
  if (Array.isArray(json)) return json.flatMap((x) => (x && typeof x === "object" && Array.isArray((x as { data?: unknown[] }).data) ? (x as { data: unknown[] }).data : [x]));
  if (json && typeof json === "object" && Array.isArray((json as { data?: unknown[] }).data)) return (json as { data: unknown[] }).data;
  return [];
}

/** Lançamentos do arquivo, sem repetir o mesmo pedido + classe (páginas exportadas que se sobrepõem). */
const SKUS_IDIOMA = new Set(["KS10875", "KS10876", "KS10877", "KS10878", "KS10879", "KS10880", "KS10881"]);

export function lancamentosDoArquivo(json: unknown): { lancamentos: Lancamento[]; descartadas: number; repetidasNoArquivo: number; renovacoesEstimadas: number } {
  const vistos = new Set<string>();
  const lancamentos: Lancamento[] = [];
  let descartadas = 0;
  let repetidasNoArquivo = 0;
  for (const v of vendasDoArquivo(json)) {
    const ls = lancamentosDaVenda(v);
    if (!ls.length) { descartadas++; continue; }
    for (const l of ls) {
      const chave = `${l.classe}:${l.pedido ?? l.email + l.ocorreu_em}`;
      if (vistos.has(chave)) { repetidasNoArquivo++; continue; }
      vistos.add(chave);
      lancamentos.push(l);
    }
  }
  // Pagamentos antes das devoluções e na ordem do tempo (a renovação acha a 1ª compra; a devolução acha o pagamento).
  lancamentos.sort((a, b) => (a.ocorreu_em ?? "").localeCompare(b.ocorreu_em ?? "") || (a.classe === "pago" ? -1 : 1));
  // O relatório não diz se é renovação: estimamos. Pagamento de assinatura (não idioma) com pagamento anterior do
  // mesmo e-mail e do mesmo produto conta como renovação.
  const jaPagou = new Set<string>();
  let renovacoesEstimadas = 0;
  for (const l of lancamentos) {
    if (l.classe !== "pago" || !l.produto_sku || SKUS_IDIOMA.has(l.produto_sku)) continue;
    const k = `${l.email}|${l.produto_sku}`;
    if (jaPagou.has(k) && !l.renovacao) { l.renovacao = true; renovacoesEstimadas++; }
    jaPagou.add(k);
  }
  return { lancamentos, descartadas, repetidasNoArquivo, renovacoesEstimadas };
}

async function main() {
  const args = process.argv.slice(2).filter((a) => a !== "--");
  const arquivo = args.find((a) => !a.startsWith("--"));
  const aplicar = args.includes("--aplicar");
  if (!arquivo) { console.error("Uso: npx vite-node --script scripts/receita-importar.ts vendas.json [--aplicar]"); process.exit(2); }
  const url = process.env.SUPABASE_URL;
  const chave = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !chave) { console.error("Faltam SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY no ambiente."); process.exit(2); }

  const { lancamentos, descartadas, repetidasNoArquivo, renovacoesEstimadas } = lancamentosDoArquivo(JSON.parse(readFileSync(arquivo, "utf8")));
  const supa = createClient(url, chave, { auth: { persistSession: false } });
  const conta: Record<string, number> = {};
  const porMoeda: Record<string, number> = {};
  let erros = 0;
  for (const l of lancamentos) {
    const { data, error } = await supa.rpc("receita_registrar", { _l: l, _simular: !aplicar });
    if (error) { erros++; if (erros <= 5) console.error(`Erro (${error.code ?? ""}): ${error.message}`); continue; }
    const r = (data as { resultado?: string })?.resultado ?? "?";
    conta[r] = (conta[r] ?? 0) + 1;
    if (r === "novo" && l.classe === "pago" && l.valor) porMoeda[l.moeda ?? "sem moeda"] = (porMoeda[l.moeda ?? "sem moeda"] ?? 0) + l.valor;
  }
  console.log(aplicar ? "IMPORTAÇÃO GRAVADA" : "SIMULAÇÃO (nada foi gravado; para gravar, rode de novo com --aplicar)");
  console.log(`Lançamentos lidos: ${lancamentos.length} · vendas descartadas (sem e-mail/status ou fora do FC): ${descartadas} · repetidos no arquivo: ${repetidasNoArquivo}`);
  console.log(`Renovações ESTIMADAS (o relatório não diz; mesma pessoa e produto já pagos antes): ${renovacoesEstimadas}`);
  console.log(`Novos: ${conta.novo ?? 0} · atualizam uma cobrança: ${conta.atualizado ?? 0} · já gravados pelo webhook: ${conta.repetido ?? 0} · parecidos (pulados): ${conta.parecido ?? 0} · ignorados: ${conta.ignorado ?? 0} · erros: ${erros}`);
  for (const [m, v] of Object.entries(porMoeda)) console.log(`Recebido novo (bruto) em ${m}: ${v.toFixed(2)}`);
  if (erros) process.exit(1);
}

// Só roda pela linha de comando (e não quando o teste importa o arquivo). O vite-node sem --script NÃO põe o nome do
// arquivo no argv: em 27/12/2026 isso fez a importação sair calada, sem gravar. Por isso o aviso e o código de erro.
if (process.argv[1]?.includes("receita-importar")) main().catch((e) => { console.error("Falhou:", e instanceof Error ? e.message : e); process.exit(1); });
else if (!process.env.VITEST) { console.error("Rode com: npx vite-node --script scripts/receita-importar.ts vendas.json [--aplicar]"); process.exit(2); }
