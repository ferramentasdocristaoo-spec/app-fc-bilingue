-- =============================================================================================
-- 2026-12-24 · FC bilíngue — IDIOMAS AVULSOS (order bump de pagamento único, Brasil). Jafé.
-- Projeto Supabase rwyyggtsjbwnwzsnlkgy. Idempotente: pode rodar mais de uma vez.
-- ORDEM: rodar ANTES de publicar a função purchase-webhook e o app novos.
--
-- Regras do dono (24/12/2026):
--   - Plano br_* = só pt-BR. Cada idioma extra é um produto da KawaiPay (R$ 29,90) ou "Todos os 6"
--     (R$ 99,90), vendido como order bump ou sozinho. Pagamento único: o idioma fica enquanto a conta
--     existir, mesmo com a assinatura atrasada/suspensa; se a conta for apagada pela limpeza, perde junto.
--   - Reembolso/chargeback do bump tira só aquele(s) idioma(s).
--   - intl_* continua igual (todos menos pt-BR). idiomas_liberados = true continua valendo como "todos".
--
-- O que faz:
--   1) approved_emails.idiomas_extras text[] (idiomas comprados à parte; o app soma ao plano);
--   2) sku_plans.idiomas text[] (quais idiomas cada SKU libera);
--   3) idiomas_compras: um registro por (e-mail, produto) pago — o reembolso de um produto não tira
--      um idioma que outro produto ainda pago cobre (ex.: comprou Inglês e depois Todos os 6);
--   4) funções fc_idiomas_adicionar / fc_idiomas_remover (só o webhook, service role), que mexem
--      na própria linha (sem ler-e-regravar: aviso do bump e do plano chegam juntos);
--   5) gatilho: conta apagada (limpeza) leva junto os registros de idiomas;
--   6) app_access_info devolve idiomas_extras;
--   7) os 7 produtos ficam em supabase/sql/2026-12-24-idiomas-produtos.sql, que roda DEPOIS de publicar a
--      função nova: o webhook antigo trata qualquer SKU com months = 0 como o adicional antigo (liberaria os 7).
-- Não mexe em nenhum cadastro existente (só colunas novas com padrão).
-- =============================================================================================

BEGIN;

-- 1) Idiomas comprados à parte.
ALTER TABLE public.approved_emails ADD COLUMN IF NOT EXISTS idiomas_extras text[] NOT NULL DEFAULT '{}';

-- 2) Idiomas que cada SKU libera (null = nenhum).
ALTER TABLE public.sku_plans ADD COLUMN IF NOT EXISTS idiomas text[];

-- 3) Compras de idioma em vigor.
CREATE TABLE IF NOT EXISTS public.idiomas_compras (
  email text NOT NULL,
  produto text NOT NULL,            -- plan_name do sku_plans (idioma_en, idiomas_todos…)
  idiomas text[] NOT NULL,
  pedido text,                      -- pedido da KawaiPay (referência)
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (email, produto)
);
-- Só o webhook (service role) lê e escreve; sem política pública.
ALTER TABLE public.idiomas_compras ENABLE ROW LEVEL SECURITY;
-- O Supabase dá privilégios padrão a anon/authenticated em tabela nova (inclusive TRUNCATE, que o RLS não cobre).
REVOKE ALL ON public.idiomas_compras FROM anon, authenticated;

-- 4) Soma/tira idiomas. Só aceita en, es, fr, de, it, pt-PT.
CREATE OR REPLACE FUNCTION public.fc_idiomas_adicionar(_email text, _produto text, _idiomas text[], _pedido text DEFAULT NULL)
RETURNS text[]
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text := lower(trim(_email));
  v_novos text[] := ARRAY(SELECT DISTINCT x FROM unnest(coalesce(_idiomas, '{}')) x
                           WHERE x IN ('en', 'es', 'fr', 'de', 'it', 'pt-PT') ORDER BY 1);
  v_saida text[];
BEGIN
  IF v_email = '' OR coalesce(_produto, '') = '' OR cardinality(v_novos) = 0 THEN
    RETURN NULL;
  END IF;
  -- Uma mudança de idiomas por conta de cada vez (compra e reembolso ao mesmo tempo).
  PERFORM 1 FROM public.approved_emails WHERE email = v_email FOR UPDATE;
  INSERT INTO public.idiomas_compras (email, produto, idiomas, pedido)
  VALUES (v_email, _produto, v_novos, _pedido)
  ON CONFLICT (email, produto) DO UPDATE
    SET idiomas = ARRAY(SELECT DISTINCT x FROM unnest(idiomas_compras.idiomas || EXCLUDED.idiomas) x ORDER BY 1),
        pedido = coalesce(EXCLUDED.pedido, idiomas_compras.pedido);
  UPDATE public.approved_emails
     SET idiomas_extras = ARRAY(SELECT DISTINCT x FROM unnest(coalesce(idiomas_extras, '{}') || v_novos) x ORDER BY 1),
         updated_at = now()
   WHERE email = v_email
  RETURNING idiomas_extras INTO v_saida;
  RETURN v_saida;
END;
$$;

CREATE OR REPLACE FUNCTION public.fc_idiomas_remover(_email text, _produto text, _idiomas text[])
RETURNS text[]
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email text := lower(trim(_email));
  v_tirar text[];
  v_cobertos text[];
  v_saida text[];
BEGIN
  IF v_email = '' OR coalesce(_produto, '') = '' THEN
    RETURN NULL;
  END IF;
  PERFORM 1 FROM public.approved_emails WHERE email = v_email FOR UPDATE;
  -- Idiomas deste produto: o que foi registrado na compra (ou, sem registro, o que o aviso mandou).
  DELETE FROM public.idiomas_compras WHERE email = v_email AND produto = _produto RETURNING idiomas INTO v_tirar;
  v_tirar := ARRAY(SELECT DISTINCT x FROM unnest(coalesce(v_tirar, '{}') || coalesce(_idiomas, '{}')) x);
  -- Os que outro produto ainda pago cobre ficam.
  v_cobertos := ARRAY(SELECT DISTINCT x FROM public.idiomas_compras c, unnest(c.idiomas) x WHERE c.email = v_email);
  UPDATE public.approved_emails
     SET idiomas_extras = ARRAY(SELECT x FROM unnest(coalesce(idiomas_extras, '{}')) x
                                 WHERE NOT (x = ANY(v_tirar)) OR x = ANY(v_cobertos) ORDER BY 1),
         updated_at = now()
   WHERE email = v_email
  RETURNING idiomas_extras INTO v_saida;
  RETURN v_saida;
END;
$$;

REVOKE ALL ON FUNCTION public.fc_idiomas_adicionar(text, text, text[], text) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.fc_idiomas_remover(text, text, text[]) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fc_idiomas_adicionar(text, text, text[], text) TO service_role;
GRANT EXECUTE ON FUNCTION public.fc_idiomas_remover(text, text, text[]) TO service_role;

-- 5) Conta apagada (limpeza de 30 dias) leva junto as compras de idioma; e-mail trocado no Admin leva junto também.
CREATE OR REPLACE FUNCTION public.fc_idiomas_apagar_conta()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.idiomas_compras WHERE email = lower(trim(OLD.email));
  RETURN OLD;
END;
$$;
CREATE OR REPLACE FUNCTION public.fc_idiomas_trocar_email()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF lower(trim(NEW.email)) IS DISTINCT FROM lower(trim(OLD.email)) THEN
    DELETE FROM public.idiomas_compras c WHERE c.email = lower(trim(NEW.email))
       AND EXISTS (SELECT 1 FROM public.idiomas_compras o WHERE o.email = lower(trim(OLD.email)) AND o.produto = c.produto);
    UPDATE public.idiomas_compras SET email = lower(trim(NEW.email)) WHERE email = lower(trim(OLD.email));
  END IF;
  RETURN NEW;
END;
$$;
REVOKE ALL ON FUNCTION public.fc_idiomas_trocar_email() FROM public, anon, authenticated;
DROP TRIGGER IF EXISTS fc_idiomas_trocar_email ON public.approved_emails;
CREATE TRIGGER fc_idiomas_trocar_email AFTER UPDATE OF email ON public.approved_emails
  FOR EACH ROW EXECUTE FUNCTION public.fc_idiomas_trocar_email();
REVOKE ALL ON FUNCTION public.fc_idiomas_apagar_conta() FROM public, anon, authenticated;
DROP TRIGGER IF EXISTS fc_idiomas_apagar_conta ON public.approved_emails;
CREATE TRIGGER fc_idiomas_apagar_conta AFTER DELETE ON public.approved_emails
  FOR EACH ROW EXECUTE FUNCTION public.fc_idiomas_apagar_conta();

-- 6) RPC do login: mesma de 14/11 + idiomas_extras.
CREATE OR REPLACE FUNCTION public.app_access_info(_email text)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'status', CASE
      WHEN a.id IS NULL THEN 'not_approved'
      WHEN a.bloqueado THEN 'blocked'
      WHEN a.expires_at IS NOT NULL AND a.expires_at < now() THEN 'expired'
      ELSE 'ok'
    END,
    'plan', a.plan,
    'expires_at', a.expires_at,
    'idiomas_liberados', COALESCE(a.idiomas_liberados, false),
    'idiomas_extras', to_jsonb(COALESCE(a.idiomas_extras, '{}'::text[]))
  )
  FROM (SELECT lower(trim(_email)) AS email) q
  LEFT JOIN public.approved_emails a ON a.email = q.email;
$$;
REVOKE ALL ON FUNCTION public.app_access_info(text) FROM public;
GRANT EXECUTE ON FUNCTION public.app_access_info(text) TO anon, authenticated;

COMMIT;

-- SELECT column_name FROM information_schema.columns WHERE table_name = 'approved_emails' AND column_name = 'idiomas_extras';
