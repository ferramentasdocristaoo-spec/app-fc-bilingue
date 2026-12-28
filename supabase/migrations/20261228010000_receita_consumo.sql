-- =============================================================================================
-- 2026-12-28 · FC bilíngue — Receita, ETAPA 2: CONSUMO de cada cliente (ficha completa). Jafé.
-- Projeto Supabase rwyyggtsjbwnwzsnlkgy. MIGRAÇÃO SÓ ADITIVA E IDEMPOTENTE: pode rodar de novo.
-- Rodar DEPOIS de 20261227010000_receita.sql. Colar no SQL Editor (não usar `supabase db push`).
--
-- O que cria:
--  1) uso_eventos: registro MÍNIMO do que a pessoa FEZ no app e quando (esboço montado, PDF, versículo
--     analisado, capítulo concluído, pedido no Mural…) e as sessões (aparelho + duração aproximada).
--     PRIVACIDADE (LGPD, conteúdo religioso é dado sensível): NUNCA guarda conteúdo — nem tema de sermão,
--     nem texto de anotação, nem pedido de oração, nem versículo buscado. O único "detalhe" aceito é o
--     capítulo da Jornada concluído, no formato livro:capítulo (ex.: genesis:5); qualquer outra coisa vira NULL.
--  2) registrar_uso(_email, _eventos): o app grava por aqui (anon/authenticated). O e-mail vem da SESSÃO
--     (JWT) quando existe; sem sessão (login antigo só por e-mail) usa o informado, mas só se ele tiver
--     acesso liberado e dentro da validade. Limite: 20 por chamada, 120 por 10 min e 600 por dia por e-mail
--     (com trava por pessoa). Nunca dá erro para o app (dado ruim é ignorado). Prazo de guarda: 13 meses.
--     LIMITE CONHECIDO: sem sessão (login antigo só por e-mail) não dá para provar que é a própria pessoa;
--     quem souber o e-mail de um cliente pode inventar uso para ele (nunca acesso nem dinheiro). A ficha marca
--     isso como "registrado pelo aparelho". Resolve de vez quando o login passar a ter sessão (magic link/senha).
--  3) admin_receita_consumo(...): leitura para a ficha do cliente (SÓ pela sessão de admin, is_session_admin, como as outras admin_receita_*).
--  4) Gatilhos: apagar o cadastro (limpeza de 30 dias ou exclusão da conta) apaga o uso junto;
--     trocar o e-mail leva o uso junto.
-- Não mexe em acesso, checkout, preço nem evento da Meta.
-- =============================================================================================

BEGIN;

CREATE TABLE IF NOT EXISTS public.uso_eventos (
  id bigserial PRIMARY KEY,
  email text NOT NULL,
  acao text NOT NULL CHECK (acao IN (
    'sessao', 'esboco_montado', 'esboco_salvo', 'pdf_gerado', 'versiculo_analisado', 'devocional_gerado',
    'promessa_garimpada', 'nome_pesquisado', 'capitulo_concluido', 'anotacao_salva', 'mural_pedido', 'mural_orou')),
  -- Só para capitulo_concluido: "livro:capítulo" (slug do livro). Nada de texto livre.
  detalhe text CHECK (detalhe IS NULL OR detalhe ~ '^[a-z0-9-]{1,30}:[0-9]{1,3}$'),
  -- true = a IA gerou de verdade (custo); false = veio do cache (sem custo); NULL = não é ação de IA.
  ia_gerada boolean,
  sessao text CHECK (sessao IS NULL OR sessao ~ '^[A-Za-z0-9_-]{8,40}$'),
  aparelho text CHECK (aparelho IS NULL OR aparelho IN ('celular', 'tablet', 'computador')),
  sistema text CHECK (sistema IS NULL OR sistema IN ('iphone', 'android', 'windows', 'mac', 'linux', 'outro')),
  instalado boolean,
  duracao_seg integer CHECK (duracao_seg IS NULL OR duracao_seg BETWEEN 0 AND 14400),
  via text NOT NULL DEFAULT 'app' CHECK (via IN ('sessao', 'app')),
  ocorreu_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz
);
CREATE INDEX IF NOT EXISTS uso_eventos_email_idx ON public.uso_eventos (email, ocorreu_em DESC);
CREATE INDEX IF NOT EXISTS uso_eventos_ocorreu_idx ON public.uso_eventos (ocorreu_em);
CREATE UNIQUE INDEX IF NOT EXISTS uso_eventos_sessao_uidx ON public.uso_eventos (email, sessao) WHERE acao = 'sessao';

ALTER TABLE public.uso_eventos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.uso_eventos FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.uso_eventos_id_seq FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.uso_eventos TO service_role;

-- ---------- 1) Gravação pelo app ----------
CREATE OR REPLACE FUNCTION public.registrar_uso(_email text, _eventos jsonb)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_jwt text := lower(nullif(btrim(coalesce(auth.jwt() ->> 'email', '')), ''));
  v_email text;
  v_via text;
  v_dia integer;
  v_10min integer;
  v_n integer := 0;
  e jsonb;
  v_acao text;
  v_det text;
  v_sessao text;
  v_dur integer;
BEGIN
  IF v_jwt IS NOT NULL THEN v_email := v_jwt; v_via := 'sessao';
  ELSE v_email := lower(btrim(coalesce(_email, ''))); v_via := 'app'; END IF;
  IF v_email = '' OR length(v_email) > 254 OR v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' THEN RETURN 0; END IF;
  IF _eventos IS NULL OR jsonb_typeof(_eventos) <> 'array' THEN RETURN 0; END IF;
  -- Uma chamada por pessoa de cada vez: sem isso, chamadas simultâneas furariam os limites abaixo.
  PERFORM pg_advisory_xact_lock(hashtext('uso:' || v_email));
  -- Só quem tem acesso liberado, não bloqueado e dentro da validade. FOR SHARE: se a limpeza estiver apagando
  -- o cadastro agora, espera; depois não acha mais e não grava (nada fica órfão).
  PERFORM 1 FROM public.approved_emails a
   WHERE lower(a.email) = v_email AND NOT coalesce(a.bloqueado, false) AND (a.expires_at IS NULL OR a.expires_at > now())
   FOR SHARE;
  IF NOT FOUND THEN RETURN 0; END IF;
  -- Prazo de guarda: nada com mais de 13 meses fica (apaga só desta pessoa, de leve, a cada registro).
  DELETE FROM public.uso_eventos WHERE email = v_email AND ocorreu_em < now() - interval '13 months';

  SELECT count(*) FILTER (WHERE u.ocorreu_em > now() - interval '1 day'),
         count(*) FILTER (WHERE u.ocorreu_em > now() - interval '10 minutes')
    INTO v_dia, v_10min
    FROM public.uso_eventos u WHERE u.email = v_email AND u.ocorreu_em > now() - interval '1 day';
  IF v_dia >= 600 OR v_10min >= 120 THEN RETURN 0; END IF;

  FOR e IN SELECT x FROM jsonb_array_elements(_eventos) AS t(x) LIMIT 20 LOOP
    EXIT WHEN v_dia + v_n >= 600 OR v_10min + v_n >= 120;
    CONTINUE WHEN jsonb_typeof(e) <> 'object';
    v_acao := e ->> 'acao';
    CONTINUE WHEN v_acao IS NULL OR v_acao NOT IN (
      'sessao', 'esboco_montado', 'esboco_salvo', 'pdf_gerado', 'versiculo_analisado', 'devocional_gerado',
      'promessa_garimpada', 'nome_pesquisado', 'capitulo_concluido', 'anotacao_salva', 'mural_pedido', 'mural_orou');
    v_det := CASE WHEN v_acao = 'capitulo_concluido' AND (e ->> 'detalhe') ~ '^[a-z0-9-]{1,30}:[0-9]{1,3}$' THEN e ->> 'detalhe' END;
    v_sessao := CASE WHEN (e ->> 'sessao') ~ '^[A-Za-z0-9_-]{8,40}$' THEN e ->> 'sessao' END;

    IF v_acao = 'sessao' THEN
      CONTINUE WHEN v_sessao IS NULL;
      v_dur := CASE WHEN (e ->> 'duracao_seg') ~ '^[0-9]{1,7}$' THEN least((e ->> 'duracao_seg')::integer, 14400) ELSE 0 END;
      INSERT INTO public.uso_eventos AS u (email, acao, sessao, aparelho, sistema, instalado, duracao_seg, via)
      VALUES (v_email, 'sessao', v_sessao,
              CASE WHEN e ->> 'aparelho' IN ('celular', 'tablet', 'computador') THEN e ->> 'aparelho' END,
              CASE WHEN e ->> 'sistema' IN ('iphone', 'android', 'windows', 'mac', 'linux', 'outro') THEN e ->> 'sistema' END,
              CASE WHEN jsonb_typeof(e -> 'instalado') = 'boolean' THEN (e ->> 'instalado')::boolean END,
              v_dur, v_via)
      ON CONFLICT (email, sessao) WHERE acao = 'sessao'
      DO UPDATE SET duracao_seg = greatest(coalesce(u.duracao_seg, 0), EXCLUDED.duracao_seg), atualizado_em = now()
       -- Uma sessão não cresce para sempre: só se atualiza nas 12 h depois de começar.
       WHERE u.ocorreu_em > now() - interval '12 hours';
    ELSE
      INSERT INTO public.uso_eventos (email, acao, detalhe, ia_gerada, sessao, via)
      VALUES (v_email, v_acao, v_det,
              CASE WHEN v_acao IN ('esboco_montado', 'versiculo_analisado', 'devocional_gerado', 'promessa_garimpada', 'nome_pesquisado')
                   THEN CASE WHEN jsonb_typeof(e -> 'ia_gerada') = 'boolean' THEN (e ->> 'ia_gerada')::boolean END END,
              v_sessao, v_via);
    END IF;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END;
$$;
REVOKE ALL ON FUNCTION public.registrar_uso(text, jsonb) FROM public;
GRANT EXECUTE ON FUNCTION public.registrar_uso(text, jsonb) TO anon, authenticated, service_role;

-- ---------- 2) Apagar e trocar e-mail junto com o cadastro ----------
CREATE OR REPLACE FUNCTION public.uso_apagar_conta()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.approved_emails a WHERE lower(a.email) = lower(OLD.email)) THEN
    DELETE FROM public.uso_eventos WHERE email = lower(OLD.email);
  END IF;
  RETURN NULL;
END;
$$;
CREATE OR REPLACE FUNCTION public.uso_trocar_email()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF lower(NEW.email) IS DISTINCT FROM lower(OLD.email) THEN
    -- Sessões com o mesmo id nos dois e-mails: fica a do e-mail novo.
    DELETE FROM public.uso_eventos o WHERE o.email = lower(OLD.email) AND o.acao = 'sessao'
       AND EXISTS (SELECT 1 FROM public.uso_eventos n WHERE n.email = lower(NEW.email) AND n.acao = 'sessao' AND n.sessao = o.sessao);
    UPDATE public.uso_eventos SET email = lower(NEW.email) WHERE email = lower(OLD.email);
  END IF;
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.uso_apagar_conta() FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.uso_trocar_email() FROM public, anon, authenticated;
DROP TRIGGER IF EXISTS uso_apagar_conta ON public.approved_emails;
CREATE TRIGGER uso_apagar_conta AFTER DELETE ON public.approved_emails FOR EACH ROW EXECUTE FUNCTION public.uso_apagar_conta();
DROP TRIGGER IF EXISTS uso_trocar_email ON public.approved_emails;
CREATE TRIGGER uso_trocar_email AFTER UPDATE OF email ON public.approved_emails FOR EACH ROW EXECUTE FUNCTION public.uso_trocar_email();

-- ---------- 3) Leitura para a ficha do cliente ----------
-- Tudo no horário de Brasília. "contando_desde" = primeiro registro de uso_eventos do app inteiro (a publicação):
-- antes disso não há histórico de ações e a tela mostra "contando desde DD/MM", nunca zero.
CREATE OR REPLACE FUNCTION public.admin_receita_consumo(_admin_email text, _admin_password text, _email text)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_email text := lower(btrim(coalesce(_email, '')));
  v_hoje date := (now() AT TIME ZONE 'America/Sao_Paulo')::date;
BEGIN
  IF NOT public.is_session_admin() THEN RAISE EXCEPTION 'unauthorized'; END IF;
  RETURN jsonb_build_object(
    'email', v_email,
    'hoje', v_hoje,
    'contando_desde', (SELECT min(ocorreu_em) FROM public.uso_eventos),
    'via_aparelho', (SELECT count(*) FROM public.uso_eventos WHERE email = v_email AND via = 'app'),
    'aberturas_desde', (SELECT min(created_at) FROM public.usage_logs),
    'primeiro_acesso', (SELECT min(t) FROM (
        SELECT min(created_at) t FROM public.usage_logs WHERE email = v_email
        UNION ALL SELECT min(ocorreu_em) FROM public.uso_eventos WHERE email = v_email) x),
    -- Ferramentas abertas (usage_logs, que já existe há tempo): 30 dias, 90 dias e tudo.
    'ferramentas', jsonb_build_object(
      '30', coalesce((SELECT jsonb_agg(jsonb_build_object('ferramenta', tool, 'usos', n) ORDER BY n DESC, tool) FROM (
              SELECT tool, count(*) n FROM public.usage_logs WHERE email = v_email AND created_at >= now() - interval '30 days'
               GROUP BY tool ORDER BY n DESC LIMIT 12) t), '[]'::jsonb),
      '90', coalesce((SELECT jsonb_agg(jsonb_build_object('ferramenta', tool, 'usos', n) ORDER BY n DESC, tool) FROM (
              SELECT tool, count(*) n FROM public.usage_logs WHERE email = v_email AND created_at >= now() - interval '90 days'
               GROUP BY tool ORDER BY n DESC LIMIT 12) t), '[]'::jsonb),
      'tudo', coalesce((SELECT jsonb_agg(jsonb_build_object('ferramenta', tool, 'usos', n) ORDER BY n DESC, tool) FROM (
              SELECT tool, count(*) n FROM public.usage_logs WHERE email = v_email
               GROUP BY tool ORDER BY n DESC LIMIT 12) t), '[]'::jsonb)),
    -- O que já fez (só quantidade e datas; nunca conteúdo).
    'feitos', coalesce((SELECT jsonb_agg(jsonb_build_object('acao', acao, 'total', n, 'd30', n30, 'ia_geradas', ia, 'ia_geradas_30', ia30,
                                                            'primeira', p, 'ultima', u) ORDER BY n DESC) FROM (
        SELECT acao, count(*) n, count(*) FILTER (WHERE ocorreu_em >= now() - interval '30 days') n30,
               count(*) FILTER (WHERE ia_gerada) ia, count(*) FILTER (WHERE ia_gerada AND ocorreu_em >= now() - interval '30 days') ia30,
               min(ocorreu_em) p, max(ocorreu_em) u
          FROM public.uso_eventos WHERE email = v_email AND acao <> 'sessao' GROUP BY acao) t), '[]'::jsonb),
    'ultimo_capitulo', (SELECT jsonb_build_object('capitulo', detalhe, 'em', ocorreu_em) FROM public.uso_eventos
                         WHERE email = v_email AND acao = 'capitulo_concluido' AND detalhe IS NOT NULL ORDER BY ocorreu_em DESC LIMIT 1),
    -- Calendário de 30 dias: aberturas + ações + sessões por dia.
    'dias', coalesce((SELECT jsonb_agg(jsonb_build_object('dia', d.dia::date, 'n', coalesce(s.n, 0)) ORDER BY d.dia)
        FROM generate_series(v_hoje - 29, v_hoje, interval '1 day') AS d(dia)
        LEFT JOIN (SELECT dia, count(*) n FROM (
                     SELECT (created_at AT TIME ZONE 'America/Sao_Paulo')::date dia FROM public.usage_logs
                      WHERE email = v_email AND created_at >= now() - interval '31 days'
                     UNION ALL
                     SELECT (ocorreu_em AT TIME ZONE 'America/Sao_Paulo')::date FROM public.uso_eventos
                      WHERE email = v_email AND ocorreu_em >= now() - interval '31 days') a GROUP BY dia) s ON s.dia = d.dia::date), '[]'::jsonb),
    -- Dias com uso nos últimos 120 dias (a tela calcula os dias seguidos).
    'dias_ativos', coalesce((SELECT jsonb_agg(dia ORDER BY dia) FROM (
        SELECT DISTINCT (created_at AT TIME ZONE 'America/Sao_Paulo')::date dia FROM public.usage_logs
         WHERE email = v_email AND created_at >= now() - interval '120 days'
        UNION
        SELECT DISTINCT (ocorreu_em AT TIME ZONE 'America/Sao_Paulo')::date FROM public.uso_eventos
         WHERE email = v_email AND ocorreu_em >= now() - interval '120 days') t), '[]'::jsonb),
    -- Horário (0–23, Brasília) nos últimos 90 dias.
    'horas', coalesce((SELECT jsonb_agg(jsonb_build_object('h', h, 'n', n) ORDER BY h) FROM (
        SELECT h, count(*) n FROM (
          SELECT extract(hour FROM created_at AT TIME ZONE 'America/Sao_Paulo')::integer h FROM public.usage_logs
           WHERE email = v_email AND created_at >= now() - interval '90 days'
          UNION ALL
          SELECT extract(hour FROM ocorreu_em AT TIME ZONE 'America/Sao_Paulo')::integer FROM public.uso_eventos
           WHERE email = v_email AND ocorreu_em >= now() - interval '90 days') a GROUP BY h) t), '[]'::jsonb),
    'sessoes', jsonb_build_object(
      'd30', (SELECT count(*) FROM public.uso_eventos WHERE email = v_email AND acao = 'sessao' AND ocorreu_em >= now() - interval '30 days'),
      'seg_30', (SELECT coalesce(sum(duracao_seg), 0) FROM public.uso_eventos WHERE email = v_email AND acao = 'sessao' AND ocorreu_em >= now() - interval '30 days'),
      'total', (SELECT count(*) FROM public.uso_eventos WHERE email = v_email AND acao = 'sessao')),
    'aparelhos', coalesce((SELECT jsonb_agg(jsonb_build_object('aparelho', aparelho, 'sistema', sistema, 'instalado', instalado, 'sessoes', n, 'ultima', u) ORDER BY u DESC) FROM (
        SELECT aparelho, sistema, bool_or(coalesce(instalado, false)) instalado, count(*) n, max(ocorreu_em) u
          FROM public.uso_eventos WHERE email = v_email AND acao = 'sessao' GROUP BY aparelho, sistema) t), '[]'::jsonb)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_receita_consumo(text, text, text) FROM public;
REVOKE ALL ON FUNCTION public.admin_receita_consumo(text, text, text) FROM anon;
GRANT EXECUTE ON FUNCTION public.admin_receita_consumo(text, text, text) TO authenticated;

COMMIT;

-- Conferir depois de rodar:
--   SELECT count(*) FROM public.uso_eventos;   -- 0 até o app novo ser publicado ("contando desde" começa aí)
-- VOLTAR ATRÁS (apaga só o que esta migração criou; o app antigo nem chama registrar_uso; o novo ignora a falta):
--   DROP TRIGGER IF EXISTS uso_apagar_conta ON public.approved_emails;
--   DROP TRIGGER IF EXISTS uso_trocar_email ON public.approved_emails;
--   DROP FUNCTION IF EXISTS public.admin_receita_consumo(text, text, text), public.registrar_uso(text, jsonb),
--     public.uso_apagar_conta(), public.uso_trocar_email();
--   DROP TABLE IF EXISTS public.uso_eventos;
