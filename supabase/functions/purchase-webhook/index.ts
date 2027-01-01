import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { aplicarPlanos, autorizarAviso, chaveDoEvento, decidirSuspensao, idiomasDaCompra, lerCompra, planosComPeriodo, type CompraLida, type CompraDeIdiomas, type EstadoAcesso, type PlanoSku, fimDoDiaBrasilia } from "./parse.ts";
import { emailDaVenda, type EstadoGravado } from "./email-venda.ts";
import { lerConfig } from "../_shared/email/fila.ts";
import { mascararEmail } from "../_shared/email/status.ts";
import { lancamentoDoAviso } from "./receita.ts";

// Webhook de compra do FC bilíngue (KawaiPay; formatos antigos continuam aceitos).
// Regras (14/11/2026, período do evento em 22/12/2026):
// - compra_aprovada / assinatura_renovada liberam e estendem a validade a partir da validade atual,
//   pelo período que a KawaiPay manda no evento (billing_interval); sem período, vale o months do sku_plans.
// - assinatura_cancelada / assinatura_atrasada: acesso fica até o fim do período já pago (só registra o status).
// - troca de plano (30/12/2026): cancelamento, atraso ou suspensão da assinatura ANTIGA de quem tem outra viva não
//   marca, não trava e não manda e-mail (motivo "troca_de_plano" ou, sem ele, comparando o id da assinatura).
// - reembolso / chargeback bloqueiam. O resto responde 200 "ignored". Nunca 404: a KawaiPay pausa a fila.
// - Mesmo aviso repetido (chave evento:pedido:e-mail em purchase_webhook_eventos) não aplica de novo.
// SKU desconhecido não libera nada (a mesma loja vende os e-books da Livraria).
// E-mail da venda (23/12/2026): depois de gravar o acesso, põe na fila o e-mail de acesso/renovação/
// cancelamento (Resend) e tenta mandar em segundo plano. Falha no e-mail nunca muda a resposta nem o acesso.
// Idiomas avulsos (24/12/2026): SKU com sku_plans.idiomas (order bump de pagamento único, junto da assinatura
// ou sozinho) soma os idiomas em approved_emails.idiomas_extras sem mexer no plano nem na validade; reembolso/
// chargeback desse produto tira só os idiomas dele. Ficam enquanto a conta existir (a limpeza apaga junto).
// Autenticidade (22/12/2026): com o secret KAWAIPAY_WEBHOOK_TOKEN definido, só aceita aviso com
// `Authorization: Bearer <token>` (o token cadastrado no webhook da KawaiPay); sem ele, 401.

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  if (req.method !== "POST") return json({ error: "Método não permitido" }, 405);

  // Nunca loga o token: só se veio e o tamanho, para conferir a configuração.
  const authHeader = req.headers.get("authorization");
  const aut = autorizarAviso(authHeader, Deno.env.get("KAWAIPAY_WEBHOOK_TOKEN"));
  if (!aut.ok) {
    console.warn(`Aviso recusado (${aut.motivo}): Authorization ${authHeader ? `com ${authHeader.length} caracteres` : "ausente"}`);
    return json({ error: "Não autorizado" }, 401);
  }
  if (aut.modo === "sem_token") {
    console.warn(`KAWAIPAY_WEBHOOK_TOKEN não definido: aviso aceito sem verificar a origem (Authorization ${authHeader ? `com ${authHeader.length} caracteres` : "ausente"}).`);
  }

  try {
    let raw: unknown = null;
    try { raw = await req.json(); } catch { return json({ ignored: true, reason: "payload_invalido" }); }

    const compra = lerCompra(raw);
    // Setor Receita (27/12/2026): registra a cobrança em segundo plano (inclusive eventos que o acesso ignora, como
    // compra_recusada e pix_gerado). Nunca muda a resposta, o acesso nem o e-mail; qualquer falha só vai ao log.
    agendarReceita(raw);
    console.log(`Evento: ${compra.evento || "(sem evento)"} | ação: ${compra.acao} | e-mail: ${mascararEmail(compra.email)} | itens: ${compra.itens.length} | período: ${compra.periodo.meses ?? "?"}m até ${compra.periodo.validoAte ?? "?"}`);

    if (compra.acao === "ignorar") return json({ ignored: true, event: compra.evento || null });
    if (!compra.email || !compra.email.includes("@")) return json({ ignored: true, reason: "email_ausente", event: compra.evento || null });
    const email = compra.email;

    const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    const candidatos = [...new Set(compra.itens.flatMap((i) => i.candidatos))];
    let planos: PlanoSku[] = [];
    if (candidatos.length) {
      let { data, error } = await supabase
        .from("sku_plans")
        .select("sku, plan_name, months, unlocks_languages, idiomas")
        .in("sku", candidatos);
      // Banco ainda sem o SQL 20261224020000 (coluna idiomas): lê como antes, sem idiomas avulsos.
      if (error?.code === "42703") {
        const antigo = await supabase.from("sku_plans").select("sku, plan_name, months, unlocks_languages").in("sku", candidatos);
        data = antigo.data as typeof data;
        error = antigo.error;
      }
      if (error) { console.error("Erro ao ler sku_plans:", error); return json({ error: "Erro ao ler planos" }, 500); }
      planos = planosComPeriodo(compra, (data ?? []) as PlanoSku[]);
    }

    // Aviso repetido: reserva a chave ANTES de aplicar (insert sem sobrescrever). Se outro processamento
    // do mesmo aviso já reservou, este para aqui — nem dois simultâneos estendem duas vezes. Se este
    // falhar ou não aplicar nada, a reserva é desfeita para o reenvio poder aplicar.
    const chave = chaveDoEvento(compra);
    let reservada = false;
    if (chave) {
      const { data: novaLinha, error: resErr } = await supabase
        .from("purchase_webhook_eventos")
        .upsert({ chave, email, evento: compra.evento }, { onConflict: "chave", ignoreDuplicates: true })
        .select("chave");
      if (resErr) console.error("Erro ao reservar purchase_webhook_eventos (segue sem trava):", resErr);
      else if (!novaLinha || novaLinha.length === 0) return json({ ignored: true, reason: "evento_repetido", event: compra.evento });
      else reservada = true;
    }

    const res = await processar(supabase, compra, email, planos, candidatos);
    if (reservada && !res.aplicado) {
      const { error } = await supabase.from("purchase_webhook_eventos").delete().eq("chave", chave!);
      if (error) console.error("Erro ao desfazer a reserva do evento:", error);
    }
    if (res.aplicado && !res.semEmail) {
      // Segundo plano: a KawaiPay recebe a resposta sem esperar o Resend.
      const envio = emailDaVenda(supabase, lerConfig((k) => Deno.env.get(k)), compra, raw, planos, res.estado);
      // deno-lint-ignore no-explicit-any
      const rt = (globalThis as any).EdgeRuntime;
      if (rt?.waitUntil) rt.waitUntil(envio); else await envio;
    }
    return res.resposta;
  } catch (err) {
    console.error("Webhook error:", err);
    return json({ error: "Erro interno" }, 500);
  }
});

/** Grava o financeiro sem segurar a resposta: waitUntil quando existe; erro, demora ou SQL ausente só vão ao log. */
function agendarReceita(raw: unknown) {
  let tarefa: Promise<void>;
  try {
    const lanc = lancamentoDoAviso(raw);
    if (!lanc) return;
    tarefa = (async () => {
      try {
        const cliente = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
        const chamada = cliente.rpc("receita_registrar", { _l: lanc, _simular: false });
        let timer: ReturnType<typeof setTimeout> | undefined;
        const limite = new Promise<{ error: { message: string } }>((r) => { timer = setTimeout(() => r({ error: { message: "demorou mais de 8 s" } }), 8000); });
        const { data, error } = await Promise.race([chamada, limite]).finally(() => clearTimeout(timer)) as { data?: { resultado?: string }; error?: { message?: string; code?: string } | null };
        if (error) console.error(`Receita: não gravou ${lanc.evento} de ${mascararEmail(lanc.email)} (${error.code ?? ""} ${error.message ?? ""}; rode o SQL 2026-12-27 receita)`);
        else console.log(`Receita: ${lanc.evento} ${lanc.pedido ?? ""} → ${data?.resultado ?? "?"}`);
      } catch (e) {
        console.error("Receita: falhou (acesso não afetado):", e instanceof Error ? e.message : e);
      }
    })();
  } catch (e) {
    console.error("Receita: aviso não lido (acesso não afetado):", e instanceof Error ? e.message : e);
    return;
  }
  // deno-lint-ignore no-explicit-any
  const rt = (globalThis as any).EdgeRuntime;
  if (rt?.waitUntil) rt.waitUntil(tarefa); else tarefa.catch(() => {});
}

// Sem tipos gerados do banco aqui: cliente "solto", como já era no código inline.
// deno-lint-ignore no-explicit-any
type Supa = any;
type Resultado = { resposta: Response; aplicado: boolean; estado?: EstadoGravado; semEmail?: boolean };
const naoAplicado = (resposta: Response): Resultado => ({ resposta, aplicado: false });

/**
 * Idiomas avulsos: uma chamada por produto às funções do SQL 20261224020000 (somam/tiram na própria linha,
 * sem ler-e-regravar: o aviso do bump e o do plano podem chegar ao mesmo tempo). Devolve false se falhou.
 */
async function mexerIdiomas(supabase: Supa, email: string, compras: CompraDeIdiomas[], acao: "adicionar" | "remover", pedido: string | null): Promise<boolean> {
  let ok = true;
  for (const c of compras) {
    const { error } = acao === "adicionar"
      ? await supabase.rpc("fc_idiomas_adicionar", { _email: email, _produto: c.produto, _idiomas: c.idiomas, _pedido: pedido })
      : await supabase.rpc("fc_idiomas_remover", { _email: email, _produto: c.produto, _idiomas: c.idiomas });
    if (error) { ok = false; console.error(`Erro ao ${acao} idiomas (${c.produto}; rode o SQL 2026-12-24 idiomas):`, error); }
    else console.log(`Idiomas ${acao === "adicionar" ? "liberados" : "retirados"}: ${mascararEmail(email)} | ${c.produto}: ${c.idiomas.join(", ")}`);
  }
  return ok;
}

/** Status informativo da assinatura. Em separado e sem derrubar nada: a coluna vem do SQL de 22/12. */
async function marcarStatus(supabase: Supa, email: string, status: string) {
  const { error } = await supabase.from("approved_emails").update({ assinatura_status: status }).eq("email", email);
  if (error) console.error(`Erro ao gravar assinatura_status=${status} (rode o SQL 2026-12-22):`, error);
}

/** Aviso de uma assinatura que não é a única viva da pessoa. Sem o SQL 20261231010000 ou sem o id: false (como antes). */
async function eAssinaturaAntiga(supabase: Supa, email: string, assinatura: string | null, pergunta: "fc_tem_outra_assinatura" | "fc_assinatura_trocada" = "fc_tem_outra_assinatura"): Promise<boolean> {
  if (!assinatura) return false;
  const { data, error } = await supabase.rpc(pergunta, { _email: email, _assinatura: assinatura });
  if (error) { console.error("Erro ao comparar assinaturas (rode o SQL 2026-12-31 minha assinatura):", error); return false; }
  return data === true;
}

async function processar(supabase: Supa, compra: CompraLida, email: string, planos: PlanoSku[], candidatos: string[]): Promise<Resultado> {
  const { data: atualRow, error: atualErr } = await supabase
    .from("approved_emails")
    .select("id, plan, sku, expires_at, idiomas_liberados, bloqueado, assinatura_status")
    .eq("email", email)
    .maybeSingle();
  if (atualErr) { console.error("Erro ao ler approved_emails:", atualErr); return naoAplicado(json({ error: "Erro ao ler acesso" }, 500)); }
  const atual: (EstadoAcesso & { id: string; bloqueado: boolean }) | null = atualRow
    ? { id: atualRow.id, plan: atualRow.plan ?? null, expires_at: atualRow.expires_at ?? null, idiomas_liberados: !!atualRow.idiomas_liberados, bloqueado: !!atualRow.bloqueado }
    : null;

  if (atual && planos.length > 0 && (compra.acao === "manter" || compra.acao === "suspender")
      && (compra.troca || (await eAssinaturaAntiga(supabase, email, compra.periodo.assinaturaId)))) {
    console.log(`${compra.evento} da assinatura antiga de ${mascararEmail(email)}: ${compra.troca ? "troca de plano" : "há outra assinatura viva"}, nada muda`);
    return { resposta: json({ success: true, action: "old_subscription", email }), aplicado: true, semEmail: true };
  }

  if (compra.acao === "manter") {
    // Cancelada/atrasada: não mexe na validade (vence sozinha no fim do período pago).
    if (!atual) return naoAplicado(json({ ignored: true, reason: "email_desconhecido", event: compra.evento }));
    if (planos.length === 0) return naoAplicado(json({ ignored: true, reason: "sku_desconhecido", event: compra.evento }));
    const status = compra.evento === "assinatura_cancelada" ? "cancelada" : "atrasada";
    if (status === "atrasada" && atualRow?.assinatura_status === "suspensa") {
      // Atrasada que chega depois da suspensão (fora de ordem ou reenviada) não troca "suspensa" por "atrasada":
      // senão a reativação não acharia quem destravar. Nem manda o e-mail de atraso para quem já está suspenso.
      console.log(`Assinatura atrasada ignorada: ${mascararEmail(email)} já está suspensa`);
      return { resposta: json({ success: true, action: "kept_suspended", status: "suspensa", email }), aplicado: true };
    }
    await marcarStatus(supabase, email, status);
    console.log(`Assinatura ${status}: ${email} — acesso mantido até ${atual.expires_at ?? "sem validade"}`);
    return { resposta: json({ success: true, action: "kept_until_expiry", status, email, expires_at: atual.expires_at }), aplicado: true, estado: { statusAntes: atualRow?.assinatura_status ?? null, expiresAt: atual.expires_at, sku: atualRow?.sku ?? null } };
  }

  if (compra.acao === "suspender" || compra.acao === "reativar") {
    if (!atual) return naoAplicado(json({ ignored: true, reason: "email_desconhecido", event: compra.evento }));
    if (planos.length === 0) return naoAplicado(json({ ignored: true, reason: "sku_desconhecido", event: compra.evento }));
    // Avisos fora de ordem/repetidos: só destrava quem foi travado pela suspensão; nunca mexe em quem foi
    // bloqueado por reembolso/chargeback; suspensão de um período que já foi pago (reenviada) não trava.
    const decisao = decidirSuspensao(compra.acao, { status: atualRow?.assinatura_status ?? null, bloqueado: atual.bloqueado, expires_at: atual.expires_at }, compra.periodo.validoAte);
    if (decisao.fazer === "nada") {
      console.log(`${compra.evento} sem efeito para ${mascararEmail(email)}: ${decisao.motivo}`);
      return { resposta: json({ success: true, action: "unchanged", reason: decisao.motivo, email }), aplicado: true };
    }
    if (decisao.fazer === "so_status") {
      await marcarStatus(supabase, email, "ativa");
      return { resposta: json({ success: true, action: "status_only", status: "ativa", email }), aplicado: true };
    }
    const suspender = compra.acao === "suspender";
    const { error } = await supabase.from("approved_emails").update({ bloqueado: suspender, updated_at: new Date().toISOString() }).eq("id", atual.id);
    if (error) { console.error("Erro ao suspender/reativar:", error); return naoAplicado(json({ error: "Erro ao atualizar acesso" }, 500)); }
    await marcarStatus(supabase, email, suspender ? "suspensa" : "ativa");
    console.log(`Assinatura ${suspender ? "suspensa (acesso travado, dados mantidos)" : "reativada (acesso destravado)"}: ${email}`);
    return {
      resposta: json({ success: true, action: suspender ? "suspended" : "reactivated", email }), aplicado: true,
      // E-mail de suspensa só na primeira vez que trava (aviso repetido de outra cobrança não manda de novo).
      estado: { statusAntes: atualRow?.assinatura_status ?? null, expiresAt: atual.expires_at, sku: atualRow?.sku ?? null, mudouAcesso: suspender ? atualRow?.assinatura_status !== "suspensa" : true },
    };
  }

  if (compra.acao === "bloquear") {
    if (!atual) return naoAplicado(json({ ignored: true, reason: "email_desconhecido", event: compra.evento }));
    if (planos.length === 0) return naoAplicado(json({ ignored: true, reason: "sku_desconhecido", event: compra.evento }));
    // Reembolso só de idioma(s) avulso(s) / do adicional antigo: tira só os idiomas e mantém o plano.
    // Só o produto PRINCIPAL do aviso conta: o reembolso do pedido da assinatura pode listar o bump ainda pago
    // (que não foi devolvido), e o do bump chega como pedido próprio, com o idioma como produto principal.
    const doPrincipal = planos.filter((p) => !p.origem || p.origem === "principal");
    if (doPrincipal.length === 0) return naoAplicado(json({ ignored: true, reason: "sku_desconhecido", event: compra.evento }));
    const soAdicional = doPrincipal.every((p) => p.months === 0);
    const avulsos = idiomasDaCompra(doPrincipal);
    if (avulsos.length) {
      const ok = await mexerIdiomas(supabase, email, avulsos, "remover", null);
      if (!ok && soAdicional) return naoAplicado(json({ error: "Erro ao tirar idiomas" }, 500));
    }
    // Reembolso da assinatura antiga de quem já paga uma mais nova: o acesso é da nova. Chargeback trava sempre.
    if (!soAdicional && compra.evento !== "chargeback" && (await eAssinaturaAntiga(supabase, email, compra.periodo.assinaturaId, "fc_assinatura_trocada"))) {
      // Os dias devolvidos saem: o acesso vai até onde a assinatura que ficou está paga.
      const { data: fim, error: fimErr } = await supabase.rpc("fc_fim_das_outras", { _email: email, _assinatura: compra.periodo.assinaturaId });
      const ate = !fimErr && typeof fim === "string" ? fimDoDiaBrasilia(fim) : null;
      if (ate && atual.expires_at && Date.parse(ate) < Date.parse(atual.expires_at)) {
        const { error } = await supabase.from("approved_emails").update({ expires_at: ate, updated_at: new Date().toISOString() }).eq("id", atual.id);
        if (error) { console.error("Erro ao tirar os dias devolvidos:", error); return naoAplicado(json({ error: "Erro ao atualizar a validade" }, 500)); }
      }
      console.log(`${compra.evento} da assinatura antiga de ${mascararEmail(email)}: há uma mais nova paga, acesso mantido`);
      return { resposta: json({ success: true, action: "old_subscription", email }), aplicado: true, semEmail: true };
    }
    // idiomas_liberados (tudo liberado) só cai com o adicional ANTIGO (unlocks_languages), nunca por idioma avulso.
    const legado = doPrincipal.some((p) => p.unlocks_languages);
    const patch = soAdicional ? (legado ? { idiomas_liberados: false } : null) : { bloqueado: true };
    if (patch) {
      const { error } = await supabase.from("approved_emails").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", atual.id);
      if (error) { console.error("Erro ao bloquear:", error); return naoAplicado(json({ error: "Erro ao bloquear" }, 500)); }
    }
    if (!soAdicional) await marcarStatus(supabase, email, compra.evento === "chargeback" ? "chargeback" : "reembolsada");
    console.log(`Acesso ${soAdicional ? "sem idiomas adicionais" : "bloqueado"}: ${email} (${compra.evento})`);
    return { resposta: json({ success: true, action: soAdicional ? "languages_revoked" : "blocked", email }), aplicado: true };
  }

  // liberar
  const novo = aplicarPlanos(atual, planos);
  if (!novo) {
    console.warn(`SKU desconhecido para ${email}: ${candidatos.join(", ") || "(nenhum)"} — nada liberado. Cadastre em sku_plans.`);
    return naoAplicado(json({ ignored: true, reason: "sku_desconhecido", skus: candidatos, email }));
  }
  const agoraIso = new Date().toISOString();

  const avulsos = idiomasDaCompra(planos);
  if (!planos.some((p) => p.months > 0)) {
    // Só idioma(s) avulso(s) / o adicional antigo (bump), que a KawaiPay também avisa num webhook próprio, às
    // vezes junto com o do plano: nunca reescreve validade/plano de quem já existe (senão apagaria a validade
    // recém-paga). Sem cadastro, cria a linha já vencida (o plano, quando chegar, estende a partir de hoje).
    const legado = planos.some((p) => p.unlocks_languages);
    const { error: insErr } = await supabase.from("approved_emails").upsert(
      { email, plan: "adicional_idiomas", sku: novo.sku, expires_at: agoraIso, ...(legado ? { idiomas_liberados: true } : {}), updated_at: agoraIso },
      { onConflict: "email", ignoreDuplicates: true },
    );
    if (insErr) { console.error("Erro ao criar acesso do adicional:", insErr); return naoAplicado(json({ error: "Erro ao salvar acesso" }, 500)); }
    if (legado) {
      const { error: updErr } = await supabase.from("approved_emails").update({ idiomas_liberados: true, updated_at: agoraIso }).eq("email", email);
      if (updErr) { console.error("Erro ao liberar idiomas:", updErr); return naoAplicado(json({ error: "Erro ao salvar acesso" }, 500)); }
    }
    // Nada mais foi gravado: se falhar, 500 e a KawaiPay tenta de novo (a reserva do aviso é desfeita).
    if (avulsos.length && !(await mexerIdiomas(supabase, email, avulsos, "adicionar", compra.periodo.pedidoId))) {
      return naoAplicado(json({ error: "Erro ao liberar idiomas" }, 500));
    }
    console.log(`Adicional de idiomas liberado: ${mascararEmail(email)}`);
    return { resposta: json({ success: true, action: "languages_unlocked", email, idiomas: avulsos.flatMap((a) => a.idiomas) }), aplicado: true };
  }

  const registro = {
    email,
    plan: novo.plan ?? atual?.plan ?? null,
    sku: novo.sku,
    expires_at: novo.expires_at,
    // Só liga; nunca grava "false" lido antes (um bump processado ao mesmo tempo pode ter ligado).
    ...(novo.idiomas_liberados ? { idiomas_liberados: true } : {}),
    // Compra nova reabilita quem estava bloqueado por reembolso antigo.
    bloqueado: false,
    updated_at: agoraIso,
  };
  const { error } = await supabase.from("approved_emails").upsert(registro, { onConflict: "email" });
  if (error) { console.error("Erro ao salvar acesso:", error); return naoAplicado(json({ error: "Erro ao salvar acesso" }, 500)); }
  // Pagou: assinatura ativa. Quem estava suspenso volta a "ativa" mesmo sem o id da assinatura no aviso
  // (senão a assinatura_reativada que chega depois destravaria de novo e repetiria o e-mail).
  if (compra.periodo.assinaturaId || atualRow?.assinatura_status === "suspensa") await marcarStatus(supabase, email, "ativa");
  // Bump de idioma no mesmo pedido da assinatura. O plano já foi gravado: se só os idiomas falharem, fica no log
  // (devolver 500 faria a KawaiPay reenviar e a validade seria estendida de novo).
  if (avulsos.length) await mexerIdiomas(supabase, email, avulsos, "adicionar", compra.periodo.pedidoId);

  // Um SKU pode liberar também um produto da Livraria (acesso ao produto, em todos os idiomas).
  for (const sku of candidatos) {
    const { data: libraryProduct } = await supabase.from("library_sku_products").select("product_slug").eq("sku", sku).maybeSingle();
    if (!libraryProduct) continue;
    const { error: entitlementError } = await supabase
      .from("library_entitlements")
      .upsert({ email, product_slug: libraryProduct.product_slug, source_sku: sku }, { onConflict: "email,product_slug" });
    if (entitlementError) console.error("Error granting library access:", entitlementError);
  }

  console.log(`Acesso liberado: ${email} | plano: ${registro.plan} | validade: ${registro.expires_at} | idiomas: ${novo.idiomas_liberados}`);
  return {
    resposta: json({ success: true, email, plan: registro.plan, expires_at: registro.expires_at, idiomas_liberados: novo.idiomas_liberados }), aplicado: true,
    estado: { statusAntes: atualRow?.assinatura_status ?? null, expiresAt: registro.expires_at, sku: registro.sku ?? null, existia: !!atualRow },
  };
}
