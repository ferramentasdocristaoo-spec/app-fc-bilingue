-- =============================================================================================
-- 2027-01-01 · FC bilíngue: Meu plano com datas e dias de bônus, e aviso de vencimento. Jafé.
-- Projeto Supabase rwyyggtsjbwnwzsnlkgy. SÓ ADITIVA E IDEMPOTENTE. Depende de 20270102010000 (aparelhos). Colar no SQL Editor.
--
-- · meu_plano(_chave): o que minha_assinatura já devolve, mais início do período, próxima cobrança e bônus da troca. O bônus só
--   sai quando a conta fecha com os pagamentos gravados; na dúvida, null (a tela mostra só a data final).
-- · Aviso de vencimento, só 3, 6 e 12 meses: notificação do app (função push-send, acao "vencimentos") e faixa dentro do app.
--   NASCE DESLIGADO. Ligar:    UPDATE public.vencimento_config SET ligado = true;
--                   Desligar: UPDATE public.vencimento_config SET ligado = false;
-- · Não repete os e-mails que existem: eles saem DEPOIS de vencer (aviso de exclusão) ou quando o pagamento falha.
-- =============================================================================================
BEGIN;

DO $$ BEGIN
  IF to_regclass('public.aparelhos') IS NULL THEN RAISE EXCEPTION 'Rode antes a migração 20270102010000 (aparelhos).'; END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.vencimento_config (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  ligado boolean NOT NULL DEFAULT false,
  etapas integer[] NOT NULL DEFAULT '{7,3,1}');
INSERT INTO public.vencimento_config (id) VALUES (true) ON CONFLICT (id) DO NOTHING;
-- Hora de mandar, pelo idioma do aparelho. Inglês e espanhol cobrem dois continentes: a janela cai de dia nos dois.
CREATE TABLE IF NOT EXISTS public.vencimento_horas (idioma text PRIMARY KEY, fuso text NOT NULL, de integer NOT NULL, ate integer NOT NULL, CHECK (de BETWEEN 0 AND 23 AND ate BETWEEN de + 1 AND 24));
INSERT INTO public.vencimento_horas (idioma, fuso, de, ate) VALUES
  ('pt-BR', 'America/Sao_Paulo', 10, 19), ('pt-PT', 'Europe/Lisbon', 10, 19), ('fr', 'Europe/Paris', 10, 19), ('de', 'Europe/Berlin', 10, 19), ('it', 'Europe/Rome', 10, 19),
  ('en', 'America/New_York', 12, 15), ('es', 'America/Mexico_City', 10, 13) ON CONFLICT (idioma) DO NOTHING;
-- Uma vez por etapa e por ciclo (ciclo = a data que vai vencer ou renovar).
CREATE TABLE IF NOT EXISTS public.vencimento_avisos (
  conta_id uuid NOT NULL REFERENCES public.approved_emails(id) ON DELETE CASCADE, ciclo date NOT NULL, etapa integer NOT NULL,
  tipo text NOT NULL, em timestamptz NOT NULL DEFAULT now(), entregues integer, PRIMARY KEY (conta_id, ciclo, etapa));
ALTER TABLE public.vencimento_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vencimento_horas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.vencimento_avisos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vencimento_config, public.vencimento_horas, public.vencimento_avisos FROM public, anon, authenticated;

-- Mesma leitura de mesesDoPlano (supabase/functions/_shared/email/renovar.ts); o teste compara as duas.
CREATE OR REPLACE FUNCTION public.fc_meses_do_plano(_plano text) RETURNS integer
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN p = '' THEN NULL WHEN p ~ 'mensal|monthly|_1m\M' THEN 1 WHEN p ~ '12m|(^|[^a-z])anual|annual|yearly|1y' THEN 12
              WHEN p ~ '(^|[^0-9])6\s*m|semestral' THEN 6 WHEN p ~ '(^|[^0-9])3\s*m|trimestral' THEN 3 END FROM (SELECT lower(coalesce(_plano, '')) AS p) x;
$$;

-- Situação da assinatura de uma conta. Tudo em dias de Brasília, como a KawaiPay.
-- renova: sim (cartão) | pix (depende de a pessoa ter autorizado no banco) | nao (cancelada) | nao_sei. Igual a minha_assinatura.
-- cobranca: próxima cobrança. No Brasil, depois de uma troca, ela vem ANTES do fim do acesso (os dias de bônus ficam para depois).
CREATE OR REPLACE FUNCTION public.fc_situacao_plano(_conta uuid)
RETURNS TABLE (email text, meses integer, renova text, fim date, cobranca date, inicio date, bonus integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT lower(a.email), public.fc_meses_do_plano(a.plan), r.renova, f.fim,
         CASE WHEN r.renova = 'sim' AND u.proxima_cobranca >= (now() AT TIME ZONE 'America/Sao_Paulo')::date THEN u.proxima_cobranca END,
         CASE WHEN u.periodo_meses = public.fc_meses_do_plano(a.plan) THEN u.dia END,
         -- Bônus comprovado: a pessoa trocou de período com dias sobrando E a validade gravada é a que essa troca daria.
         CASE WHEN u.tipo = 'primeira' AND t.sobrava IS NOT NULL AND u.periodo_meses = public.fc_meses_do_plano(a.plan)
               AND abs(f.fim - greatest((t.sobrava + make_interval(months => u.periodo_meses))::date, u.proxima_cobranca)) <= 1
               AND f.fim > (u.dia + make_interval(months => u.periodo_meses))::date
              THEN f.fim - (u.dia + make_interval(months => u.periodo_meses))::date END
    FROM public.approved_emails a
    CROSS JOIN LATERAL (SELECT (a.expires_at AT TIME ZONE 'America/Sao_Paulo')::date AS fim) f
    LEFT JOIN LATERAL (SELECT c.*, (c.paga_em AT TIME ZONE 'America/Sao_Paulo')::date AS dia FROM public.receita_cobrancas c
                        WHERE lower(c.email) = lower(a.email) AND c.tipo IN ('primeira', 'renovacao') AND c.status = 'paga' AND c.paga_em IS NOT NULL
                        ORDER BY c.paga_em DESC LIMIT 1) u ON true
    -- Até onde ia o plano antigo: a maior entre o mês corrido e a data do aviso, a mesma conta do purchase-webhook.
    LEFT JOIN LATERAL (SELECT greatest(c.proxima_cobranca, ((c.paga_em AT TIME ZONE 'America/Sao_Paulo') + make_interval(months => c.periodo_meses))::date) AS sobrava
                        FROM public.receita_cobrancas c
                       WHERE lower(c.email) = lower(a.email) AND c.tipo IN ('primeira', 'renovacao') AND c.status = 'paga' AND c.paga_em < u.paga_em
                         AND c.periodo_meses <> u.periodo_meses AND c.moeda = u.moeda
                         AND greatest(c.proxima_cobranca, ((c.paga_em AT TIME ZONE 'America/Sao_Paulo') + make_interval(months => c.periodo_meses))::date) > u.dia
                       ORDER BY c.paga_em DESC LIMIT 1) t ON true
    LEFT JOIN LATERAL (SELECT w.forma FROM public.fc_assinaturas_vivas(a.email) w ORDER BY w.paga_em DESC LIMIT 1) v ON true
    CROSS JOIN LATERAL (SELECT CASE
        WHEN a.bloqueado OR coalesce(a.assinatura_status, '') IN ('cancelada', 'reembolsada', 'chargeback') THEN 'nao'
        WHEN lower(coalesce(v.forma, '')) IN ('card', 'credit_card', 'cartao', 'cartão') THEN 'sim'
        WHEN lower(coalesce(v.forma, '')) = 'pix' THEN 'pix' ELSE 'nao_sei' END AS renova) r
   WHERE a.id = _conta;
$$;

-- A própria pessoa, pela chave (código do e-mail). Mesma trava de minha_assinatura.
CREATE OR REPLACE FUNCTION public.meu_plano(_chave text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('inicio', s.inicio, 'fim', s.fim, 'cobranca', s.cobranca, 'bonus', s.bonus) FROM public.fc_situacao_plano(public.fc_conta_da_chave(_chave)) s;
$$;

-- O que avisar hoje para esta conta (null = nada). tipo: termina | renova | neutro.
CREATE OR REPLACE FUNCTION public.fc_vencimento(_conta uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE s record; v_tipo text; v_ciclo date; v_dias integer; v_etapa integer; v_status text;
BEGIN
  SELECT * INTO s FROM public.fc_situacao_plano(_conta);
  SELECT a.assinatura_status INTO v_status FROM public.approved_emails a WHERE a.id = _conta AND NOT coalesce(a.bloqueado, false) AND a.expires_at > now();
  IF NOT FOUND OR s.fim IS NULL OR coalesce(s.meses, 0) NOT IN (3, 6, 12) THEN RETURN NULL; END IF;
  -- Cartão em atraso, Pix ou sem a data da cobrança: não dá para afirmar que renova, nem que termina.
  IF s.renova = 'nao' THEN v_tipo := 'termina'; v_ciclo := s.fim;
  ELSIF s.renova = 'sim' AND s.cobranca IS NOT NULL AND coalesce(v_status, '') NOT IN ('atrasada', 'suspensa') THEN v_tipo := 'renova'; v_ciclo := s.cobranca;
  ELSE v_tipo := 'neutro'; v_ciclo := s.fim; END IF;
  v_dias := v_ciclo - (now() AT TIME ZONE 'America/Sao_Paulo')::date;
  SELECT min(e) INTO v_etapa FROM public.vencimento_config c, unnest(c.etapas) e WHERE e >= v_dias;
  IF v_dias < 1 OR v_etapa IS NULL THEN RETURN NULL; END IF;
  RETURN jsonb_build_object('tipo', v_tipo, 'data', v_ciclo, 'dias', v_dias, 'etapa', v_etapa);
END;
$$;

-- Faixa dentro do app. Sem chave válida: só diz se está ligado e as etapas (a tela usa a validade do login, com o texto neutro).
CREATE OR REPLACE FUNCTION public.aviso_vencimento(_chave text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN c.ligado THEN jsonb_build_object('ligado', true, 'etapas', c.etapas, 'confirmado', k.conta IS NOT NULL, 'aviso', public.fc_vencimento(k.conta)) ELSE jsonb_build_object('ligado', false) END
    FROM public.vencimento_config c CROSS JOIN LATERAL (SELECT CASE WHEN c.ligado THEN public.fc_conta_da_chave(_chave) END AS conta) k;
$$;

-- Lista da hora (só a push-send chama). Com o login por código ligado, só dispositivo conectado recebe.
CREATE OR REPLACE FUNCTION public.fc_vencimentos_agora() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('conta', x.id, 'aviso', x.aviso, 'aparelhos', x.aparelhos)), '[]'::jsonb) FROM (
    SELECT a.id, v.aviso, p.aparelhos FROM public.vencimento_config c
      JOIN public.approved_emails a ON c.ligado AND NOT coalesce(a.bloqueado, false) AND a.expires_at > now()
       AND public.fc_meses_do_plano(a.plan) IN (3, 6, 12)
      CROSS JOIN LATERAL (SELECT jsonb_agg(jsonb_build_object('token', i.token, 'lang', i.lang) ORDER BY i.atualizado_em DESC) AS aparelhos, (array_agg(i.lang ORDER BY i.atualizado_em DESC))[1] AS lang
                            FROM public.push_inscricoes i WHERE i.email = lower(a.email) AND i.ativo
                             AND (NOT (SELECT exigir FROM public.login_config) OR EXISTS (SELECT 1 FROM public.aparelhos d WHERE d.push_token = i.token AND d.conta_id = a.id AND d.bloqueado_em IS NULL AND d.expira_em > now()))) p
      JOIN public.vencimento_horas h ON h.idioma = CASE WHEN p.lang IN (SELECT idioma FROM public.vencimento_horas) THEN p.lang WHEN a.plan LIKE 'br\_%' THEN 'pt-BR' ELSE 'en' END
      CROSS JOIN LATERAL (SELECT CASE WHEN p.aparelhos IS NOT NULL AND extract(hour FROM now() AT TIME ZONE h.fuso) >= h.de AND extract(hour FROM now() AT TIME ZONE h.fuso) < h.ate THEN public.fc_vencimento(a.id) END AS aviso) v
     WHERE v.aviso IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM public.vencimento_avisos j WHERE j.conta_id = a.id AND j.ciclo = (v.aviso ->> 'data')::date AND j.etapa <= (v.aviso ->> 'etapa')::integer)
     ORDER BY (v.aviso ->> 'dias')::integer LIMIT 200) x;
$$;
-- Logo antes de mandar: confere de novo (renovou, trocou ou foi desligado = não manda) e marca. Duas rodadas juntas: só uma marca.
CREATE OR REPLACE FUNCTION public.fc_vencimento_reservar(_conta uuid, _aviso jsonb) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT (SELECT ligado FROM public.vencimento_config) OR public.fc_vencimento(_conta) IS DISTINCT FROM _aviso THEN RETURN false; END IF;
  INSERT INTO public.vencimento_avisos (conta_id, ciclo, etapa, tipo) VALUES (_conta, (_aviso ->> 'data')::date, (_aviso ->> 'etapa')::integer, _aviso ->> 'tipo') ON CONFLICT DO NOTHING;
  RETURN FOUND;
END;
$$;
CREATE OR REPLACE FUNCTION public.fc_vencimento_feito(_conta uuid, _aviso jsonb, _entregues integer) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  UPDATE public.vencimento_avisos SET entregues = _entregues WHERE conta_id = _conta AND ciclo = (_aviso ->> 'data')::date AND etapa = (_aviso ->> 'etapa')::integer;
$$;

REVOKE ALL ON FUNCTION public.fc_meses_do_plano(text), public.fc_situacao_plano(uuid), public.meu_plano(text), public.fc_vencimento(uuid), public.aviso_vencimento(text), public.fc_vencimentos_agora(),
  public.fc_vencimento_reservar(uuid, jsonb), public.fc_vencimento_feito(uuid, jsonb, integer) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.meu_plano(text), public.aviso_vencimento(text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fc_vencimentos_agora(), public.fc_vencimento_reservar(uuid, jsonb), public.fc_vencimento_feito(uuid, jsonb, integer) TO service_role;

-- De hora em hora; desligado, nem chama a função.
DO $$
BEGIN
  IF to_regnamespace('cron') IS NULL OR to_regnamespace('net') IS NULL THEN RAISE NOTICE 'sem pg_cron/pg_net: a notificação de vencimento não sai sozinha'; RETURN; END IF;
  PERFORM cron.unschedule('fc-vencimentos') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'fc-vencimentos');
  PERFORM cron.schedule('fc-vencimentos', '11 * * * *', $cron$
    SELECT net.http_post(url := 'https://rwyyggtsjbwnwzsnlkgy.supabase.co/functions/v1/push-send', headers := '{"Content-Type":"application/json"}'::jsonb,
      body := '{"acao":"vencimentos"}'::jsonb, timeout_milliseconds := 60000)
    WHERE (SELECT ligado FROM public.vencimento_config);
  $cron$);
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- VOLTAR ATRÁS:
--   SELECT cron.unschedule('fc-vencimentos');
--   DROP FUNCTION IF EXISTS public.meu_plano(text), public.aviso_vencimento(text), public.fc_vencimentos_agora(), public.fc_vencimento_reservar(uuid, jsonb), public.fc_vencimento_feito(uuid, jsonb, integer),
--     public.fc_vencimento(uuid), public.fc_situacao_plano(uuid), public.fc_meses_do_plano(text);
--   DROP TABLE IF EXISTS public.vencimento_avisos, public.vencimento_horas, public.vencimento_config;
