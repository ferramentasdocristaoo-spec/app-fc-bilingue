-- =============================================================================================
-- 2026-12-30 · FC bilíngue — "Minha assinatura" no app e troca de plano. Jafé.
-- Projeto Supabase rwyyggtsjbwnwzsnlkgy. SÓ ADITIVA E IDEMPOTENTE: pode rodar de novo.
-- Depende de 20261227010000 (Receita), 20261229010000 (receita_autorizado). Colar no SQL Editor (não usar db push).
--
--  1) fc_assinaturas_vivas: assinaturas da KawaiPay que ainda valem (uma linha por assinatura), lidas das cobranças
--     já gravadas. fc_tem_outra_assinatura: o purchase-webhook pergunta antes de marcar alguém como cancelado.
--  2) Gatilho em receita_eventos: cancelamento por troca de plano vira classe 'troca' (não conta como cancelada).
--  3) admin_assinaturas_duplicadas: quem está com duas assinaturas vivas (mesma trava do Financeiro).
--  4) minha_assinatura(_chave): a pessoa lê SÓ a própria assinatura. O login do app hoje é só o e-mail (sem sessão),
--     então ninguém é aceito pelo e-mail digitado: a prova é um código enviado para o e-mail (função
--     minha-assinatura), que vira uma chave aleatória guardada no aparelho. O banco guarda só o hash.
-- Não mexe em acesso, validade, preço nem nas funções existentes.
-- =============================================================================================
BEGIN;

DO $$ BEGIN
  IF to_regclass('public.receita_cobrancas') IS NULL OR to_regprocedure('public.receita_autorizado(text, text)') IS NULL THEN
    RAISE EXCEPTION 'Rode antes as migrações 20261227010000 e 20261229010000 (setor Receita).';
  END IF;
END $$;

-- ---------- 1) Assinaturas vivas ----------
-- Moedas em que a KawaiPay troca o plano sozinha: paga a nova e encerra a antiga SEM avisar. É a ÚNICA chave do botão
-- "Mudar de plano" do app e da conta de duplicadas. Fora: Stripe (KawaiPay 9ab2638b, no ar em 01/01/2027). Brasil: cartão e Pix
-- (KawaiPay, ramo troca-plano-todas): rodar este SQL e publicar o app SÓ DEPOIS que a KawaiPay publicar a troca no Brasil.
--   Desligar o Brasil (o app volta a mandar para o WhatsApp): UPDATE public.assinatura_troca SET ativa = false WHERE moeda = 'BRL';
--   Ligar de novo:                                            UPDATE public.assinatura_troca SET ativa = true, desde = now() WHERE moeda = 'BRL';
-- (Não apagar a linha: rodar este arquivo de novo religaria.)
CREATE TABLE IF NOT EXISTS public.assinatura_troca (moeda text PRIMARY KEY CHECK (moeda ~ '^[A-Z]{3}$'), desde timestamptz NOT NULL, ativa boolean NOT NULL DEFAULT true);
INSERT INTO public.assinatura_troca (moeda, desde) SELECT m, '2027-01-01T12:10:00Z' FROM unnest(ARRAY['USD', 'EUR', 'GBP']) m ON CONFLICT (moeda) DO NOTHING;
INSERT INTO public.assinatura_troca (moeda, desde) VALUES ('BRL', now()) ON CONFLICT (moeda) DO NOTHING;
ALTER TABLE public.assinatura_troca ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assinatura_troca FROM public, anon, authenticated;
-- Só a lista de moedas, sem dado de ninguém: o app lê antes de mostrar o botão.
CREATE OR REPLACE FUNCTION public.fc_troca_moedas() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(t.moeda ORDER BY t.moeda), '[]'::jsonb) FROM public.assinatura_troca t WHERE t.ativa AND t.desde <= now();
$$;
REVOKE ALL ON FUNCTION public.fc_troca_moedas() FROM public;
GRANT EXECUTE ON FUNCTION public.fc_troca_moedas() TO anon, authenticated;

-- Viva = tem cobrança paga, não chegou aviso de cancelamento dela, não foi trocada por outra e o período pago não acabou
-- (3 dias de folga para a cobrança da renovação cair). Cobrança sem o número da assinatura (venda antiga) não entra.
-- Trocada = depois dela a pessoa começou, no cartão ou no Pix, outro período do MESMO produto numa moeda com troca automática. Se a
-- antiga cobrar de novo depois disso, a troca não aconteceu de verdade: volta a contar como viva.
CREATE OR REPLACE FUNCTION public.fc_assinaturas_vivas(_email text DEFAULT NULL)
RETURNS TABLE (email text, assinatura text, pedido text, nome text, sku text, plano text, meses integer, valor numeric, moeda text,
               forma text, desde timestamptz, paga_em timestamptz, fim date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT x.* FROM (
    SELECT DISTINCT ON (lower(c.email), c.assinatura) lower(c.email) AS email, c.assinatura, c.pedido, c.nome, c.produto_sku, c.plano, c.periodo_meses,
           c.valor, c.moeda, c.forma, min(c.paga_em) OVER (PARTITION BY lower(c.email), c.assinatura) AS desde, c.paga_em,
           coalesce(c.proxima_cobranca, ((c.paga_em AT TIME ZONE 'America/Sao_Paulo') + make_interval(months => coalesce(c.periodo_meses, 1)))::date) AS fim
      FROM public.receita_cobrancas c
     WHERE c.tipo IN ('primeira', 'renovacao') AND c.status = 'paga' AND c.assinatura IS NOT NULL AND c.paga_em IS NOT NULL
       AND (_email IS NULL OR lower(c.email) = lower(btrim(_email)))
       AND NOT EXISTS (SELECT 1 FROM public.receita_eventos e WHERE e.chave = 'cancelamento:' || c.assinatura)
     ORDER BY lower(c.email), c.assinatura, c.paga_em DESC) x
   WHERE x.fim >= (now() AT TIME ZONE 'America/Sao_Paulo')::date - 3
     AND NOT EXISTS (SELECT 1 FROM public.receita_cobrancas n JOIN public.assinatura_troca t ON t.moeda = n.moeda AND t.ativa AND n.paga_em >= t.desde
                      WHERE lower(n.email) = x.email AND n.tipo = 'primeira' AND n.assinatura <> x.assinatura
                        AND n.moeda = x.moeda AND n.produto_sku = x.produto_sku AND n.periodo_meses <> x.periodo_meses
                        AND n.paga_em > x.desde AND n.paga_em >= x.paga_em
                        AND lower(coalesce(n.forma, '')) IN ('card', 'credit_card', 'pix') AND lower(coalesce(x.forma, '')) IN ('card', 'credit_card', 'pix'));
$$;

-- A pessoa tem OUTRA assinatura viva além desta? Sem o número da assinatura não dá para comparar: false.
CREATE OR REPLACE FUNCTION public.fc_tem_outra_assinatura(_email text, _assinatura text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(btrim(_assinatura), '') <> ''
     AND EXISTS (SELECT 1 FROM public.fc_assinaturas_vivas(_email) v WHERE v.assinatura <> left(btrim(_assinatura), 80));
$$;
-- Esta assinatura já foi trocada por uma MAIS NOVA que está viva? (Devolver o dinheiro da antiga não trava quem paga a nova;
-- devolver o da nova continua travando, mesmo que a antiga ainda esteja viva.) Assinatura sem nenhuma cobrança registrada é
-- anterior ao registro da Receita (toda nova entra com o número): é a antiga.
CREATE OR REPLACE FUNCTION public.fc_assinatura_trocada(_email text, _assinatura text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.fc_assinaturas_vivas(_email) v
                  WHERE v.assinatura <> left(btrim(_assinatura), 80)
                    AND v.desde > coalesce((SELECT min(c.paga_em) FROM public.receita_cobrancas c
                                    WHERE lower(c.email) = lower(btrim(_email)) AND c.assinatura = left(btrim(_assinatura), 80)), '-infinity'));
$$;
-- Até quando vai o que está pago nas OUTRAS assinaturas vivas (reembolso da antiga: os dias devolvidos saem da validade).
CREATE OR REPLACE FUNCTION public.fc_fim_das_outras(_email text, _assinatura text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT to_char(max(v.fim), 'YYYY-MM-DD') FROM public.fc_assinaturas_vivas(_email) v WHERE v.assinatura <> left(btrim(_assinatura), 80);
$$;
REVOKE ALL ON FUNCTION public.fc_assinaturas_vivas(text), public.fc_tem_outra_assinatura(text, text), public.fc_assinatura_trocada(text, text), public.fc_fim_das_outras(text, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fc_assinaturas_vivas(text), public.fc_tem_outra_assinatura(text, text), public.fc_assinatura_trocada(text, text), public.fc_fim_das_outras(text, text) TO service_role;

-- ---------- 2) Cancelamento por troca não é cancelamento ----------
CREATE OR REPLACE FUNCTION public.fc_evento_de_troca() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_ass text := substr(NEW.chave, length('cancelamento:') + 1);
BEGIN
  IF NEW.evento = 'troca_de_plano' THEN NEW.classe := 'troca'; RETURN NEW; END IF;
  -- Aviso sem o motivo: só compara quando a chave é mesmo o número da assinatura (e não o pedido ou o e-mail).
  IF (v_ass ~* '^[0-9a-f]{8}-[0-9a-f]{4}-' OR EXISTS (SELECT 1 FROM public.receita_cobrancas c WHERE c.assinatura = v_ass))
     AND public.fc_tem_outra_assinatura(NEW.email, v_ass) THEN
    NEW.classe := 'troca';
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.fc_evento_de_troca() FROM public, anon, authenticated;
DROP TRIGGER IF EXISTS fc_evento_de_troca ON public.receita_eventos;
CREATE TRIGGER fc_evento_de_troca BEFORE INSERT ON public.receita_eventos
  FOR EACH ROW WHEN (NEW.classe = 'cancelamento') EXECUTE FUNCTION public.fc_evento_de_troca();

-- Aviso sem o motivo que chegou ANTES do pagamento da nova: se outra assinatura começa em até 1 hora, era troca.
CREATE OR REPLACE FUNCTION public.fc_pagou_depois_da_troca() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  UPDATE public.receita_eventos e SET classe = 'troca'
    FROM public.receita_cobrancas c
   WHERE c.id = NEW.cobranca_id AND c.tipo = 'primeira' AND c.assinatura IS NOT NULL
     AND e.classe = 'cancelamento' AND lower(e.email) = lower(NEW.email) AND e.chave <> 'cancelamento:' || c.assinatura
     AND e.ocorreu_em BETWEEN NEW.ocorreu_em - interval '1 hour' AND NEW.ocorreu_em + interval '5 minutes';
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.fc_pagou_depois_da_troca() FROM public, anon, authenticated;
DROP TRIGGER IF EXISTS fc_pagou_depois_da_troca ON public.receita_eventos;
CREATE TRIGGER fc_pagou_depois_da_troca AFTER INSERT ON public.receita_eventos
  FOR EACH ROW WHEN (NEW.classe = 'pago') EXECUTE FUNCTION public.fc_pagou_depois_da_troca();

-- ---------- 3) Financeiro: duas assinaturas vivas ----------
-- Dentro de cada pessoa, a mais antiga vem primeiro (é a que se cancela).
-- Entra também a troca que ficou pela metade: cartão com verificação do banco paga o plano novo, mas a KawaiPay não cria a
-- assinatura nova e a antiga segue cobrando. O aviso chega com o número da ANTIGA e outro período.
CREATE OR REPLACE FUNCTION public.admin_assinaturas_duplicadas(_admin_email text, _admin_password text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.receita_autorizado(_admin_email, _admin_password) THEN RAISE EXCEPTION 'unauthorized'; END IF;
  RETURN coalesce((
    WITH incompletas AS (
      SELECT c.assinatura FROM public.receita_cobrancas c
       WHERE c.tipo = 'primeira' AND c.status = 'paga' AND c.assinatura IS NOT NULL
         AND NOT EXISTS (SELECT 1 FROM public.receita_eventos e WHERE e.chave = 'cancelamento:' || c.assinatura)
       GROUP BY c.assinatura HAVING count(DISTINCT c.periodo_meses) > 1)
    SELECT jsonb_agg(jsonb_build_object('email', d.email, 'nome', d.nome, 'assinaturas', d.lista) ORDER BY d.ultima DESC)
      FROM (SELECT v.email, max(v.nome) AS nome, max(v.desde) AS ultima,
                   jsonb_agg(jsonb_build_object('pedido', v.pedido, 'plano', v.plano, 'meses', v.meses, 'valor', v.valor, 'moeda', v.moeda,
                     'desde', v.desde, 'fim', v.fim) ORDER BY v.desde, v.assinatura) AS lista
              FROM (SELECT w.email, w.assinatura, w.pedido, w.nome, w.plano, w.meses, w.valor, w.moeda, w.desde, w.fim FROM public.fc_assinaturas_vivas() w
                     WHERE NOT EXISTS (SELECT 1 FROM incompletas i WHERE i.assinatura = w.assinatura)
                    UNION ALL
                    SELECT lower(c.email), c.assinatura, c.pedido, c.nome, c.plano, c.periodo_meses, c.valor, c.moeda, c.paga_em, c.proxima_cobranca
                      FROM public.receita_cobrancas c JOIN incompletas i ON i.assinatura = c.assinatura
                     WHERE c.tipo = 'primeira' AND c.status = 'paga') v
             WHERE NOT public.receita_eh_teste(v.email)
             GROUP BY v.email HAVING count(*) > 1) d), '[]'::jsonb);
END;
$$;
REVOKE ALL ON FUNCTION public.admin_assinaturas_duplicadas(text, text) FROM public;
GRANT EXECUTE ON FUNCTION public.admin_assinaturas_duplicadas(text, text) TO anon, authenticated;

-- ---------- 4) A própria pessoa ----------
CREATE TABLE IF NOT EXISTS public.assinatura_codigos (
  id bigserial PRIMARY KEY, email text NOT NULL, origem text NOT NULL, hash text NOT NULL CHECK (hash ~ '^[0-9a-f]{64}$'),
  erros integer NOT NULL DEFAULT 0, usado boolean NOT NULL DEFAULT false, criado_em timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS assinatura_codigos_em_idx ON public.assinatura_codigos (criado_em);
CREATE TABLE IF NOT EXISTS public.assinatura_chaves (
  hash text PRIMARY KEY CHECK (hash ~ '^[0-9a-f]{64}$'), email text NOT NULL, criada_em timestamptz NOT NULL DEFAULT now(), expira_em timestamptz NOT NULL);
ALTER TABLE public.assinatura_codigos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assinatura_chaves ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.assinatura_codigos, public.assinatura_chaves FROM public, anon, authenticated;
REVOKE ALL ON SEQUENCE public.assinatura_codigos_id_seq FROM public, anon, authenticated;

-- Pode mandar um código? Grava o hash e devolve {"enviar": true}. Limites: 3 por hora e 6 por dia por e-mail, 8 por dia por
-- endereço. No total: 60 por dia e nunca passando de 85 somados aos e-mails da venda (o Resend tem 100 por dia).
CREATE OR REPLACE FUNCTION public.fc_codigo_criar(_email text, _origem text, _hash text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_email text := lower(btrim(coalesce(_email, ''))); v_origem text := left(coalesce(nullif(btrim(_origem), ''), '?'), 60);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('fc_codigo'));
  DELETE FROM public.assinatura_codigos WHERE criado_em < now() - interval '1 day';
  DELETE FROM public.assinatura_chaves WHERE expira_em < now();
  IF NOT EXISTS (SELECT 1 FROM public.approved_emails a WHERE lower(a.email) = v_email) THEN
    RETURN jsonb_build_object('enviar', false, 'motivo', 'sem_cadastro');
  END IF;
  IF (SELECT count(*) FROM public.assinatura_codigos WHERE email = v_email AND criado_em > now() - interval '1 hour') >= 3
     OR (SELECT count(*) FROM public.assinatura_codigos WHERE email = v_email) >= 6
     OR (SELECT count(*) FROM public.assinatura_codigos WHERE origem = v_origem) >= 8
     OR (SELECT count(*) FROM public.assinatura_codigos) >= 60
     OR (SELECT count(*) FROM public.assinatura_codigos) + (SELECT count(*) FROM public.email_envios WHERE criado_em > now() - interval '1 day') >= 85 THEN
    RETURN jsonb_build_object('enviar', false, 'motivo', 'limite');
  END IF;
  INSERT INTO public.assinatura_codigos (email, origem, hash) VALUES (v_email, v_origem, _hash);
  RETURN jsonb_build_object('enviar', true);
END;
$$;

-- Confere o código (vale 15 min, 5 erros por código) e troca por uma chave de 180 dias. 'ok' | 'errado' | 'limite'.
CREATE OR REPLACE FUNCTION public.fc_codigo_confirmar(_email text, _hash text, _chave_hash text)
RETURNS text LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_email text := lower(btrim(coalesce(_email, ''))); v_id bigint;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('fc_codigo'));
  SELECT id INTO v_id FROM public.assinatura_codigos
   WHERE email = v_email AND hash = _hash AND NOT usado AND erros < 5 AND criado_em > now() - interval '15 minutes' LIMIT 1;
  IF v_id IS NULL THEN
    UPDATE public.assinatura_codigos SET erros = erros + 1
     WHERE email = v_email AND NOT usado AND erros < 5 AND criado_em > now() - interval '15 minutes';
    RETURN CASE WHEN FOUND THEN 'errado' ELSE 'limite' END;
  END IF;
  UPDATE public.assinatura_codigos SET usado = true WHERE email = v_email;
  INSERT INTO public.assinatura_chaves (hash, email, expira_em) VALUES (_chave_hash, v_email, now() + interval '180 days');
  RETURN 'ok';
END;
$$;
REVOKE ALL ON FUNCTION public.fc_codigo_criar(text, text, text), public.fc_codigo_confirmar(text, text, text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fc_codigo_criar(text, text, text), public.fc_codigo_confirmar(text, text, text) TO service_role;

-- Leitura. NÃO recebe e-mail: quem manda é a chave. null = chave ausente, vencida ou de outra época (a tela pede o código).
-- renova: sim (cartão) | pix (só se a pessoa autorizou o Pix Automático no banco: o aviso não diz) | nao (cancelada) | nao_sei.
CREATE OR REPLACE FUNCTION public.minha_assinatura(_chave text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
  SELECT jsonb_build_object(
      'email', a.email, 'plano', a.plan, 'sku', a.sku, 'expires_at', a.expires_at,
      'moeda', u.moeda, 'valor', u.valor, 'meses', u.periodo_meses,
      'renova', CASE
        WHEN a.bloqueado OR coalesce(a.assinatura_status, '') IN ('cancelada', 'reembolsada', 'chargeback') THEN 'nao'
        WHEN lower(coalesce(v.forma, '')) IN ('card', 'credit_card', 'cartao', 'cartão') THEN 'sim'
        WHEN lower(coalesce(v.forma, '')) = 'pix' THEN 'pix'
        ELSE 'nao_sei' END)
    FROM public.assinatura_chaves k
    JOIN public.approved_emails a ON lower(a.email) = k.email
    LEFT JOIN LATERAL (SELECT c.moeda, c.valor, c.periodo_meses FROM public.receita_cobrancas c
                        WHERE lower(c.email) = k.email AND c.tipo IN ('primeira', 'renovacao') AND c.status = 'paga'
                        ORDER BY c.paga_em DESC NULLS LAST LIMIT 1) u ON true
    LEFT JOIN LATERAL (SELECT w.forma FROM public.fc_assinaturas_vivas(k.email) w ORDER BY w.paga_em DESC LIMIT 1) v ON true
   WHERE length(coalesce(_chave, '')) = 64 AND k.expira_em > now()
     AND k.hash = encode(extensions.digest(_chave, 'sha256'), 'hex')
   LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.minha_assinatura(text) FROM public;
GRANT EXECUTE ON FUNCTION public.minha_assinatura(text) TO anon, authenticated;

-- Conta apagada (limpeza) ou e-mail trocado: códigos e chaves daquele e-mail deixam de existir.
CREATE OR REPLACE FUNCTION public.assinatura_chaves_derrubar() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  DELETE FROM public.assinatura_chaves WHERE email = lower(OLD.email);
  DELETE FROM public.assinatura_codigos WHERE email = lower(OLD.email);
  RETURN NULL;
END;
$$;
REVOKE ALL ON FUNCTION public.assinatura_chaves_derrubar() FROM public, anon, authenticated;
DROP TRIGGER IF EXISTS assinatura_chaves_apagar ON public.approved_emails;
CREATE TRIGGER assinatura_chaves_apagar AFTER DELETE ON public.approved_emails
  FOR EACH ROW EXECUTE FUNCTION public.assinatura_chaves_derrubar();
DROP TRIGGER IF EXISTS assinatura_chaves_trocar ON public.approved_emails;
CREATE TRIGGER assinatura_chaves_trocar AFTER UPDATE OF email ON public.approved_emails
  FOR EACH ROW WHEN (lower(OLD.email) IS DISTINCT FROM lower(NEW.email)) EXECUTE FUNCTION public.assinatura_chaves_derrubar();

NOTIFY pgrst, 'reload schema';
COMMIT;

-- VOLTAR ATRÁS:
--   DROP TRIGGER IF EXISTS fc_evento_de_troca ON public.receita_eventos;
--   DROP TRIGGER IF EXISTS fc_pagou_depois_da_troca ON public.receita_eventos;
--   DROP TRIGGER IF EXISTS assinatura_chaves_apagar ON public.approved_emails;
--   DROP TRIGGER IF EXISTS assinatura_chaves_trocar ON public.approved_emails;
--   DROP FUNCTION IF EXISTS public.minha_assinatura(text), public.fc_codigo_criar(text, text, text), public.fc_codigo_confirmar(text, text, text),
--     public.admin_assinaturas_duplicadas(text, text), public.fc_evento_de_troca(), public.assinatura_chaves_derrubar(),
--     public.fc_pagou_depois_da_troca(), public.fc_assinatura_trocada(text, text), public.fc_fim_das_outras(text, text), public.fc_tem_outra_assinatura(text, text), public.fc_assinaturas_vivas(text), public.fc_troca_moedas();
--   DROP TABLE IF EXISTS public.assinatura_codigos, public.assinatura_chaves, public.assinatura_troca;
