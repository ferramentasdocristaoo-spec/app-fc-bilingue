-- 2026-12-27 · Jarvis (pedido do dono) · A conta de admin que entra com E-MAIL + SENHA abre a Receita.
-- ADITIVA E IDEMPOTENTE. Depende de 20261121010000, 20261227010000 e 20261228010000.
--
-- O dono entra no app com e-mail + senha de admin (desde 23/12), sem sessão do Supabase Auth; a Receita só aceitava a
-- sessão e ficava fechada para ele. Agora a senha é trocada UMA vez por uma chave temporária (admin_receita_entrar):
--  · limite de erros por endereço (8 em 15 min) e por e-mail (40 em 1 h), para ninguém testar senha à vontade aqui;
--  · a chave é aleatória (32 bytes), vale 12 h, o banco guarda só o hash, e trocar a senha derruba todas;
--  · as RPCs admin_receita_* passam a aceitar a sessão de admin OU essa chave. A senha em si não abre nenhuma delas.
BEGIN;

CREATE TABLE IF NOT EXISTS public.admin_chaves (
  hash text PRIMARY KEY, email text NOT NULL, origem text NOT NULL DEFAULT '?', criada_em timestamptz NOT NULL DEFAULT now(), expira_em timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS public.admin_tentativas (
  id bigserial PRIMARY KEY, email text NOT NULL, origem text NOT NULL, em timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS admin_tentativas_em_idx ON public.admin_tentativas (em);
ALTER TABLE public.admin_chaves ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_tentativas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.admin_chaves, public.admin_tentativas FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.admin_tentativas_id_seq FROM anon, authenticated;

-- Devolve {"chave": "..."} ou {"erro": "senha" | "tentativas"}. Não usa RAISE: o erro precisa ficar contado.
CREATE OR REPLACE FUNCTION public.admin_receita_entrar(_admin_email text, _admin_password text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, extensions AS $$
DECLARE
  v_email text := left(lower(trim(coalesce(_admin_email, ''))), 200);
  v_h jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
  -- cf-connecting-ip é posto pela borda da Cloudflare na frente do Supabase; sem ele, o primeiro x-forwarded-for.
  v_origem text := left(coalesce(nullif(v_h ->> 'cf-connecting-ip', ''), nullif(trim(split_part(coalesce(v_h ->> 'x-forwarded-for', ''), ',', 1)), ''), '?'), 60);
  v_chave text;
BEGIN
  -- Um pedido por vez: sem isto, muitos pedidos juntos passariam do limite.
  PERFORM pg_advisory_xact_lock(hashtext('admin_receita_entrar'));
  DELETE FROM public.admin_tentativas WHERE em < now() - interval '1 day';
  DELETE FROM public.admin_chaves WHERE expira_em < now();
  IF (SELECT count(*) FROM public.admin_tentativas WHERE origem = v_origem AND em > now() - interval '15 minutes') >= 8
     -- O limite por e-mail não vale para o endereço que já entrou certo há pouco: um estranho não tranca o dono.
     OR ((SELECT count(*) FROM public.admin_tentativas WHERE email = v_email AND em > now() - interval '1 hour') >= 40
         AND NOT EXISTS (SELECT 1 FROM public.admin_chaves WHERE email = v_email AND origem = v_origem)) THEN
    RETURN jsonb_build_object('erro', 'tentativas');
  END IF;
  -- FOR SHARE: uma troca de senha ao mesmo tempo espera esta entrada (e o gatilho derruba a chave) ou já vale aqui.
  PERFORM 1 FROM public.admin_users a WHERE lower(a.email) = v_email AND coalesce(_admin_password, '') <> ''
     AND a.password_hash = extensions.crypt(_admin_password, a.password_hash) FOR SHARE;
  IF NOT FOUND THEN
    INSERT INTO public.admin_tentativas (email, origem) VALUES (v_email, v_origem);
    RETURN jsonb_build_object('erro', 'senha');
  END IF;
  v_chave := encode(extensions.gen_random_bytes(32), 'hex');
  INSERT INTO public.admin_chaves (hash, email, origem, expira_em)
  VALUES (encode(extensions.digest(v_chave, 'sha256'), 'hex'), v_email, v_origem, now() + interval '12 hours');
  RETURN jsonb_build_object('chave', v_chave);
END;
$$;

CREATE OR REPLACE FUNCTION public.receita_autorizado(_admin_email text, _chave text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, extensions AS $$
  SELECT public.is_session_admin() OR (
    length(coalesce(_chave, '')) = 64 AND EXISTS (
      SELECT 1 FROM public.admin_chaves k JOIN public.admin_users a ON lower(a.email) = k.email
      WHERE k.hash = encode(extensions.digest(_chave, 'sha256'), 'hex')
        AND k.email = lower(trim(coalesce(_admin_email, ''))) AND k.expira_em > now()));
$$;

-- Trocou a senha (ou o e-mail, ou saiu dos admins): as chaves daquela conta deixam de valer.
CREATE OR REPLACE FUNCTION public.admin_chaves_derrubar()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  DELETE FROM public.admin_chaves WHERE email = lower(OLD.email);
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS admin_chaves_derrubar ON public.admin_users;
CREATE TRIGGER admin_chaves_derrubar AFTER DELETE OR UPDATE OF password_hash, email ON public.admin_users
  FOR EACH ROW EXECUTE FUNCTION public.admin_chaves_derrubar();

REVOKE ALL ON FUNCTION public.admin_receita_entrar(text, text) FROM public;
GRANT EXECUTE ON FUNCTION public.admin_receita_entrar(text, text) TO anon, authenticated;
REVOKE ALL ON FUNCTION public.receita_autorizado(text, text) FROM public, anon, authenticated;
REVOKE ALL ON FUNCTION public.admin_chaves_derrubar() FROM public, anon, authenticated;

-- As 6 leituras da Receita: troca só a linha da permissão, o resto fica como está no banco.
DO $do$
DECLARE r record; v_def text; v_n integer := 0;
BEGIN
  FOR r IN SELECT p.oid, p.oid::regprocedure AS assinatura FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
            WHERE n.nspname = 'public' AND p.proname IN ('admin_receita_resumo', 'admin_receita_faturas', 'admin_receita_assinantes',
              'admin_receita_uso', 'admin_receita_cliente', 'admin_receita_consumo')
  LOOP
    v_def := replace(pg_get_functiondef(r.oid), 'IF NOT public.is_session_admin() THEN',
                     'IF NOT public.receita_autorizado(_admin_email, _admin_password) THEN');
    IF position('receita_autorizado(_admin_email, _admin_password)' IN v_def) = 0 THEN
      RAISE EXCEPTION 'permissão não encontrada em %', r.assinatura;
    END IF;
    EXECUTE v_def;
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon, authenticated', r.assinatura);
    v_n := v_n + 1;
  END LOOP;
  IF v_n <> 6 THEN RAISE EXCEPTION 'esperava 6 leituras da Receita, achei %', v_n; END IF;
END
$do$;

COMMIT;

-- VOLTAR ATRÁS: rodar de novo 20261227010000 e 20261228010000 (voltam a aceitar só a sessão) e depois:
--   DROP TRIGGER IF EXISTS admin_chaves_derrubar ON public.admin_users;
--   DROP FUNCTION IF EXISTS public.admin_receita_entrar(text, text), public.receita_autorizado(text, text), public.admin_chaves_derrubar();
--   DROP TABLE IF EXISTS public.admin_chaves, public.admin_tentativas;
