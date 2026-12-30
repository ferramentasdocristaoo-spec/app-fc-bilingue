// DADOS DE EXEMPLO (fictícios) do setor Receita: usados no teste de tela (vitest) e nos prints do Chrome.
// Nenhum nome, e-mail, telefone ou valor aqui é de cliente real.
const DIA = 86_400_000;
const agora = Date.now();
const iso = (diasAtras) => new Date(agora - diasAtras * DIA).toISOString();
const dia = (diasAFrente) => new Date(agora + diasAFrente * DIA - 3 * 3_600_000).toISOString().slice(0, 10);

const NOMES = [
  "Ana Exemplo", "Bruno Fictício", "Carla Modelo", "Daniel Teste", "Elisa Amostra", "Fábio Exemplar", "Gabriela Demo", "Heitor Simulado",
  "Isabela Prova", "João Ilustrativo", "Karen Ensaio", "Lucas Rascunho", "Marta Protótipo", "Nelson Piloto", "Olívia Esboço", "Paulo Maquete",
];
const email = (n) => `${n.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, ".")}@exemplo.com`;

function pessoa(i, o = {}) {
  const nome = NOMES[i % NOMES.length];
  return {
    email: email(nome), plano: "br_mensal", sku: "KS10594", expires_at: iso(-12), bloqueado: false, assinatura_status: "ativa", desde: iso(120),
    idiomas_liberados: false, idiomas_extras: [], teste: false, origem_acesso: "pago", situacao: "em_dia", nome, telefone: `551190000${String(1000 + i)}`,
    ultimo_valor: 19.9, ultima_moeda: "BRL", ultimo_periodo: 1, ultima_forma: "card", ultima_paga_em: iso(18), pagas: 3 + (i % 5),
    pend_valor: null, pend_moeda: null, pend_vence: null, pend_link: null, pend_situacao: null, dias_atraso: null, primeira_paga_em: iso(110),
    ultimo_uso: iso(i % 4), usos_30d: 40 - i, dias_ativos_30d: 18 - (i % 9), usou_depois_da_compra: true, ...o,
  };
}

export function assinantes(vazio = false) {
  if (vazio) return [];
  return [
    pessoa(0), pessoa(1, { plano: "br_12m", ultimo_valor: 159.9, ultimo_periodo: 12, ultima_forma: "pix", expires_at: iso(-200), idiomas_extras: ["en"] }),
    pessoa(2, { situacao: "vence_logo", expires_at: iso(-3), plano: "br_3m", ultimo_valor: 49.9, ultimo_periodo: 3 }),
    pessoa(3, { situacao: "atrasado", assinatura_status: "atrasada", expires_at: iso(6), dias_atraso: 6, pend_valor: 19.9, pend_moeda: "BRL", pend_vence: dia(-6), pend_link: "https://www.asaas.com/i/exemplo0000001", ultimo_uso: iso(9) }),
    pessoa(4, { situacao: "suspenso", bloqueado: true, assinatura_status: "suspensa", expires_at: iso(15), dias_atraso: 15, pend_valor: 49.9, pend_moeda: "BRL", pend_link: "https://www.asaas.com/i/exemplo0000002", plano: "br_3m", ultimo_periodo: 3, ultimo_valor: 49.9, ultima_forma: "pix", ultimo_uso: iso(20) }),
    pessoa(5, { situacao: "atrasado", assinatura_status: "atrasada", plano: "intl_mensal", sku: "KS10840", ultima_moeda: "EUR", ultimo_valor: 9.9, dias_atraso: 3, telefone: null, ultimo_uso: iso(3) }),
    pessoa(6, { situacao: "vencido", assinatura_status: "cancelada", expires_at: iso(8), dias_atraso: 8, ultimo_uso: iso(31) }),
    pessoa(7, { plano: "intl_12m", sku: "KS10834", ultima_moeda: "USD", ultimo_valor: 79.9, ultimo_periodo: 12, expires_at: iso(-300) }),
    pessoa(8, { ultimo_uso: iso(16) }), pessoa(9, { ultimo_uso: iso(40) }), pessoa(10, { ultimo_uso: null, usou_depois_da_compra: false, usos_30d: 0, dias_ativos_30d: 0 }),
    pessoa(11, { ultimo_uso: iso(8) }), pessoa(12, { situacao: "cancelado", assinatura_status: "cancelada", expires_at: iso(-9) }),
    pessoa(13, { origem_acesso: "vitalicio", situacao: "vitalicio", expires_at: null, plano: null, pagas: 0, ultimo_valor: null, ultima_moeda: null }),
    pessoa(14, { origem_acesso: "sem_registro", situacao: "em_dia", pagas: 0, ultimo_valor: null, ultima_moeda: null }),
    pessoa(15, { teste: true, situacao: "teste", email: "dono.teste@exemplo.com", nome: "Conta de teste" }),
  ];
}

function serie(base, salto) {
  return Array.from({ length: 30 }, (_, i) => ({ dia: dia(i - 29), valor: Math.round(((i * 37) % 11) * base * (i % salto === 0 ? 2 : 1) * 100) / 100 }));
}

export function resumo(vazio = false) {
  if (vazio) {
    return { hoje: dia(0), tem_dados: false, historico_desde: null, ultimo_aviso: null, moedas: [],
      assinantes: { ativos: 0, em_dia: 0, vence_logo: 0, atrasados: 0, suspensos: 0, vencidos: 0, cancelados: 0, sem_registro: 0, vitalicios: 0, teste: 0 },
      mes: { novas: 0, renovacoes: 0, pacotes: 0, canceladas: 0, reembolsos: 0, recusadas: 0 }, por_plano: [], por_forma: [], por_produto: [], teste_cobrancas: 0 };
  }
  return {
    hoje: dia(0), tem_dados: true, historico_desde: iso(180), ultimo_aviso: iso(0.05),
    moedas: [
      { moeda: "BRL", hoje: 129.6, mes: 4870.3, mes_passado: 5210.9, mes_passado_ate_hoje: 4402.1, devolvido_mes: 49.9, mrr: 3984.55, previsto_7: 617.9, previsto_30: 3120.4, atraso_valor: 69.8, atraso_qtd: 2, serie: serie(19.9, 7) },
      { moeda: "USD", hoje: 0, mes: 239.7, mes_passado: 199.8, mes_passado_ate_hoje: 159.8, devolvido_mes: 0, mrr: 61.2, previsto_7: 9.9, previsto_30: 59.4, atraso_valor: 0, atraso_qtd: 0, serie: serie(9.9, 9) },
      { moeda: "EUR", hoje: 9.9, mes: 128.7, mes_passado: 99, mes_passado_ate_hoje: 89.1, devolvido_mes: 0, mrr: 39.6, previsto_7: 19.8, previsto_30: 49.5, atraso_valor: 9.9, atraso_qtd: 1, serie: serie(9.9, 13) },
    ],
    assinantes: { ativos: 214, em_dia: 196, vence_logo: 15, atrasados: 2, suspensos: 1, vencidos: 4, cancelados: 9, sem_registro: 37, vitalicios: 112, teste: 2 },
    mes: { novas: 61, renovacoes: 143, pacotes: 18, canceladas: 7, reembolsos: 2, recusadas: 11 },
    por_plano: [
      { chave: "br_mensal", moeda: "BRL", qtd: 120, valor: 2388 }, { chave: "br_12m", moeda: "BRL", qtd: 8, valor: 1279.2 }, { chave: "br_3m", moeda: "BRL", qtd: 14, valor: 698.6 },
      { chave: "intl_12m", moeda: "USD", qtd: 3, valor: 239.7 }, { chave: "intl_mensal", moeda: "EUR", qtd: 13, valor: 128.7 }, { chave: "idioma_en", moeda: "BRL", qtd: 9, valor: 269.1 },
    ],
    por_forma: [{ chave: "card", moeda: "BRL", qtd: 118, valor: 3120.5 }, { chave: "pix", moeda: "BRL", qtd: 33, valor: 1514.4 }, { chave: "card", moeda: "USD", qtd: 3, valor: 239.7 }, { chave: "card", moeda: "EUR", qtd: 13, valor: 128.7 }],
    por_produto: [{ chave: "KS10594", moeda: "BRL", qtd: 142, valor: 4365.8 }, { chave: "KS10876", moeda: "BRL", qtd: 9, valor: 269.1 }, { chave: "KS10834", moeda: "USD", qtd: 3, valor: 239.7 }, { chave: "KS10840", moeda: "EUR", qtd: 6, valor: 59.4 }, { chave: "KS10841", moeda: "EUR", qtd: 7, valor: 69.3 }],
    teste_cobrancas: 3,
  };
}

const STATUS = ["paga", "paga", "paga", "renovacao", "em_aberto", "recusada", "paga", "vencida", "reembolsada", "paga", "expirada", "contestada"];
export function faturas(filtro = {}, vazio = false) {
  if (vazio) return { total: 0, somas: [], linhas: [] };
  const todas = Array.from({ length: 64 }, (_, i) => {
    const p = pessoa(i);
    let status = STATUS[i % STATUS.length];
    const tipo = status === "renovacao" ? "renovacao" : status === "vencida" ? "pendencia" : i % 9 === 4 ? "pacote" : "primeira";
    if (status === "renovacao") status = "paga";
    const moeda = i % 7 === 5 ? "EUR" : i % 11 === 6 ? "USD" : "BRL";
    const valor = tipo === "pacote" ? 29.9 : moeda === "BRL" ? [19.9, 49.9, 89.9, 159.9][i % 4] : 9.9;
    return {
      id: 1000 - i, pedido: `KP${String(90000000 + i * 7919).slice(0, 8)}`, email: p.email, nome: p.nome, telefone: p.telefone, produto_nome: "Ferramentas do Cristão",
      produto_sku: "KS10594", plano: tipo === "pacote" ? "idioma_en" : moeda === "BRL" ? ["br_mensal", "br_3m", "br_6m", "br_12m"][i % 4] : "intl_mensal", periodo_meses: [1, 3, 6, 12][i % 4],
      tipo, status, situacao_assinatura: tipo === "pendencia" ? "atrasada" : null, valor, moeda, forma: i % 3 === 0 ? "pix" : "card", adquirente: null, parcelas: null,
      criada_em: iso(i * 0.7), vence_em: tipo === "pendencia" ? dia(-3) : null, paga_em: status === "paga" || status === "reembolsada" || status === "contestada" ? iso(i * 0.7) : null,
      devolvida_em: status === "reembolsada" ? iso(i * 0.5) : null, proxima_cobranca: null, motivo_recusa: null,
      link_pagamento: tipo === "pendencia" ? "https://www.asaas.com/i/exemplo0000003" : null, itens: [], utm: { source: "FB" }, origem: "webhook", teste: false,
    };
  });
  const st = filtro._status ?? "todas";
  const b = String(filtro._busca ?? "").toLowerCase();
  const l = todas.filter((f) => (st === "todas" || f.status === st) && (!filtro._moeda || f.moeda === filtro._moeda)
    && (!b || f.email.includes(b) || f.nome.toLowerCase().includes(b)));
  const somas = ["BRL", "USD", "EUR"].map((m) => ({ moeda: m, pago: l.filter((f) => f.moeda === m && f.status === "paga").reduce((a, f) => a + f.valor, 0), qtd: l.filter((f) => f.moeda === m).length })).filter((s) => s.qtd);
  const ini = filtro._deslocamento ?? 0;
  return { total: l.length, somas, linhas: l.slice(ini, ini + (filtro._limite ?? 50)) };
}

export function uso(vazio = false) {
  if (vazio) return { dias: 30, ferramentas: [] };
  return { dias: 30, ferramentas: [
    { ferramenta: "Oficina de Sermões", usos: 904, pessoas: 141 }, { ferramenta: "Bíblia", usos: 811, pessoas: 170 }, { ferramenta: "Raio-X de Versículo", usos: 611, pessoas: 98 },
    { ferramenta: "Devocional Diário", usos: 402, pessoas: 77 }, { ferramenta: "Jornada pela Bíblia", usos: 260, pessoas: 51 },
  ] };
}

export function ficha(emailPedido) {
  const lista = assinantes();
  const a = lista.find((x) => x.email === emailPedido) ?? lista[3];
  const cob = faturas({}).linhas.slice(0, 6).map((f, i) => ({ ...f, email: a.email, nome: a.nome, status: i === 0 && a.situacao === "atrasado" ? "vencida" : "paga", tipo: i === 0 && a.situacao === "atrasado" ? "pendencia" : i === 5 ? "primeira" : "renovacao", moeda: "BRL", valor: 19.9, plano: "br_mensal" }));
  return {
    email: a.email, assinante: a, cobrancas: cob,
    eventos: [{ evento: "assinatura_atrasada", classe: "atraso", ocorreu_em: iso(6), origem: "webhook" }, { evento: "assinatura_renovada", classe: "pago", ocorreu_em: iso(36), origem: "webhook" }, { evento: "compra_aprovada", classe: "pago", ocorreu_em: iso(110), origem: "importacao" }],
    ferramentas: [{ ferramenta: "Bíblia", usos: 54, ultimo: iso(9) }, { ferramenta: "Oficina de Sermões", usos: 21, ultimo: iso(12) }],
    uso_por_dia: [],
    emails: [{ criado_em: iso(6), tipo: "atrasada", assunto: "Pagamento em aberto", status: "aberto", origem: "venda" }, { criado_em: iso(110), tipo: "boas_vindas", assunto: "Seu acesso", status: "entregue", origem: "venda" }],
    aparelhos_push: 1,
  };
}

/**
 * Consumo de EXEMPLO (etapa 2). Perfis pela situação da pessoa: usando, parou, nunca entrou.
 * `antes` = true simula o banco antes da publicação (sem registro de ações: "contando desde" vazio).
 */
export function consumo(emailPedido, antes = false) {
  const a = assinantes().find((x) => x.email === emailPedido) ?? assinantes()[3];
  const hoje = dia(0);
  const nunca = !a.ultimo_uso || !a.usou_depois_da_compra;
  const parou = !nunca && (Date.now() - Date.parse(a.ultimo_uso)) / DIA >= 7;
  const ativos = nunca ? [] : parou ? [12, 15, 16, 22] : [0, 1, 2, 3, 5, 6, 8, 9, 12, 13, 14, 19, 20, 26];
  const dias = Array.from({ length: 30 }, (_, k) => ({ dia: dia(k - 29), n: ativos.includes(29 - k) ? 1 + ((29 - k) * 7) % 9 : 0 }));
  const f = (acao, total, d30, ia, ia30, p, u) => ({ acao, total, d30, ia_geradas: ia, ia_geradas_30: ia30, primeira: iso(p), ultima: iso(u) });
  const feitos = antes || nunca ? [] : parou
    ? [f("devocional_gerado", 3, 2, 1, 1, 24, 12), f("versiculo_analisado", 1, 1, 1, 1, 16, 16)]
    : [f("esboco_montado", 9, 6, 7, 5, 26, 1), f("esboco_salvo", 6, 4, 0, 0, 26, 1), f("pdf_gerado", 4, 3, 0, 0, 20, 2),
       f("versiculo_analisado", 14, 11, 9, 7, 26, 0), f("devocional_gerado", 7, 7, 3, 3, 9, 0), f("capitulo_concluido", 5, 5, 0, 0, 14, 3),
       f("anotacao_salva", 3, 3, 0, 0, 14, 3), f("mural_pedido", 1, 1, 0, 0, 8, 8), f("mural_orou", 3, 3, 0, 0, 8, 2)];
  const ferr = nunca ? [] : parou
    ? [{ ferramenta: "Devocional Diário", usos: 4 }, { ferramenta: "Raio-X de Versículo", usos: 2 }]
    : [{ ferramenta: "Oficina de Sermões", usos: 23 }, { ferramenta: "Raio-X de Versículo", usos: 17 }, { ferramenta: "Devocional Diário", usos: 9 },
       { ferramenta: "Bíblia", usos: 8 }, { ferramenta: "Mural de Oração", usos: 4 }];
  return {
    email: a.email, hoje, contando_desde: antes ? null : iso(27), aberturas_desde: iso(240), primeiro_acesso: nunca ? null : iso(27),
    ferramentas: { "30": ferr, "90": ferr.map((x) => ({ ...x, usos: x.usos + 6 })), tudo: ferr.map((x) => ({ ...x, usos: x.usos + 15 })) },
    feitos,
    ultimo_capitulo: !antes && !nunca && !parou ? { capitulo: "genesis:5", em: iso(3) } : null,
    dias, dias_ativos: ativos.map((d) => dia(-d)),
    horas: nunca ? [] : parou ? [{ h: 7, n: 3 }, { h: 8, n: 2 }] : [{ h: 6, n: 4 }, { h: 20, n: 9 }, { h: 21, n: 14 }, { h: 22, n: 6 }],
    sessoes: antes || nunca ? { d30: 0, seg_30: 0, total: 0 } : parou ? { d30: 4, seg_30: 720, total: 4 } : { d30: 18, seg_30: 7800, total: 21 },
    aparelhos: antes || nunca ? [] : [{ aparelho: "celular", sistema: parou ? "android" : "iphone", instalado: !parou, sessoes: parou ? 4 : 17, ultima: iso(parou ? 12 : 0) },
      ...(parou ? [] : [{ aparelho: "computador", sistema: "windows", instalado: false, sessoes: 4, ultima: iso(6) }])],
  };
}

// ---------- Financeiro (29/12/2026): gastos em memória, para lançar, editar e apagar de verdade no teste e na prévia ----------
const mesMais = (n) => { const [a, m] = dia(0).split("-").map(Number); const t = a * 12 + m - 1 + n; return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, "0")}`; };
const fimDoMes = (mes) => { const [a, m] = mes.split("-").map(Number); return new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10); };
const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
let gastos;
export function zerarGastos(vazio = false) {
  gastos = vazio ? [] : [
    { id: uuid(1), dia: `${mesMais(0)}-05`, categoria: "anuncio", valor: 1450, moeda: "BRL", observacao: "Campanhas do app", todo_mes: false, termina_em: null },
    { id: uuid(2), dia: `${mesMais(0)}-12`, categoria: "taxa", valor: 212.4, moeda: "BRL", observacao: "Adquirente", todo_mes: false, termina_em: null },
    { id: uuid(3), dia: `${mesMais(-3)}-10`, categoria: "ferramenta", valor: 25, moeda: "USD", observacao: "Banco de dados", todo_mes: true, termina_em: null },
    { id: uuid(4), dia: `${mesMais(-2)}-01`, categoria: "ferramenta", valor: 59.9, moeda: "BRL", observacao: "Edição de vídeo", todo_mes: true, termina_em: null },
  ];
}
zerarGastos();
export function financeiro(vazio = false) {
  const base = { hoje: dia(0), meses: [], assinaturas: [], recusadas: [], gastos, anuncios: [], anuncio_ligado: false, anuncio_ultimo: null, ia: [], ia_desde: iso(40) };
  if (vazio) return base;
  const m = (n, moeda, recebido, devolvido = 0) => ({ mes: mesMais(n), moeda, recebido, devolvido, qtd: Math.round(recebido / 20) });
  return {
    ...base,
    meses: [m(-5, "BRL", 1240.5), m(-4, "BRL", 2310.2), m(-3, "BRL", 3105.8, 49.9), m(-3, "USD", 96), m(-2, "BRL", 3890.1), m(-2, "USD", 132), m(-2, "EUR", 60),
      m(-1, "BRL", 5210.9, 19.9), m(-1, "USD", 199.8), m(-1, "EUR", 99), m(0, "BRL", 4870.3, 49.9), m(0, "USD", 239.7), m(0, "EUR", 128.7)],
    assinaturas: assinantesFinanceiro().map((a) => ({ email: a.email, assinatura: true, sku: a.sku, fim_do_periodo: a.expires_at ? new Date(Date.parse(a.expires_at) - 3 * 3_600_000).toISOString().slice(0, 10) : null })),
    recusadas: [{ email: "paulo.maquete@exemplo.com", nome: "Paulo Maquete", valor: 19.9, moeda: "BRL", motivo: null, quando: iso(2) }, { email: "olivia.esboco@exemplo.com", nome: "Olívia Esboço", valor: 12, moeda: "EUR", motivo: null, quando: iso(9) }],
    ia: [{ mes: mesMais(0), acao: "esboco_montado", n: 610 }, { mes: mesMais(0), acao: "versiculo_analisado", n: 940 }, { mes: mesMais(0), acao: "devocional_gerado", n: 720 }],
  };
}
export function gastoSalvar({ _gasto: g, _a_partir_de: ini, _novo_id: novo }) {
  const antigo = gastos.find((x) => x.id === g.id);
  if (antigo?.todo_mes && ini && novo && antigo.dia < ini) {
    antigo.termina_em = new Date(Date.parse(`${ini}T12:00:00Z`) - DIA).toISOString().slice(0, 10);
    gastos = [{ ...g, id: novo, dia: g.dia > ini ? g.dia : ini, termina_em: null }, ...gastos];
    return novo;
  }
  gastos = [{ ...g, termina_em: null }, ...gastos.filter((x) => x.id !== g.id)];
  return g.id;
}
export function gastoApagar({ _id, _parar }) {
  if (_parar) gastos = gastos.map((x) => (x.id === _id ? { ...x, termina_em: fimDoMes(mesMais(0)) } : x));
  else gastos = gastos.filter((x) => x.id !== _id);
  return true;
}

/** Base maior (pessoas fictícias numeradas), para a previsão da prévia parecer com um mês de verdade. */
export function assinantesFinanceiro(vazio = false) {
  if (vazio) return [];
  const extra = Array.from({ length: 170 }, (_, i) => {
    const nome = `Cliente Exemplo ${i + 1}`;
    const vence = 1 + ((i * 13) % 58);
    const o = i % 11 === 3 ? { plano: "br_3m", ultimo_valor: 49.9, ultimo_periodo: 3, ultima_forma: "pix" }
      : i % 17 === 5 ? { plano: "br_12m", ultimo_valor: 159.9, ultimo_periodo: 12, ultima_forma: i % 2 ? "pix" : "card" }
        : i % 13 === 7 ? { plano: "intl_mensal", sku: "KS10841", ultimo_valor: 12, ultima_moeda: "EUR", ultimo_periodo: 1 }
          : i % 19 === 9 ? { plano: "intl_mensal", sku: "KS10834", ultimo_valor: 12, ultima_moeda: "USD", ultimo_periodo: 1 } : {};
    const dias = o.ultimo_periodo > 1 || o.ultimo_periodo === undefined ? vence : 1 + (vence % 30);
    return pessoa(i, { nome, email: email(nome), expires_at: iso(-dias), situacao: dias < 7 ? "vence_logo" : "em_dia", ...o });
  });
  return [...assinantes(), ...extra];
}

/** Quem está com duas assinaturas vivas (fictícios). */
export const duplicadas = () => [{ email: "ana.exemplo@exemplo.com", nome: "Ana Exemplo", assinaturas: [
  { pedido: "KP00000001", plano: "br_mensal", meses: 1, valor: 19.9, moeda: "BRL", desde: iso(12), fim: iso(-18).slice(0, 10) },
  { pedido: "KP00000002", plano: "br_12m", meses: 12, valor: 159.9, moeda: "BRL", desde: iso(1), fim: iso(-364).slice(0, 10) }] }];
