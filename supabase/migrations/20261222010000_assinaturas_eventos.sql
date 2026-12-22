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
