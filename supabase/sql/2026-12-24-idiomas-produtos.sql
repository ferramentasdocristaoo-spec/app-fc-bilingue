-- =============================================================================================
-- 2026-12-24 · FC bilíngue — PRODUTOS DE IDIOMA AVULSO no sku_plans (Jafé). Idempotente.
-- ORDEM: (1) migration 20261224020000_idiomas_extras.sql; (2) publicar a função purchase-webhook nova;
--        (3) ESTE arquivo. Rodar antes da função nova faria o webhook antigo tratar o idioma como o
--        adicional antigo (months = 0 → idiomas_liberados = true = os 7 idiomas).
-- SKU E id (uuid) de cada produto, conferidos no banco da KawaiPay em 24/12/2026 (pasta "FC- Assinaturas BR").
-- =============================================================================================

BEGIN;

-- Produtos de idioma (months = 0: não dão nem mexem na validade).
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
