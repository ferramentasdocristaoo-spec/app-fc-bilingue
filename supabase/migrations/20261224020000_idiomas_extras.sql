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
--   7) os 7 produtos no sku_plans, pelo SKU E pelo id (uuid) da KawaiPay (conferidos no banco da
--      KawaiPay em 24/12/2026, pasta "FC- Assinaturas BR").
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

-- 5) Conta apagada (limpeza de 30 dias) leva junto as compras de idioma.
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

-- 7) Produtos de idioma (months = 0: não dão nem mexem na validade).
CREATE TEMP TABLE _fc_idiomas (sku text, plan_name text, idiomas text[]) ON COMMIT DROP;
INSERT INTO _fc_idiomas (sku, plan_name, idiomas) VALUES
  ('KS10875', 'idiomas_todos', ARRAY['en', 'es', 'fr', 'de', 'it', 'pt-PT']), -- 10890 Todos os 6 idiomas R$ 99,90 · SKU
  ('ca456fb8-bd0a-4f7a-ad40-3dc921f33d5d', 'idiomas_todos', ARRAY['en', 'es', 'fr', 'de', 'it', 'pt-PT']), -- 10890 · id
  ('KS10876', 'idioma_en', ARRAY['en']), -- 10891 Inglês R$ 29,90 · SKU
  ('2eea6e7e-b8fd-4907-8c8b-ef17f4f58a4b', 'idioma_en', ARRAY['en']), -- 10891 · id
  ('KS10877', 'idioma_es', ARRAY['es']), -- 10892 Espanhol · SKU
  ('bc1f41e0-41ff-4020-b0aa-c68098b2aa30', 'idioma_es', ARRAY['es']), -- 10892 · id
  ('KS10878', 'idioma_fr', ARRAY['fr']), -- 10893 Francês · SKU
  ('f5ef92cf-b7f3-4424-8a59-bf01175e3caa', 'idioma_fr', ARRAY['fr']), -- 10893 · id
  ('KS10879', 'idioma_de', ARRAY['de']), -- 10894 Alemão · SKU
  ('0e7d4ee6-d12b-4792-96b6-43e75b683cf5', 'idioma_de', ARRAY['de']), -- 10894 · id
  ('KS10880', 'idioma_it', ARRAY['it']), -- 10895 Italiano · SKU
  ('624fba76-b12f-4d74-a2ff-44a74c81ed68', 'idioma_it', ARRAY['it']), -- 10895 · id
  ('KS10881', 'idioma_pt-PT', ARRAY['pt-PT']), -- 10896 Português de Portugal · SKU
  ('c9e0c79c-7cfb-46c8-aabe-26d7423d3c7a', 'idioma_pt-PT', ARRAY['pt-PT']) -- 10896 · id
;

UPDATE public.sku_plans s
   SET plan_name = n.plan_name, months = 0, unlocks_languages = false, idiomas = n.idiomas
  FROM _fc_idiomas n
 WHERE s.sku = n.sku;

INSERT INTO public.sku_plans (sku, plan_name, months, unlocks_languages, idiomas)
SELECT n.sku, n.plan_name, 0, false, n.idiomas
  FROM _fc_idiomas n
 WHERE NOT EXISTS (SELECT 1 FROM public.sku_plans s WHERE s.sku = n.sku);

COMMIT;

-- Conferir (14 linhas, months 0):
-- SELECT sku, plan_name, months, idiomas FROM public.sku_plans WHERE idiomas IS NOT NULL ORDER BY plan_name, sku;
-- SELECT column_name FROM information_schema.columns WHERE table_name = 'approved_emails' AND column_name = 'idiomas_extras';
