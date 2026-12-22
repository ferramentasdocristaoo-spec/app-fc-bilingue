-- =============================================================================================
-- 2026-12-22 · FC bilíngue — ENTREGA DAS ASSINATURAS (SQL único, idempotente)
-- Projeto Supabase rwyyggtsjbwnwzsnlkgy (FC-Bilingue). Pode rodar mais de uma vez.
--
-- O que faz:
--   1) migration 20261114010000_sku_plans_e_idiomas.sql (sku_plans.unlocks_languages,
--      approved_emails.idiomas_liberados/updated_at e a RPC app_access_info do login);
--   2) migration 20261222010000_assinaturas_eventos.sql (approved_emails.assinatura_status e a
--      tabela purchase_webhook_eventos, que impede aviso repetido de estender a validade 2x);
--   3) os 12 produtos da KawaiPay no sku_plans, cada um pelo SKU E pelo id (uuid) — o webhook
--      compara os dois. O webhook usa uma linha só por produto (não soma em dobro).
--
-- ORDEM: rodar este SQL ANTES de publicar a função purchase-webhook nova.
--
-- Não mexe em nenhum cadastro de cliente (approved_emails só ganha colunas com padrão).
-- Regras de plano:
--   br_*   = Brasil, só pt-BR (outros idiomas = adicional pago). Um produto por plano: months fixo.
--   intl_* = internacional, os 6 idiomas MENOS pt-BR (o app decide pelo nome do plano; por isso
--            unlocks_languages = false). UM produto com 4 planos (mensal/trimestral/semestral/anual):
--            a duração vem do evento (billing_interval) e o webhook grava intl_mensal/_3m/_6m/_12m;
--            months = 1 aqui é só a reserva se o evento não trouxer o período.
-- =============================================================================================

BEGIN;

-- ---------- 1) migration 20261114010000_sku_plans_e_idiomas.sql ----------
-- 2026-11-14 · Planos por SKU da KawaiPay + trava de idiomas (FC bilíngue).
-- NÃO aplicada automaticamente: o dono roda (roteiro em PENDENTE-JARVIS.md).
-- Idempotente: pode rodar de novo sem estragar o que já existe em produção.

-- 1) Mapa SKU → plano. A tabela já existe em produção (o purchase-webhook lê plan_name/months);
--    aqui só garantimos a estrutura e a coluna nova.
CREATE TABLE IF NOT EXISTS public.sku_plans (
  sku text PRIMARY KEY,
  plan_name text NOT NULL,
  months integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.sku_plans ADD COLUMN IF NOT EXISTS months integer NOT NULL DEFAULT 1;
ALTER TABLE public.sku_plans ADD COLUMN IF NOT EXISTS created_at timestamptz NOT NULL DEFAULT now();
-- Adicional de idiomas (order bump) e planos internacionais: liberam os 7 idiomas.
ALTER TABLE public.sku_plans ADD COLUMN IF NOT EXISTS unlocks_languages boolean NOT NULL DEFAULT false;
-- months = 0 → o SKU não dá validade própria (só o adicional de idiomas).
ALTER TABLE public.sku_plans DROP CONSTRAINT IF EXISTS sku_plans_months_check;
ALTER TABLE public.sku_plans ADD CONSTRAINT sku_plans_months_check CHECK (months >= 0) NOT VALID; -- NOT VALID: não reprova linhas antigas
-- Só o webhook (service role) lê e escreve; sem política pública.
ALTER TABLE public.sku_plans ENABLE ROW LEVEL SECURITY;

-- 2) Flag por usuário: idiomas além do pt-BR liberados (adicional pago ou plano internacional).
ALTER TABLE public.approved_emails ADD COLUMN IF NOT EXISTS idiomas_liberados boolean NOT NULL DEFAULT false;
ALTER TABLE public.approved_emails ADD COLUMN IF NOT EXISTS updated_at timestamptz;

-- 3) RPC lida pelo app no login: status + plano, sem expor a tabela.
--    app_access_status(text) continua igual (o Worker fc-content usa).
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
    'idiomas_liberados', COALESCE(a.idiomas_liberados, false)
  )
  FROM (SELECT lower(trim(_email)) AS email) q
  LEFT JOIN public.approved_emails a ON a.email = q.email;
$$;

REVOKE ALL ON FUNCTION public.app_access_info(text) FROM public;
GRANT EXECUTE ON FUNCTION public.app_access_info(text) TO anon, authenticated;

-- ---------- 2) migration 20261222010000_assinaturas_eventos.sql ----------
-- 2026-12-22 · Entrega das assinaturas (FC bilíngue): status da assinatura + trava de aviso repetido.
-- Idempotente. Roda depois da 20261114010000_sku_plans_e_idiomas.sql.

-- Status da assinatura no cadastro (ativa / cancelada / atrasada / reembolsada / chargeback).
-- Só informativo: quem decide o acesso continua sendo expires_at + bloqueado.
ALTER TABLE public.approved_emails ADD COLUMN IF NOT EXISTS assinatura_status text;

-- Avisos da KawaiPay já aplicados (a KawaiPay reenvia quando a resposta falha/demora):
-- o purchase-webhook não estende a validade duas vezes pelo mesmo aviso.
CREATE TABLE IF NOT EXISTS public.purchase_webhook_eventos (
  chave text PRIMARY KEY,
  email text,
  evento text,
  created_at timestamptz NOT NULL DEFAULT now()
);
-- Só o webhook (service role) lê e escreve; sem política pública.
ALTER TABLE public.purchase_webhook_eventos ENABLE ROW LEVEL SECURITY;

-- ---------- 3) produtos KawaiPay → planos ----------
-- Sem DELETE e sem ON CONFLICT: a sku_plans de produção foi criada fora das migrations (pode não ter
-- chave única em sku, e apagar poderia acionar FK). Atualiza o que existe e insere o que falta.
CREATE TEMP TABLE _fc_planos (sku text, plan_name text, months integer, unlocks_languages boolean) ON COMMIT DROP;
INSERT INTO _fc_planos (sku, plan_name, months, unlocks_languages) VALUES
  ('KS10594', 'br_mensal', 1, false), -- 10609 BR 1M (R$ 15) · SKU
  ('2c52d1a5-e569-438c-b358-bc7289f0fba2', 'br_mensal', 1, false), -- 10609 BR 1M (R$ 15) · id
  ('KS10595', 'br_3m', 3, false), -- 10610 BR 3M (R$ 37) · SKU
  ('767e7c85-a369-4b9b-a934-d620387c1e6c', 'br_3m', 3, false), -- 10610 BR 3M (R$ 37) · id
  ('KS10596', 'br_6m', 6, false), -- 10611 BR 6M (R$ 67) · SKU
  ('7ea7868a-266b-412b-bc52-bb5e1724ffb1', 'br_6m', 6, false), -- 10611 BR 6M (R$ 67) · id
  ('KS10597', 'br_12m', 12, false), -- 10612 BR 12M (R$ 127) · SKU
  ('873a311c-efed-4e76-99f7-a8d45ccea7ba', 'br_12m', 12, false), -- 10612 BR 12M (R$ 127) · id
  ('KS10834', 'intl_mensal', 1, false), -- 10849 EN USD · SKU
  ('1e2b6228-897c-4213-9ef6-9526ee87988e', 'intl_mensal', 1, false), -- 10849 EN USD · id
  ('KS10835', 'intl_mensal', 1, false), -- 10850 EN GBP · SKU
  ('7c54962d-2b9a-4674-b7e5-8fa5b3dfc7d8', 'intl_mensal', 1, false), -- 10850 EN GBP · id
  ('KS10837', 'intl_mensal', 1, false), -- 10852 ES USD · SKU
  ('d6cbf671-312f-4245-a214-34f23089e0d2', 'intl_mensal', 1, false), -- 10852 ES USD · id
  ('KS10838', 'intl_mensal', 1, false), -- 10853 ES EUR · SKU
  ('ecc1f556-fe6f-4985-919d-3ffdfeb24999', 'intl_mensal', 1, false), -- 10853 ES EUR · id
  ('KS10839', 'intl_mensal', 1, false), -- 10854 PT EUR · SKU
  ('2c2ed306-c1f0-4e25-90fc-103f389ce42a', 'intl_mensal', 1, false), -- 10854 PT EUR · id
  ('KS10840', 'intl_mensal', 1, false), -- 10855 DE EUR · SKU
  ('14b664c5-43bf-4048-b1d0-dee6882c7e90', 'intl_mensal', 1, false), -- 10855 DE EUR · id
  ('KS10841', 'intl_mensal', 1, false), -- 10856 FR EUR · SKU
  ('e3605717-13d7-4c12-9d9c-215515727907', 'intl_mensal', 1, false), -- 10856 FR EUR · id
  ('KS10842', 'intl_mensal', 1, false), -- 10857 IT EUR · SKU
  ('6e20e7e1-0a09-49fe-a0e3-7926037b11cc', 'intl_mensal', 1, false) -- 10857 IT EUR · id
;

UPDATE public.sku_plans s
   SET plan_name = n.plan_name, months = n.months, unlocks_languages = n.unlocks_languages
  FROM _fc_planos n
 WHERE s.sku = n.sku;

INSERT INTO public.sku_plans (sku, plan_name, months, unlocks_languages)
SELECT n.sku, n.plan_name, n.months, n.unlocks_languages
  FROM _fc_planos n
 WHERE NOT EXISTS (SELECT 1 FROM public.sku_plans s WHERE s.sku = n.sku);

COMMIT;

-- Conferir (deve dar 8 br_* e 16 intl_mensal, nenhum com unlocks_languages):
-- SELECT plan_name, unlocks_languages, count(*) FROM public.sku_plans WHERE sku IN ('KS10594', '2c52d1a5-e569-438c-b358-bc7289f0fba2', 'KS10595', '767e7c85-a369-4b9b-a934-d620387c1e6c', 'KS10596', '7ea7868a-266b-412b-bc52-bb5e1724ffb1', 'KS10597', '873a311c-efed-4e76-99f7-a8d45ccea7ba', 'KS10834', '1e2b6228-897c-4213-9ef6-9526ee87988e', 'KS10835', '7c54962d-2b9a-4674-b7e5-8fa5b3dfc7d8', 'KS10837', 'd6cbf671-312f-4245-a214-34f23089e0d2', 'KS10838', 'ecc1f556-fe6f-4985-919d-3ffdfeb24999', 'KS10839', '2c2ed306-c1f0-4e25-90fc-103f389ce42a', 'KS10840', '14b664c5-43bf-4048-b1d0-dee6882c7e90', 'KS10841', 'e3605717-13d7-4c12-9d9c-215515727907', 'KS10842', '6e20e7e1-0a09-49fe-a0e3-7926037b11cc') GROUP BY 1, 2 ORDER BY 1;
-- Planos que ainda ligam idiomas (adicional / linhas antigas):
-- SELECT sku, plan_name, months FROM public.sku_plans WHERE unlocks_languages OR plan_name LIKE 'intl%' ORDER BY 2;
-- SELECT column_name FROM information_schema.columns WHERE table_name = 'approved_emails' AND column_name IN ('idiomas_liberados','assinatura_status','updated_at');
