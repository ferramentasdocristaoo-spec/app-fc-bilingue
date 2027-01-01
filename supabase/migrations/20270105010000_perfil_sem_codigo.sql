-- Meu perfil sem código (decisão do dono, 01/01/2027): quem já está dentro do app edita foto e nome e vê o plano direto.
-- O código do e-mail fica só na ENTRADA (login por código, 20270102010000).
--   Login por código DESLIGADO: vale a mesma confiança do login de hoje (o e-mail). O app abre uma sessão do perfil.
--   Login por código LIGADO: vale qualquer dispositivo conectado da conta; sessão aberta sem código deixa de valer sozinha.
-- O nome que veio da compra só aparece para quem já confirmou um código. Aditiva; rodar depois do 20270102010000. Pode rodar de novo.
BEGIN;
CREATE TABLE IF NOT EXISTS public.perfil_sessoes (
  hash text PRIMARY KEY, conta_id uuid NOT NULL REFERENCES public.approved_emails(id) ON DELETE CASCADE,
  email text NOT NULL, criada_em timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS perfil_sessoes_conta ON public.perfil_sessoes (conta_id, criada_em DESC);
ALTER TABLE public.perfil_sessoes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.perfil_sessoes FROM public, anon, authenticated;

CREATE OR REPLACE FUNCTION public.fc_conta_da_chave(_chave text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(
    (SELECT a.id FROM public.assinatura_chaves k JOIN public.approved_emails a ON lower(a.email) = k.email
      WHERE k.hash = public.fc_ap_hash(_chave) AND k.expira_em > now() LIMIT 1),
    CASE WHEN (SELECT c.exigir FROM public.login_config c)
      THEN (SELECT d.conta_id FROM public.aparelhos d WHERE d.chave_hash = public.fc_ap_hash(_chave) AND d.bloqueado_em IS NULL AND d.expira_em > now())
      ELSE (SELECT a.id FROM public.perfil_sessoes s JOIN public.approved_emails a ON a.id = s.conta_id AND lower(a.email) = s.email WHERE s.hash = public.fc_ap_hash(_chave)) END);
$$;

-- Abre a sessão do perfil. false = login por código ligado (o dispositivo conectado já vale) ou conta sem acesso.
CREATE OR REPLACE FUNCTION public.perfil_abrir(_email text, _chave text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE h text := public.fc_ap_hash(_chave); v_email text := lower(btrim(coalesce(_email, ''))); v_conta uuid;
BEGIN
  IF h IS NULL OR coalesce((SELECT c.exigir FROM public.login_config c), true) THEN RETURN false; END IF;
  v_conta := public.fc_ap_conta(v_email);
  IF v_conta IS NULL THEN RETURN false; END IF;
  INSERT INTO public.perfil_sessoes (hash, conta_id, email) VALUES (h, v_conta, v_email) ON CONFLICT (hash) DO NOTHING;
  -- Guarda só as 30 mais novas por conta. Quem perder a sua abre outra sem perceber.
  DELETE FROM public.perfil_sessoes s WHERE s.conta_id = v_conta AND s.hash <> h
     AND s.hash NOT IN (SELECT x.hash FROM public.perfil_sessoes x WHERE x.conta_id = v_conta ORDER BY x.criada_em DESC LIMIT 30);
  RETURN EXISTS (SELECT 1 FROM public.perfil_sessoes s WHERE s.hash = h AND s.conta_id = v_conta AND s.email = v_email);
END;
$$;
REVOKE ALL ON FUNCTION public.perfil_abrir(text, text) FROM public;
GRANT EXECUTE ON FUNCTION public.perfil_abrir(text, text) TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.fc_perfil_ler(_chave text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('email', lower(a.email), 'nome', p.nome, 'foto', p.foto,
      'nome_compra', CASE WHEN EXISTS (SELECT 1 FROM public.assinatura_chaves k WHERE k.hash = public.fc_ap_hash(_chave) AND k.expira_em > now()) THEN
                      (SELECT c.nome FROM public.receita_cobrancas c WHERE lower(c.email) = lower(a.email) AND nullif(btrim(c.nome), '') IS NOT NULL
                        ORDER BY c.paga_em DESC NULLS LAST LIMIT 1) END)
    FROM public.approved_emails a LEFT JOIN public.perfis p ON p.conta_id = a.id
   WHERE a.id = public.fc_conta_da_chave(_chave);
$$;

-- Igual à do 20261231010000; muda só quem pode ler (fc_conta_da_chave).
CREATE OR REPLACE FUNCTION public.minha_assinatura(_chave text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object(
      'email', a.email, 'plano', a.plan, 'sku', a.sku, 'expires_at', a.expires_at,
      'moeda', u.moeda, 'valor', u.valor, 'meses', u.periodo_meses,
      'renova', CASE
        WHEN a.bloqueado OR coalesce(a.assinatura_status, '') IN ('cancelada', 'reembolsada', 'chargeback') THEN 'nao'
        WHEN lower(coalesce(v.forma, '')) IN ('card', 'credit_card', 'cartao', 'cartão') THEN 'sim'
        WHEN lower(coalesce(v.forma, '')) = 'pix' THEN 'pix'
        ELSE 'nao_sei' END)
    FROM public.approved_emails a
    LEFT JOIN LATERAL (SELECT c.moeda, c.valor, c.periodo_meses FROM public.receita_cobrancas c
                        WHERE lower(c.email) = lower(a.email) AND c.tipo IN ('primeira', 'renovacao') AND c.status = 'paga'
                        ORDER BY c.paga_em DESC NULLS LAST LIMIT 1) u ON true
    LEFT JOIN LATERAL (SELECT w.forma FROM public.fc_assinaturas_vivas(lower(a.email)) w ORDER BY w.paga_em DESC LIMIT 1) v ON true
   WHERE a.id = public.fc_conta_da_chave(_chave);
$$;
REVOKE ALL ON FUNCTION public.fc_conta_da_chave(text), public.fc_perfil_ler(text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fc_conta_da_chave(text), public.fc_perfil_ler(text) TO service_role;
NOTIFY pgrst, 'reload schema';
COMMIT;

-- VOLTAR ATRÁS: rodar de novo fc_conta_da_chave e fc_perfil_ler do 20270101010000 e minha_assinatura do 20261231010000; depois
--   DROP FUNCTION IF EXISTS public.perfil_abrir(text, text); DROP TABLE IF EXISTS public.perfil_sessoes;
