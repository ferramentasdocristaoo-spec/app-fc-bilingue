-- =============================================================================================
-- 2026-12-30 · FC bilíngue — FINANCEIRO do Admin (este mês, mês que vem, gastos). Jafé.
-- Projeto Supabase rwyyggtsjbwnwzsnlkgy. SÓ ADITIVA E IDEMPOTENTE: pode rodar de novo.
-- Depende de 20261227010000, 20261228010000 e 20261229010000 (já no ar); NÃO precisa rodá-las outra vez.
-- Colar no SQL Editor (não usar `supabase db push`).
--
--  1) financeiro_gastos: gastos lançados à mão no Admin (único ou todo mês).
--  2) financeiro_anuncios: gasto de anúncio por dia e conta. O mesmo dia e conta ATUALIZA, nunca soma de novo.
--  3) financeiro_chaves: chave que SÓ grava gasto de anúncio. Nasce VAZIA (desligado): ver "COMO LIGAR" no fim.
--  4) admin_financeiro (leitura), admin_gasto_salvar e admin_gasto_apagar: mesma trava da Receita
--     (receita_autorizado = sessão de admin ou chave temporária da senha).
-- Não mexe em acesso, preço, webhook nem nas funções admin_receita_*.
-- =============================================================================================
BEGIN;

DO $$ BEGIN
  IF to_regprocedure('public.receita_autorizado(text, text)') IS NULL OR to_regclass('public.uso_eventos') IS NULL THEN
    RAISE EXCEPTION 'Rode antes as migrações 20261227010000, 20261228010000 e 20261229010000 (setor Receita).';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.financeiro_gastos (
  id uuid PRIMARY KEY,                       -- vem do aparelho: salvar duas vezes o mesmo formulário não duplica
  dia date NOT NULL CHECK (dia BETWEEN DATE '2020-01-01' AND DATE '2100-12-31'),
  categoria text NOT NULL CHECK (categoria IN ('anuncio', 'ia', 'ferramenta', 'taxa', 'outro')),
  valor numeric(12, 2) NOT NULL CHECK (valor > 0 AND valor <= 1000000),
  moeda text NOT NULL CHECK (moeda IN ('BRL', 'USD', 'EUR', 'GBP')),
  observacao text CHECK (char_length(observacao) <= 200),
  todo_mes boolean NOT NULL DEFAULT false,   -- true = conta em todo mês, do mês de "dia" até "termina_em"
  termina_em date,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CHECK (termina_em IS NULL OR (todo_mes AND termina_em >= dia))
);

CREATE TABLE IF NOT EXISTS public.financeiro_anuncios (
  dia date NOT NULL,
  conta text NOT NULL CHECK (conta ~ '^[0-9]{5,25}$'),
  valor numeric(12, 2) NOT NULL CHECK (valor >= 0 AND valor <= 100000),
  moeda text NOT NULL CHECK (moeda IN ('BRL', 'USD', 'EUR', 'GBP')),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (dia, conta)
);

CREATE TABLE IF NOT EXISTS public.financeiro_chaves (
  hash text PRIMARY KEY CHECK (hash ~ '^[0-9a-f]{64}$'),   -- sha256 da chave; a chave em si nunca fica no banco
  nome text NOT NULL,
  ativa boolean NOT NULL DEFAULT true,
  criada_em timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.financeiro_gastos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financeiro_anuncios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.financeiro_chaves ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.financeiro_gastos, public.financeiro_anuncios, public.financeiro_chaves FROM public, anon, authenticated;

-- ---------- Gasto de anúncio (Jarvis) ----------
-- Só grava. Devolve true/false (gravou ou não) e nada do que está no banco.
CREATE OR REPLACE FUNCTION public.financeiro_gravar_anuncio(_chave text, _dia date, _conta text, _valor numeric, _moeda text)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
DECLARE
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_conta text := regexp_replace(btrim(coalesce(_conta, '')), '^act_', '');
  v_moeda text := upper(btrim(coalesce(_moeda, '')));
BEGIN
  IF length(coalesce(_chave, '')) <> 64 OR NOT EXISTS (
    SELECT 1 FROM public.financeiro_chaves k WHERE k.ativa AND k.hash = encode(extensions.digest(_chave, 'sha256'), 'hex')) THEN
    RETURN false;
  END IF;
  IF _dia IS NULL OR _dia > v_hoje + 1 OR _dia < v_hoje - 400 OR v_conta !~ '^[0-9]{5,25}$'
     OR _valor IS NULL OR NOT (_valor >= 0 AND _valor <= 100000) OR v_moeda NOT IN ('BRL', 'USD', 'EUR', 'GBP') THEN
    RETURN false;
  END IF;
  -- Teto de contas diferentes: chave vazada não enche a tabela.
  PERFORM pg_advisory_xact_lock(hashtext('financeiro_gravar_anuncio'));
  IF NOT EXISTS (SELECT 1 FROM public.financeiro_anuncios a WHERE a.conta = v_conta)
     AND (SELECT count(DISTINCT a.conta) FROM public.financeiro_anuncios a) >= 50 THEN
    RETURN false;
  END IF;
  INSERT INTO public.financeiro_anuncios (dia, conta, valor, moeda) VALUES (_dia, v_conta, round(_valor, 2), v_moeda)
  ON CONFLICT (dia, conta) DO UPDATE SET valor = excluded.valor, moeda = excluded.moeda, atualizado_em = now();
  RETURN true;
END;
$$;

-- ---------- Leitura do Financeiro ----------
CREATE OR REPLACE FUNCTION public.admin_financeiro(_admin_email text, _admin_password text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  v_ini date := (date_trunc('month', (now() AT TIME ZONE 'America/Sao_Paulo')::date) - interval '6 months')::date;
BEGIN
  IF NOT public.receita_autorizado(_admin_email, _admin_password) THEN RAISE EXCEPTION 'unauthorized'; END IF;
  RETURN (
    WITH rc AS (SELECT c.* FROM public.receita_cobrancas c WHERE NOT public.receita_eh_teste(c.email)),
    entradas AS (
      SELECT to_char(c.paga_em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM') AS mes, c.moeda, sum(c.valor) AS recebido, 0::numeric AS devolvido, count(*) AS qtd
        FROM rc c WHERE c.paga_em IS NOT NULL AND (c.paga_em AT TIME ZONE 'America/Sao_Paulo')::date >= v_ini GROUP BY 1, 2
      UNION ALL
      -- Reembolso e contestação saem do mês em que aconteceram (o recebido fica no mês em que entrou).
      SELECT to_char(c.devolvida_em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM'), c.moeda, 0, sum(c.valor), 0
        FROM rc c WHERE c.status IN ('reembolsada', 'contestada') AND (c.devolvida_em AT TIME ZONE 'America/Sao_Paulo')::date >= v_ini GROUP BY 1, 2
    )
    SELECT jsonb_build_object(
      'hoje', v_hoje,
      'meses', coalesce((SELECT jsonb_agg(jsonb_build_object('mes', x.mes, 'moeda', x.moeda, 'recebido', x.r, 'devolvido', x.d, 'qtd', x.q) ORDER BY x.mes, x.moeda)
                 FROM (SELECT e.mes, e.moeda, coalesce(sum(e.recebido), 0) r, coalesce(sum(e.devolvido), 0) d, sum(e.qtd) q FROM entradas e GROUP BY 1, 2) x), '[]'::jsonb),
      -- Último pagamento de assinatura de cada pessoa: diz se há assinatura na KawaiPay e o fim do período pago.
      'assinaturas', coalesce((SELECT jsonb_agg(jsonb_build_object('email', u.email, 'assinatura', u.assinatura IS NOT NULL, 'sku', u.produto_sku, 'fim_do_periodo', u.proxima_cobranca))
                 FROM (SELECT DISTINCT ON (lower(c.email)) lower(c.email) AS email, c.assinatura, c.produto_sku, c.proxima_cobranca
                         FROM rc c WHERE c.tipo IN ('primeira', 'renovacao') AND c.status = 'paga' ORDER BY lower(c.email), c.paga_em DESC) u), '[]'::jsonb),
      -- Recusadas dos últimos 30 dias de quem não pagou nada depois.
      'recusadas', coalesce((SELECT jsonb_agg(to_jsonb(r) ORDER BY r.quando DESC)
                 FROM (SELECT DISTINCT ON (lower(c.email)) lower(c.email) AS email, c.nome, c.valor, c.moeda, c.motivo_recusa AS motivo, c.criada_em AS quando
                         FROM rc c WHERE c.status = 'recusada' AND c.criada_em >= now() - interval '30 days'
                          AND NOT EXISTS (SELECT 1 FROM public.receita_cobrancas p WHERE lower(p.email) = lower(c.email) AND p.paga_em >= c.criada_em)
                        ORDER BY lower(c.email), c.criada_em DESC) r), '[]'::jsonb),
      'gastos', coalesce((SELECT jsonb_agg(jsonb_build_object('id', g.id, 'dia', g.dia, 'categoria', g.categoria, 'valor', g.valor, 'moeda', g.moeda,
                   'observacao', g.observacao, 'todo_mes', g.todo_mes, 'termina_em', g.termina_em) ORDER BY g.dia DESC, g.criado_em DESC) FROM public.financeiro_gastos g), '[]'::jsonb),
      'anuncios', coalesce((SELECT jsonb_agg(jsonb_build_object('mes', a.mes, 'moeda', a.moeda, 'conta', a.conta, 'valor', a.v) ORDER BY a.mes, a.conta)
                 FROM (SELECT to_char(dia, 'YYYY-MM') AS mes, moeda, conta, sum(valor) v FROM public.financeiro_anuncios GROUP BY 1, 2, 3) a), '[]'::jsonb),
      'anuncio_ligado', EXISTS (SELECT 1 FROM public.financeiro_chaves WHERE ativa),
      'anuncio_ultimo', (SELECT max(dia) FROM public.financeiro_anuncios),
      -- Gerações de verdade da IA (respostas do cache não custam). O custo é estimado na tela.
      'ia', coalesce((SELECT jsonb_agg(jsonb_build_object('mes', i.mes, 'acao', i.acao, 'n', i.n))
                 FROM (SELECT to_char(ocorreu_em AT TIME ZONE 'America/Sao_Paulo', 'YYYY-MM') AS mes, acao, count(*) n FROM public.uso_eventos
                        WHERE ia_gerada GROUP BY 1, 2) i), '[]'::jsonb),
      'ia_desde', (SELECT min(ocorreu_em) FROM public.uso_eventos)
    ));
END;
$$;

-- ---------- Gastos: incluir e editar ----------
-- _gasto: {id, dia, categoria, valor, moeda, observacao, todo_mes}.
-- _a_partir_de (só para gasto de todo mês que já existe): o que mudou vale a partir DESTE mês; os meses anteriores
-- ficam como estavam (o antigo termina no mês anterior e nasce outro com _novo_id).
CREATE OR REPLACE FUNCTION public.admin_gasto_salvar(_admin_email text, _admin_password text, _gasto jsonb, _a_partir_de date DEFAULT NULL, _novo_id uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_id uuid; v_dia date; v_valor numeric; v_obs text; v_todo boolean; v_mes date; v_antigo public.financeiro_gastos;
BEGIN
  IF NOT public.receita_autorizado(_admin_email, _admin_password) THEN RAISE EXCEPTION 'unauthorized'; END IF;
  BEGIN
    v_id := (_gasto->>'id')::uuid; v_dia := (_gasto->>'dia')::date; v_valor := round((_gasto->>'valor')::numeric, 2);
    v_todo := coalesce((_gasto->>'todo_mes')::boolean, false);
  EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'gasto_invalido';
  END;
  v_obs := nullif(btrim(coalesce(_gasto->>'observacao', '')), '');
  IF v_id IS NULL OR v_dia IS NULL OR v_dia NOT BETWEEN DATE '2020-01-01' AND DATE '2100-12-31' OR v_valor IS NULL OR NOT (v_valor > 0 AND v_valor <= 1000000)
     OR coalesce(_gasto->>'categoria', '') NOT IN ('anuncio', 'ia', 'ferramenta', 'taxa', 'outro')
     OR coalesce(_gasto->>'moeda', '') NOT IN ('BRL', 'USD', 'EUR', 'GBP') OR char_length(coalesce(v_obs, '')) > 200 THEN
    RAISE EXCEPTION 'gasto_invalido';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('financeiro_gastos'));
  SELECT * INTO v_antigo FROM public.financeiro_gastos WHERE id = v_id;
  IF NOT FOUND AND (SELECT count(*) FROM public.financeiro_gastos) >= 5000 THEN RAISE EXCEPTION 'gasto_limite'; END IF;

  v_mes := date_trunc('month', _a_partir_de)::date;
  IF v_antigo.id IS NOT NULL AND v_antigo.todo_mes AND v_mes IS NOT NULL AND _novo_id IS NOT NULL AND _novo_id <> v_id AND v_antigo.dia < v_mes THEN
    -- Repetiu o pedido (internet caiu na volta): o novo já existe. Não cria outro; grava o que veio agora (pode ter sido corrigido).
    IF EXISTS (SELECT 1 FROM public.financeiro_gastos WHERE id = _novo_id) THEN
      UPDATE public.financeiro_gastos SET categoria = _gasto->>'categoria', valor = v_valor, moeda = _gasto->>'moeda', observacao = v_obs, todo_mes = v_todo,
             termina_em = CASE WHEN v_todo THEN termina_em END, atualizado_em = now() WHERE id = _novo_id;
      RETURN _novo_id;
    END IF;
    INSERT INTO public.financeiro_gastos (id, dia, categoria, valor, moeda, observacao, todo_mes, termina_em)
    VALUES (_novo_id, greatest(v_dia, v_mes), _gasto->>'categoria', v_valor, _gasto->>'moeda', v_obs, v_todo,
            CASE WHEN v_todo AND v_antigo.termina_em >= greatest(v_dia, v_mes) THEN v_antigo.termina_em END);
    UPDATE public.financeiro_gastos SET termina_em = v_mes - 1, atualizado_em = now() WHERE id = v_id;
    RETURN _novo_id;
  END IF;

  INSERT INTO public.financeiro_gastos AS g (id, dia, categoria, valor, moeda, observacao, todo_mes)
  VALUES (v_id, v_dia, _gasto->>'categoria', v_valor, _gasto->>'moeda', v_obs, v_todo)
  ON CONFLICT (id) DO UPDATE SET dia = excluded.dia, categoria = excluded.categoria, valor = excluded.valor, moeda = excluded.moeda,
    observacao = excluded.observacao, todo_mes = excluded.todo_mes, atualizado_em = now(),
    termina_em = CASE WHEN excluded.todo_mes AND g.termina_em >= excluded.dia THEN g.termina_em END;
  RETURN v_id;
END;
$$;

-- _parar = true: gasto de todo mês deixa de contar a partir do mês que vem (o histórico fica). false: apaga de vez.
CREATE OR REPLACE FUNCTION public.admin_gasto_apagar(_admin_email text, _admin_password text, _id uuid, _parar boolean DEFAULT false)
RETURNS boolean LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_fim date := (date_trunc('month', (now() AT TIME ZONE 'America/Sao_Paulo')::date) + interval '1 month' - interval '1 day')::date;
BEGIN
  IF NOT public.receita_autorizado(_admin_email, _admin_password) THEN RAISE EXCEPTION 'unauthorized'; END IF;
  IF coalesce(_parar, false) THEN
    UPDATE public.financeiro_gastos SET termina_em = v_fim, atualizado_em = now()
     WHERE id = _id AND todo_mes AND dia <= v_fim AND (termina_em IS NULL OR termina_em > v_fim);
    RETURN FOUND;
  END IF;
  DELETE FROM public.financeiro_gastos WHERE id = _id;
  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.financeiro_gravar_anuncio(text, date, text, numeric, text), public.admin_financeiro(text, text),
  public.admin_gasto_salvar(text, text, jsonb, date, uuid), public.admin_gasto_apagar(text, text, uuid, boolean) FROM public;
GRANT EXECUTE ON FUNCTION public.financeiro_gravar_anuncio(text, date, text, numeric, text), public.admin_financeiro(text, text),
  public.admin_gasto_salvar(text, text, jsonb, date, uuid), public.admin_gasto_apagar(text, text, uuid, boolean) TO anon, authenticated;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- COMO LIGAR O GASTO AUTOMÁTICO DE ANÚNCIO (só com o ok do dono; nenhuma chave foi criada):
--   1. Gerar no Mac uma chave aleatória de 32 bytes em hexadecimal (64 letras) e guardá-la no Chaveiro.
--   2. Calcular o sha256 dela e gravar SÓ o hash: INSERT INTO public.financeiro_chaves (hash, nome) VALUES ('<hash>', 'jarvis');
--   3. Uma vez por dia e por conta de anúncio do FC (nunca as do KawaiTrack), o Jarvis chama a RPC financeiro_gravar_anuncio
--      com _chave, _dia, _conta, _valor e _moeda. Repetir o mesmo dia corrige o valor.
--   Desligar: UPDATE public.financeiro_chaves SET ativa = false;
--
-- VOLTAR ATRÁS (apaga os gastos lançados; exporte antes se quiser guardar):
--   DROP FUNCTION IF EXISTS public.admin_financeiro(text, text), public.admin_gasto_salvar(text, text, jsonb, date, uuid),
--     public.admin_gasto_apagar(text, text, uuid, boolean), public.financeiro_gravar_anuncio(text, date, text, numeric, text);
--   DROP TABLE IF EXISTS public.financeiro_gastos, public.financeiro_anuncios, public.financeiro_chaves;
