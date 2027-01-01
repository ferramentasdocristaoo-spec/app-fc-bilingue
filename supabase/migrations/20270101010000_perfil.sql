-- =============================================================================================
-- 2027-01-01 · FC bilíngue: "Meu perfil" (nome e foto). Jafé.
-- Projeto Supabase rwyyggtsjbwnwzsnlkgy. SÓ ADITIVA E IDEMPOTENTE: pode rodar de novo.
-- Depende de 20261231010000 (chave do aparelho). Colar no SQL Editor (não usar db push).
--
-- · perfis: separado do cadastro de acesso e ligado ao ID da conta (approved_emails.id), nunca ao e-mail: trocar o e-mail não
--   perde o perfil; apagar a conta (pelo Admin ou pela limpeza de 30 dias) apaga o perfil e a foto.
-- · Pensado para a comunidade futura: só nome e foto poderão ser públicos um dia. E-mail, telefone e plano não estão aqui.
-- · Hoje NINGUÉM lê a tabela direto (RLS ligada, sem política). Cada pessoa só chega ao próprio perfil pela função perfil, que
--   confere a chave do aparelho. O login do app não tem sessão do Supabase, então não há auth.uid() para uma política usar.
-- · Foto: bucket privado, só JPEG, até 260 KB. Arquivo só se apaga pela API do Storage: o banco põe o caminho numa fila e a
--   função perfil apaga (na hora, ou pelo agendador de hora em hora quando a conta é excluída pelo banco).
-- =============================================================================================
BEGIN;

DO $$ BEGIN
  IF to_regclass('public.assinatura_chaves') IS NULL THEN RAISE EXCEPTION 'Rode antes a migração 20261231010000 (Minha assinatura).'; END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.perfis (
  conta_id uuid PRIMARY KEY REFERENCES public.approved_emails(id) ON DELETE CASCADE,
  nome text CHECK (char_length(nome) BETWEEN 2 AND 40 AND nome !~ '[<>[:cntrl:]]'),
  foto text UNIQUE,
  criado_em timestamptz NOT NULL DEFAULT now(),
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT perfis_foto_da_conta CHECK (foto IS NULL OR foto LIKE conta_id::text || '/%'));
COMMENT ON TABLE public.perfis IS 'Nome e foto de exibição. Nunca guardar aqui e-mail, telefone ou plano.';

-- Caminhos a apagar do bucket. Foto nova nasce aqui com 1 h de prazo e sai quando é gravada no perfil (nenhum arquivo esquecido).
CREATE TABLE IF NOT EXISTS public.perfil_fotos_fila (caminho text PRIMARY KEY, apagar_em timestamptz NOT NULL DEFAULT now());
-- Envios de foto por conta (limite de 20 por dia).
CREATE TABLE IF NOT EXISTS public.perfil_envios (conta_id uuid NOT NULL REFERENCES public.approved_emails(id) ON DELETE CASCADE, em timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS perfil_envios_idx ON public.perfil_envios (conta_id, em);

ALTER TABLE public.perfis ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perfil_fotos_fila ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.perfil_envios ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.perfis, public.perfil_fotos_fila, public.perfil_envios FROM public, anon, authenticated;

-- Bucket privado, sem política em storage.objects: só o serviço grava, lê e assina os links.
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('perfil-fotos', 'perfil-fotos', false, 260000, ARRAY['image/jpeg'])
ON CONFLICT (id) DO UPDATE SET public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- ---------- A própria pessoa (só a função perfil chama) ----------
CREATE OR REPLACE FUNCTION public.fc_conta_da_chave(_chave text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
  SELECT a.id FROM public.assinatura_chaves k JOIN public.approved_emails a ON lower(a.email) = k.email
   WHERE length(coalesce(_chave, '')) = 64 AND k.expira_em > now() AND k.hash = encode(extensions.digest(_chave, 'sha256'), 'hex')
   LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION public.fc_perfil_ler(_chave text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('email', lower(a.email), 'nome', p.nome, 'foto', p.foto,
      'nome_compra', (SELECT c.nome FROM public.receita_cobrancas c WHERE lower(c.email) = lower(a.email) AND nullif(btrim(c.nome), '') IS NOT NULL
                       ORDER BY c.paga_em DESC NULLS LAST LIMIT 1))
    FROM public.approved_emails a LEFT JOIN public.perfis p ON p.conta_id = a.id
   WHERE a.id = public.fc_conta_da_chave(_chave);
$$;

CREATE OR REPLACE FUNCTION public.fc_perfil_nome(_chave text, _nome text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_conta uuid := public.fc_conta_da_chave(_chave);
BEGIN
  IF v_conta IS NULL THEN RETURN false; END IF;
  INSERT INTO public.perfis (conta_id, nome) VALUES (v_conta, _nome)
  ON CONFLICT (conta_id) DO UPDATE SET nome = excluded.nome, atualizado_em = now();
  RETURN true;
END;
$$;

CREATE OR REPLACE FUNCTION public.fc_perfil_foto_abrir(_chave text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_conta uuid := public.fc_conta_da_chave(_chave); v_caminho text;
BEGIN
  IF v_conta IS NULL THEN RETURN jsonb_build_object('motivo', 'sessao'); END IF;
  PERFORM pg_advisory_xact_lock(hashtext('fc_perfil:' || v_conta));
  DELETE FROM public.perfil_envios WHERE conta_id = v_conta AND em < now() - interval '1 day';
  IF (SELECT count(*) FROM public.perfil_envios WHERE conta_id = v_conta) >= 20 THEN RETURN jsonb_build_object('motivo', 'limite'); END IF;
  INSERT INTO public.perfil_envios (conta_id) VALUES (v_conta);
  v_caminho := v_conta || '/' || gen_random_uuid() || '.jpg';
  INSERT INTO public.perfil_fotos_fila (caminho, apagar_em) VALUES (v_caminho, now() + interval '1 hour');
  RETURN jsonb_build_object('caminho', v_caminho);
END;
$$;

-- _caminho null = tirar a foto. Caminho que não saiu de fc_perfil_foto_abrir desta conta é recusado.
CREATE OR REPLACE FUNCTION public.fc_perfil_foto_gravar(_chave text, _caminho text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_conta uuid := public.fc_conta_da_chave(_chave); v_antes text;
BEGIN
  IF v_conta IS NULL THEN RETURN false; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('fc_perfil:' || v_conta));
  IF _caminho IS NOT NULL THEN
    DELETE FROM public.perfil_fotos_fila WHERE caminho = _caminho AND caminho LIKE v_conta::text || '/%' AND apagar_em > now();
    IF NOT FOUND THEN RETURN false; END IF;
  END IF;
  SELECT foto INTO v_antes FROM public.perfis WHERE conta_id = v_conta;
  INSERT INTO public.perfis (conta_id, foto) VALUES (v_conta, _caminho)
  ON CONFLICT (conta_id) DO UPDATE SET foto = excluded.foto, atualizado_em = now();
  IF v_antes IS NOT NULL THEN INSERT INTO public.perfil_fotos_fila (caminho) VALUES (v_antes) ON CONFLICT (caminho) DO UPDATE SET apagar_em = now(); END IF;
  RETURN true;
END;
$$;

-- ---------- Fila de fotos a apagar ----------
CREATE OR REPLACE FUNCTION public.fc_perfil_fila() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(x.caminho), '[]'::jsonb) FROM (SELECT f.caminho FROM public.perfil_fotos_fila f
    WHERE f.apagar_em <= now() AND NOT EXISTS (SELECT 1 FROM public.perfis p WHERE p.foto = f.caminho) ORDER BY f.apagar_em LIMIT 100) x;
$$;
CREATE OR REPLACE FUNCTION public.fc_perfil_fila_feita(_caminhos jsonb) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  DELETE FROM public.perfil_fotos_fila WHERE apagar_em <= now() AND caminho IN (SELECT jsonb_array_elements_text(_caminhos));
$$;
-- Conta excluída (Admin ou limpeza de 30 dias): o perfil sai em cascata e a foto entra na fila.
CREATE OR REPLACE FUNCTION public.fc_perfil_apagado() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  INSERT INTO public.perfil_fotos_fila (caminho) VALUES (OLD.foto) ON CONFLICT (caminho) DO UPDATE SET apagar_em = now();
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS fc_perfil_apagado ON public.perfis;
CREATE TRIGGER fc_perfil_apagado AFTER DELETE ON public.perfis FOR EACH ROW WHEN (OLD.foto IS NOT NULL) EXECUTE FUNCTION public.fc_perfil_apagado();

REVOKE ALL ON FUNCTION public.fc_conta_da_chave(text), public.fc_perfil_ler(text), public.fc_perfil_nome(text, text), public.fc_perfil_foto_abrir(text),
  public.fc_perfil_foto_gravar(text, text), public.fc_perfil_fila(), public.fc_perfil_fila_feita(jsonb), public.fc_perfil_apagado() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.fc_perfil_ler(text), public.fc_perfil_nome(text, text), public.fc_perfil_foto_abrir(text),
  public.fc_perfil_foto_gravar(text, text), public.fc_perfil_fila(), public.fc_perfil_fila_feita(jsonb) TO service_role;

-- ---------- Ficha do cliente no Admin (mesma trava da Receita) ----------
CREATE OR REPLACE FUNCTION public.admin_perfil(_admin_email text, _admin_password text, _email text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.receita_autorizado(_admin_email, _admin_password) THEN RAISE EXCEPTION 'unauthorized'; END IF;
  RETURN (SELECT jsonb_build_object('nome', p.nome, 'foto', p.foto) FROM public.perfis p JOIN public.approved_emails a ON a.id = p.conta_id
           WHERE lower(a.email) = lower(btrim(_email)) LIMIT 1);
END;
$$;
CREATE OR REPLACE FUNCTION public.admin_perfil_tirar_foto(_admin_email text, _admin_password text, _email text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_conta uuid; v_foto text;
BEGIN
  IF NOT public.receita_autorizado(_admin_email, _admin_password) THEN RAISE EXCEPTION 'unauthorized'; END IF;
  SELECT p.conta_id, p.foto INTO v_conta, v_foto FROM public.perfis p JOIN public.approved_emails a ON a.id = p.conta_id
   WHERE lower(a.email) = lower(btrim(_email)) FOR UPDATE OF p;
  IF v_foto IS NULL THEN RETURN false; END IF;
  UPDATE public.perfis SET foto = NULL, atualizado_em = now() WHERE conta_id = v_conta;
  INSERT INTO public.perfil_fotos_fila (caminho) VALUES (v_foto) ON CONFLICT (caminho) DO UPDATE SET apagar_em = now();
  RETURN true;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_perfil(text, text, text), public.admin_perfil_tirar_foto(text, text, text) FROM public;
GRANT EXECUTE ON FUNCTION public.admin_perfil(text, text, text), public.admin_perfil_tirar_foto(text, text, text) TO anon, authenticated;

-- ---------- Agendador: de hora em hora, e só chama a função se houver foto a apagar ----------
DO $$
BEGIN
  IF to_regnamespace('cron') IS NULL OR to_regnamespace('net') IS NULL THEN RAISE NOTICE 'sem pg_cron/pg_net: fotos de contas excluídas só saem no próximo uso da função perfil'; RETURN; END IF;
  PERFORM cron.unschedule('fc-perfil-fotos') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'fc-perfil-fotos');
  PERFORM cron.schedule('fc-perfil-fotos', '23 * * * *', $cron$
    SELECT net.http_post(url := 'https://rwyyggtsjbwnwzsnlkgy.supabase.co/functions/v1/perfil', headers := '{"Content-Type":"application/json"}'::jsonb,
      body := '{"acao":"limpar"}'::jsonb, timeout_milliseconds := 30000)
    WHERE EXISTS (SELECT 1 FROM public.perfil_fotos_fila WHERE apagar_em <= now());
  $cron$);
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- VOLTAR ATRÁS (apaga nomes; esvaziar e apagar o bucket perfil-fotos pelo painel, em Storage):
--   SELECT cron.unschedule('fc-perfil-fotos');
--   DROP FUNCTION IF EXISTS public.admin_perfil(text, text, text), public.admin_perfil_tirar_foto(text, text, text), public.fc_perfil_ler(text),
--     public.fc_perfil_nome(text, text), public.fc_perfil_foto_abrir(text), public.fc_perfil_foto_gravar(text, text), public.fc_perfil_fila(),
--     public.fc_perfil_fila_feita(jsonb), public.fc_conta_da_chave(text);
--   DROP TABLE IF EXISTS public.perfis, public.perfil_envios, public.perfil_fotos_fila;
--   DROP FUNCTION IF EXISTS public.fc_perfil_apagado();
