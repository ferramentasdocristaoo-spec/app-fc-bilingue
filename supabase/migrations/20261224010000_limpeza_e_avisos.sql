-- 2026-12-24 · Noé (Tecnologia) · Limpeza de quem não renovou + avisos antes da exclusão + e-mails da assinatura.
-- Regra do dono (24/12/2026): para QUALQUER plano (mensal, 3, 6, 12 meses, BR e gringa), quando o acesso termina
-- (approved_emails.expires_at) e a pessoa não renova, espera-se 30 dias; depois disso o cliente é apagado de vez
-- (cadastro e dados). Ex.: anual comprado em 12/12/2026 → vence 12/12/2027 → sem renovar até 12/01/2028, apaga.
-- Antes de apagar saem 3 avisos por e-mail (faltando 15, 7 e 1 dia), pela fila do Resend que já existe.
--
-- MIGRAÇÃO ADITIVA E IDEMPOTENTE. Rodar no SQL Editor do projeto FC-Bilingue (rwyyggtsjbwnwzsnlkgy) ANTES de
-- publicar as funções purchase-webhook e email-send novas. Pode rodar de novo.
--
-- TUDO NASCE DESLIGADO: o agendador diário só SIMULA (registra quantos seriam apagados, sem apagar nada) e não
-- manda aviso nenhum. Ligar só com o "confirma" do dono, com o comando do fim deste arquivo.
--
-- O que cria/muda:
--  1) email_envios / email_modelos / email_automaticos aceitam os modelos novos (suspensa, reativada, atrasada,
--     aviso_exclusao_15/_7/_1), a origem "automatico" (avisos) e o status "cancelado" (aviso que não precisou sair).
--  2) limpeza_config: liga/desliga (apagar e avisos), dias de espera (30) e trava de quantidade por dia.
--  3) limpeza_registros: auditoria de cada rodada (quando, modo, quantos, hash SHA-256 do e-mail). Sem dado pessoal.
--  4) limpar_clientes_vencidos(p_dias, p_simular): simula (padrão) ou apaga.
--  5) limpeza_avisos_pendentes(): quem deve receber aviso (lida pela função email-send).
--  6) limpeza_diaria() + pg_cron "fc-limpeza-diaria" (09:00 de Brasília).
-- Tudo com RLS ligada e SEM política pública: só service_role (funções) e o dono no SQL Editor.

BEGIN;

-- ---------- 1) modelos, origem e status novos na fila de e-mail ----------
ALTER TABLE public.email_envios DROP CONSTRAINT IF EXISTS email_envios_tipo_check;
ALTER TABLE public.email_envios ADD CONSTRAINT email_envios_tipo_check CHECK (tipo IN (
  'boas_vindas', 'renovacao', 'cancelamento', 'suspensa', 'reativada', 'atrasada',
  'aviso_exclusao_15', 'aviso_exclusao_7', 'aviso_exclusao_1', 'livre'));
ALTER TABLE public.email_envios DROP CONSTRAINT IF EXISTS email_envios_origem_check;
ALTER TABLE public.email_envios ADD CONSTRAINT email_envios_origem_check CHECK (origem IN ('venda', 'admin', 'reenvio', 'automatico'));
ALTER TABLE public.email_envios DROP CONSTRAINT IF EXISTS email_envios_status_check;
ALTER TABLE public.email_envios ADD CONSTRAINT email_envios_status_check CHECK (status IN (
  'na_fila', 'enviando', 'enviado', 'atrasado', 'entregue', 'aberto', 'clicado', 'devolvido', 'falhou', 'spam', 'cancelado'));
ALTER TABLE public.email_modelos DROP CONSTRAINT IF EXISTS email_modelos_modelo_check;
ALTER TABLE public.email_modelos ADD CONSTRAINT email_modelos_modelo_check CHECK (modelo IN (
  'boas_vindas', 'renovacao', 'cancelamento', 'suspensa', 'reativada', 'atrasada',
  'aviso_exclusao_15', 'aviso_exclusao_7', 'aviso_exclusao_1'));
ALTER TABLE public.email_automaticos DROP CONSTRAINT IF EXISTS email_automaticos_modelo_check;
ALTER TABLE public.email_automaticos ADD CONSTRAINT email_automaticos_modelo_check CHECK (modelo IN (
  'boas_vindas', 'renovacao', 'cancelamento', 'suspensa', 'reativada', 'atrasada'));
-- Suspensa e reativada são transacionais: ligadas. Atrasada: desligada (a cobrança da KawaiPay já avisa).
INSERT INTO public.email_automaticos (modelo, ativo) VALUES ('suspensa', true), ('reativada', true), ('atrasada', false)
ON CONFLICT (modelo) DO NOTHING;
-- Avisos de exclusão por pessoa (achar rápido os que estão na fila para cancelar quando a pessoa renova).
CREATE INDEX IF NOT EXISTS email_envios_avisos_idx ON public.email_envios (lower(para)) WHERE tipo LIKE 'aviso_exclusao%';

-- ---------- 2) configuração (uma linha só) ----------
CREATE TABLE IF NOT EXISTS public.limpeza_config (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  -- Dias de espera depois do vencimento. Mais de 15, para caber o primeiro aviso.
  dias integer NOT NULL DEFAULT 30 CHECK (dias BETWEEN 16 AND 3650),
  apagar_ligado boolean NOT NULL DEFAULT false,
  avisos_ligados boolean NOT NULL DEFAULT false,
  -- Quando os avisos foram ligados: quem já estava vencido há muito tempo ganha 15 dias a partir daqui
  -- (ninguém é apagado sem ter recebido os 3 avisos).
  avisos_ligados_em timestamptz,
  -- Trava: se numa rodada aparecerem mais do que isto para apagar, não apaga nada e registra "abortado".
  limite_por_dia integer NOT NULL DEFAULT 200 CHECK (limite_por_dia BETWEEN 1 AND 10000),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_por text
);
INSERT INTO public.limpeza_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;
-- Revisão 24/12: apagar só com os avisos ligados e a data de ligar preenchida (ninguém sai sem aviso).
ALTER TABLE public.limpeza_config DROP CONSTRAINT IF EXISTS limpeza_config_apagar_com_avisos;
ALTER TABLE public.limpeza_config ADD CONSTRAINT limpeza_config_apagar_com_avisos
  CHECK (NOT apagar_ligado OR (avisos_ligados AND avisos_ligados_em IS NOT NULL));
ALTER TABLE public.limpeza_config ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.limpeza_config FROM anon, authenticated;

-- ---------- 3) auditoria (sem dado pessoal: só o hash SHA-256 do e-mail em minúsculas) ----------
CREATE TABLE IF NOT EXISTS public.limpeza_registros (
  id bigint GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY,
  executado_em timestamptz NOT NULL DEFAULT now(),
  modo text NOT NULL CHECK (modo IN ('simulacao', 'apagou', 'abortado')),
  origem text NOT NULL DEFAULT 'manual' CHECK (origem IN ('manual', 'agendador')),
  dias integer NOT NULL,
  quantidade integer NOT NULL,
  email_hashes text[] NOT NULL DEFAULT '{}',
  -- Contagens (linhas apagadas por tabela, mantidos por motivo). Nunca e-mail, nome ou conteúdo.
  detalhe jsonb
);
CREATE INDEX IF NOT EXISTS limpeza_registros_quando_idx ON public.limpeza_registros (executado_em DESC);
ALTER TABLE public.limpeza_registros ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.limpeza_registros FROM anon, authenticated;

-- ---------- 4) quem está vencido, quando será apagado e por que alguém fica ----------
-- Prazo da exclusão: vencimento + dias. Com os avisos ligados, nunca antes de 15 dias depois de ligar.
CREATE OR REPLACE FUNCTION public.limpeza_prazo(p_expires timestamptz, p_dias integer)
RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT CASE
    WHEN c.avisos_ligados AND c.avisos_ligados_em IS NOT NULL
      THEN greatest(p_expires + make_interval(days => p_dias), c.avisos_ligados_em + interval '15 days')
    ELSE p_expires + make_interval(days => p_dias)
  END
  FROM public.limpeza_config c WHERE c.id = 1;
$$;

-- Todos os vencidos, UMA linha por e-mail (minúsculo): a pessoa só conta como vencida se TODAS as linhas dela
-- estão vencidas (há linhas antigas com maiúscula ao lado da atual; ver 20261202010000_email_sem_maiuscula.sql).
-- Situação:
--   apagar · mantido_admin (e-mail de admin) · mantido_livraria (comprou e-book da Livraria, compra vitalícia:
--   decisão do dono pendente) · mantido_pagamento_recente (houve pagamento perto/depois do vencimento e a
--   validade não andou: algo falhou, precisa olhar à mão) · aguardando_aviso (com os avisos ligados, o aviso
--   de 1 dia ainda não saiu para este vencimento: não apaga sem avisar).
-- Linha sem validade (acesso manual/vitalício) tira a pessoa da lista.
CREATE OR REPLACE FUNCTION public.limpeza_vencidos(p_dias integer)
RETURNS TABLE (email text, plan text, sku text, expires_at timestamptz, prazo timestamptz, situacao text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  WITH pessoas AS (
    SELECT lower(a.email) AS email,
           (array_agg(a.plan ORDER BY a.expires_at DESC))[1] AS plan,
           (array_agg(a.sku ORDER BY a.expires_at DESC))[1] AS sku,
           max(a.expires_at) AS expires_at
      FROM public.approved_emails a
     GROUP BY lower(a.email)
    HAVING bool_and(a.expires_at IS NOT NULL) AND max(a.expires_at) < now()
  )
  SELECT p.email, p.plan, p.sku, p.expires_at, public.limpeza_prazo(p.expires_at, p_dias),
    CASE
      WHEN EXISTS (SELECT 1 FROM public.admin_users u WHERE lower(u.email) = p.email) THEN 'mantido_admin'
      WHEN EXISTS (SELECT 1 FROM public.library_entitlements l WHERE lower(l.email) = p.email) THEN 'mantido_livraria'
      WHEN EXISTS (SELECT 1 FROM public.purchase_webhook_eventos e
                    WHERE lower(e.email) = p.email
                      AND e.evento IN ('compra_aprovada', 'assinatura_renovada', 'assinatura_reativada')
                      AND e.created_at >= p.expires_at - interval '3 days') THEN 'mantido_pagamento_recente'
      WHEN (SELECT c.avisos_ligados FROM public.limpeza_config c WHERE c.id = 1)
       AND public.limpeza_prazo(p.expires_at, p_dias) <= now()
       AND NOT EXISTS (SELECT 1 FROM public.email_envios en
                        WHERE lower(en.para) = p.email AND en.tipo = 'aviso_exclusao_1'
                          AND en.criado_em >= p.expires_at
                          AND en.status NOT IN ('na_fila', 'enviando', 'cancelado')) THEN 'aguardando_aviso'
      ELSE 'apagar'
    END
  FROM pessoas p;
$$;

CREATE OR REPLACE FUNCTION public.limpeza_mascarar(p_email text)
RETURNS text
LANGUAGE sql IMMUTABLE
SET search_path = public, pg_temp
AS $$
  SELECT left(split_part(p_email, '@', 1), 2) || '***@' || left(split_part(p_email, '@', 2), 1) || '***'
         || coalesce('.' || nullif(substring(split_part(p_email, '@', 2) from '\.([^.]+)$'), ''), '');
$$;

-- ---------- 5) a limpeza ----------
-- p_simular = true (padrão): só devolve a lista (contagem + e-mails mascarados) e registra a simulação.
-- p_simular = false: apaga de vez quem passou do prazo. email_envios fica como prova, sem endereço, nome nem conteúdo.
CREATE OR REPLACE FUNCTION public.limpar_clientes_vencidos(p_dias integer DEFAULT 30, p_simular boolean DEFAULT true, p_origem text DEFAULT 'manual')
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cfg public.limpeza_config;
  v_lista text[];
  v_mantidos jsonb;
  v_proximos integer;
  v_e text;
  v_hash text;
  v_hashes text[] := '{}';
  v_uids uuid[];
  v_n integer;
  v_cont jsonb := '{}'::jsonb;
  v_res jsonb;
BEGIN
  IF p_dias IS NULL OR p_dias < 16 THEN RAISE EXCEPTION 'p_dias deve ser 16 ou mais (cabe o aviso de 15 dias)'; END IF;
  IF p_origem NOT IN ('manual', 'agendador') THEN p_origem := 'manual'; END IF;
  -- Uma rodada por vez.
  PERFORM pg_advisory_xact_lock(hashtext('fc_limpeza_clientes'));
  SELECT * INTO v_cfg FROM public.limpeza_config WHERE id = 1;
  -- Apagar de verdade só com a limpeza ligada e com os mesmos dias da configuração (os avisos usam esses dias).
  IF NOT p_simular AND NOT coalesce(v_cfg.apagar_ligado, false) THEN RAISE EXCEPTION 'limpeza desligada (limpeza_config.apagar_ligado)'; END IF;
  IF NOT p_simular AND p_dias <> v_cfg.dias THEN RAISE EXCEPTION 'p_dias (%) diferente de limpeza_config.dias (%)', p_dias, v_cfg.dias; END IF;

  SELECT coalesce(array_agg(v.email ORDER BY v.prazo), '{}') INTO v_lista
    FROM public.limpeza_vencidos(p_dias) v WHERE v.situacao = 'apagar' AND v.prazo <= now();
  SELECT coalesce(jsonb_object_agg(situacao, n), '{}'::jsonb) INTO v_mantidos
    FROM (SELECT situacao, count(*) n FROM public.limpeza_vencidos(p_dias) WHERE situacao <> 'apagar' GROUP BY 1) x;
  SELECT count(*) INTO v_proximos FROM public.limpeza_vencidos(p_dias) v
   WHERE v.situacao = 'apagar' AND v.prazo > now() AND v.prazo <= now() + interval '30 days';

  SELECT coalesce(array_agg(encode(sha256(convert_to(x, 'UTF8')), 'hex')), '{}') INTO v_hashes FROM unnest(v_lista) x;

  v_res := jsonb_build_object(
    'simulado', p_simular, 'dias', p_dias, 'quantidade', cardinality(v_lista),
    'emails', (SELECT coalesce(jsonb_agg(public.limpeza_mascarar(x)), '[]'::jsonb) FROM unnest(v_lista) x),
    'mantidos', v_mantidos, 'prazo_nos_proximos_30_dias', v_proximos,
    'apagar_ligado', coalesce(v_cfg.apagar_ligado, false), 'avisos_ligados', coalesce(v_cfg.avisos_ligados, false));

  IF p_simular THEN
    INSERT INTO public.limpeza_registros (modo, origem, dias, quantidade, email_hashes, detalhe)
    VALUES ('simulacao', p_origem, p_dias, cardinality(v_lista), v_hashes,
            jsonb_build_object('mantidos', v_mantidos, 'prazo_nos_proximos_30_dias', v_proximos));
    RETURN v_res;
  END IF;

  -- Trava de segurança: quantidade fora do normal (ex.: validade gravada errada em massa) não apaga nada.
  IF cardinality(v_lista) > coalesce(v_cfg.limite_por_dia, 200) THEN
    INSERT INTO public.limpeza_registros (modo, origem, dias, quantidade, email_hashes, detalhe)
    VALUES ('abortado', p_origem, p_dias, cardinality(v_lista), v_hashes,
            jsonb_build_object('motivo', 'acima_do_limite', 'limite', v_cfg.limite_por_dia, 'mantidos', v_mantidos));
    RETURN v_res || jsonb_build_object('abortado', true, 'motivo', 'acima_do_limite', 'limite', v_cfg.limite_por_dia);
  END IF;

  FOREACH v_e IN ARRAY v_lista LOOP
   BEGIN  -- cada pessoa por conta própria: um erro não desfaz as outras nem a rodada
    -- Tranca as linhas da pessoa e confere de novo: quem renovou agora (webhook no meio da rodada) fica.
    PERFORM 1 FROM public.approved_emails WHERE lower(email) = v_e FOR UPDATE;
    IF EXISTS (SELECT 1 FROM public.approved_emails WHERE lower(email) = v_e AND (expires_at IS NULL OR expires_at >= now())) THEN
      v_cont := v_cont || jsonb_build_object('pulados_renovaram', coalesce((v_cont->>'pulados_renovaram')::int, 0) + 1);
      CONTINUE;
    END IF;
    v_hash := encode(sha256(convert_to(v_e, 'UTF8')), 'hex');
    SELECT coalesce(array_agg(id), '{}') INTO v_uids FROM auth.users WHERE lower(email) = v_e;

    -- Dados ligados à conta (login do Supabase Auth).
    DELETE FROM public.user_journey_notes WHERE user_id = ANY(v_uids);
    GET DIAGNOSTICS v_n = ROW_COUNT; v_cont := v_cont || jsonb_build_object('user_journey_notes', coalesce((v_cont->>'user_journey_notes')::int, 0) + v_n);
    DELETE FROM public.user_journey_progress WHERE user_id = ANY(v_uids);
    GET DIAGNOSTICS v_n = ROW_COUNT; v_cont := v_cont || jsonb_build_object('user_journey_progress', coalesce((v_cont->>'user_journey_progress')::int, 0) + v_n);
    -- Tabelas de entregas ainda não publicadas (mural com autoria, púlpito compartilhado, pagamentos): só se existirem.
    IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'prayer_requests' AND column_name = 'author_id') THEN
      EXECUTE 'DELETE FROM public.prayer_requests WHERE author_id = ANY($1)' USING v_uids;
      GET DIAGNOSTICS v_n = ROW_COUNT; v_cont := v_cont || jsonb_build_object('prayer_requests', coalesce((v_cont->>'prayer_requests')::int, 0) + v_n);
    END IF;
    IF to_regclass('public.shared_sermons') IS NOT NULL THEN
      EXECUTE 'DELETE FROM public.shared_sermons WHERE owner_user_id = ANY($1)' USING v_uids;
      GET DIAGNOSTICS v_n = ROW_COUNT; v_cont := v_cont || jsonb_build_object('shared_sermons', coalesce((v_cont->>'shared_sermons')::int, 0) + v_n);
    END IF;
    IF to_regclass('public.pagamentos') IS NOT NULL THEN
      EXECUTE 'DELETE FROM public.pagamentos WHERE lower(email) = $1' USING v_e;
      GET DIAGNOSTICS v_n = ROW_COUNT; v_cont := v_cont || jsonb_build_object('pagamentos', coalesce((v_cont->>'pagamentos')::int, 0) + v_n);
    END IF;

    -- Dados ligados ao e-mail.
    DELETE FROM public.push_inscricoes WHERE lower(email) = v_e;
    GET DIAGNOSTICS v_n = ROW_COUNT; v_cont := v_cont || jsonb_build_object('push_inscricoes', coalesce((v_cont->>'push_inscricoes')::int, 0) + v_n);
    DELETE FROM public.usage_logs WHERE lower(email) = v_e;
    GET DIAGNOSTICS v_n = ROW_COUNT; v_cont := v_cont || jsonb_build_object('usage_logs', coalesce((v_cont->>'usage_logs')::int, 0) + v_n);
    DELETE FROM public.purchase_webhook_eventos WHERE lower(email) = v_e;
    GET DIAGNOSTICS v_n = ROW_COUNT; v_cont := v_cont || jsonb_build_object('purchase_webhook_eventos', coalesce((v_cont->>'purchase_webhook_eventos')::int, 0) + v_n);
    DELETE FROM public.library_entitlements WHERE lower(email) = v_e;  -- (quem tem Livraria nem entra na lista)

    -- E-mails enviados: a linha fica como prova (quando, tipo, status, motivo), sem endereço, nome nem conteúdo.
    UPDATE public.email_eventos ev
       SET detalhe = ev.detalhe #- '{clique,ip}' #- '{clique,navegador}' #- '{abertura,ip}' #- '{abertura,navegador}'
                                #- '{bounce,mensagem}' #- '{bounce,diagnostico}' #- '{motivo}'
      FROM public.email_envios en
     WHERE ev.envio_id = en.id AND lower(en.para) = v_e AND ev.detalhe IS NOT NULL;
    INSERT INTO public.email_eventos (envio_id, tipo, ocorreu_em, origem, detalhe)
    SELECT en.id, 'anonimizado', now(), 'sistema', jsonb_build_object('motivo', 'cliente_excluido', 'email_hash', v_hash)
      FROM public.email_envios en WHERE lower(en.para) = v_e;
    UPDATE public.email_envios
       SET para = 'excluido-' || left(v_hash, 16) || '@anonimo.invalid', nome = NULL, assunto = tipo, erro = NULL,
           conteudo = jsonb_build_object('anonimizado', true), assunto_enviado = NULL, html_enviado = NULL, texto_enviado = NULL,
           -- Envio manual: some a observação livre do admin (pode ter dado pessoal); fica o motivo escolhido.
           motivo = CASE WHEN origem IN ('admin', 'reenvio') THEN split_part(motivo, ' — ', 1) ELSE motivo END,
           chave = CASE WHEN chave IS NULL THEN NULL ELSE 'anon:' || id END,
           status = CASE WHEN status IN ('na_fila', 'enviando') THEN 'cancelado' ELSE status END,
           atualizado_em = now()
     WHERE lower(para) = v_e;
    GET DIAGNOSTICS v_n = ROW_COUNT; v_cont := v_cont || jsonb_build_object('email_envios_anonimizados', coalesce((v_cont->>'email_envios_anonimizados')::int, 0) + v_n);

    -- Cadastro.
    DELETE FROM public.approved_emails WHERE lower(email) = v_e;
    GET DIAGNOSTICS v_n = ROW_COUNT; v_cont := v_cont || jsonb_build_object('approved_emails', coalesce((v_cont->>'approved_emails')::int, 0) + v_n);
    DELETE FROM auth.users WHERE id = ANY(v_uids);
    GET DIAGNOSTICS v_n = ROW_COUNT; v_cont := v_cont || jsonb_build_object('auth_users', coalesce((v_cont->>'auth_users')::int, 0) + v_n);
    v_cont := v_cont || jsonb_build_object('clientes_apagados', coalesce((v_cont->>'clientes_apagados')::int, 0) + 1);
   EXCEPTION WHEN OTHERS THEN
    -- Só o código do erro (a mensagem pode trazer o e-mail). A pessoa fica para a próxima rodada.
    v_cont := v_cont || jsonb_build_object('erros', coalesce((v_cont->'erros'), '[]'::jsonb) || to_jsonb(SQLSTATE));
   END;
  END LOOP;

  INSERT INTO public.limpeza_registros (modo, origem, dias, quantidade, email_hashes, detalhe)
  VALUES ('apagou', p_origem, p_dias, cardinality(v_lista), v_hashes,
          jsonb_build_object('linhas', v_cont, 'mantidos', v_mantidos, 'prazo_nos_proximos_30_dias', v_proximos));
  RETURN v_res || jsonb_build_object('linhas', v_cont);
END;
$$;

-- ---------- 6) quem recebe aviso hoje (lido pela email-send, ação "avisos_exclusao") ----------
-- Só com a limpeza E os avisos ligados (aviso de exclusão sem exclusão de verdade seria mentira).
-- Devolve quem será apagado nos próximos 15 dias e quem já passou do prazo sem o aviso final ter saído
-- (aguardando_aviso: recebe o aviso de 1 dia e só é apagado na rodada seguinte); a email-send escolhe o
-- aviso (15, 7 ou 1) e a fila não repete.
CREATE OR REPLACE FUNCTION public.limpeza_avisos_pendentes()
RETURNS TABLE (email text, plan text, sku text, expires_at timestamptz, prazo timestamptz, idioma text)
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT v.email, v.plan, v.sku, v.expires_at, v.prazo,
    coalesce(
      (SELECT en.idioma FROM public.email_envios en WHERE lower(en.para) = v.email AND en.tipo <> 'livre' ORDER BY en.id DESC LIMIT 1),
      (SELECT p.lang FROM public.push_inscricoes p WHERE lower(p.email) = v.email ORDER BY p.atualizado_em DESC NULLS LAST LIMIT 1))
  FROM public.limpeza_config c
  CROSS JOIN LATERAL public.limpeza_vencidos(c.dias) v
  WHERE c.id = 1 AND c.avisos_ligados AND c.apagar_ligado
    AND ((v.situacao = 'apagar' AND v.prazo > now() AND v.prazo <= now() + interval '15 days') OR v.situacao = 'aguardando_aviso');
$$;

-- ---------- 7) rodada diária (agendador) ----------
-- Desligado: só simula e registra. Ligado: manda os avisos do dia (pela email-send) e apaga quem passou do prazo.
CREATE OR REPLACE FUNCTION public.limpeza_diaria()
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_cfg public.limpeza_config;
  v_res jsonb;
  v_avisos boolean := false;
BEGIN
  SELECT * INTO v_cfg FROM public.limpeza_config WHERE id = 1;
  IF NOT FOUND THEN RETURN jsonb_build_object('erro', 'sem_config'); END IF;
  IF v_cfg.avisos_ligados AND v_cfg.apagar_ligado
     AND EXISTS (SELECT 1 FROM vault.decrypted_secrets WHERE name = 'email_cron_secret') THEN
    PERFORM net.http_post(
      url := 'https://rwyyggtsjbwnwzsnlkgy.supabase.co/functions/v1/email-send',
      headers := jsonb_build_object('Content-Type', 'application/json',
        'x-email-cron', (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'email_cron_secret' LIMIT 1)),
      body := '{"acao":"avisos_exclusao"}'::jsonb,
      timeout_milliseconds := 60000);
    v_avisos := true;
  END IF;
  -- Falha na limpeza não desfaz o pedido de avisos do dia.
  BEGIN
    v_res := public.limpar_clientes_vencidos(v_cfg.dias, NOT v_cfg.apagar_ligado, 'agendador');
  EXCEPTION WHEN OTHERS THEN
    v_res := jsonb_build_object('erro', SQLSTATE);
  END;
  RETURN v_res || jsonb_build_object('avisos_pedidos', v_avisos);
END;
$$;

REVOKE ALL ON FUNCTION public.limpeza_prazo(timestamptz, integer) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.limpeza_vencidos(integer) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.limpeza_mascarar(text) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.limpar_clientes_vencidos(integer, boolean, text) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.limpeza_avisos_pendentes() FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.limpeza_diaria() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.limpeza_avisos_pendentes() TO service_role;
-- limpar_clientes_vencidos: sem GRANT a ninguém (só o dono no SQL Editor e o agendador, que rodam como postgres).
REVOKE ALL ON FUNCTION public.limpar_clientes_vencidos(integer, boolean, text) FROM service_role;

-- ---------- 8) agendador diário: 12:00 UTC = 09:00 de Brasília ----------
-- Enquanto limpeza_config estiver desligada, ele SÓ SIMULA (registra em limpeza_registros) e não manda aviso.
DO $$
BEGIN
  PERFORM cron.unschedule('fc-limpeza-diaria') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'fc-limpeza-diaria');
  PERFORM cron.schedule('fc-limpeza-diaria', '0 12 * * *', 'SELECT public.limpeza_diaria();');
END $$;

COMMIT;

-- ===================== Conferir =====================
-- Simulação de hoje (não apaga nada):
--   SELECT public.limpar_clientes_vencidos(30, true);
-- Últimas rodadas:
--   SELECT executado_em, modo, origem, quantidade, detalhe FROM public.limpeza_registros ORDER BY id DESC LIMIT 10;
-- Quem está vencido e quando seria apagado (mascarado):
--   SELECT public.limpeza_mascarar(email), plan, expires_at, prazo, situacao FROM public.limpeza_vencidos(30) ORDER BY prazo;
--
-- ===================== LIGAR (só com o "confirma" do dono) =====================
-- Liga avisos e exclusão juntos. Quem já está vencido há mais de 15 dias ganha 15 dias a partir de agora
-- (recebe os 3 avisos antes). As funções purchase-webhook e email-send novas precisam estar publicadas.
--   UPDATE public.limpeza_config SET apagar_ligado = true, avisos_ligados = true, avisos_ligados_em = now(),
--          atualizado_em = now(), atualizado_por = 'dono' WHERE id = 1;
-- Desligar (desliga os dois; a data de ligar fica para a carência valer se religar):
--   UPDATE public.limpeza_config SET apagar_ligado = false, avisos_ligados = false, atualizado_em = now() WHERE id = 1;
-- Ao religar depois de um tempo desligado, use avisos_ligados_em = now() de novo (dá 15 dias a quem venceu nesse meio-tempo).
