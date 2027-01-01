-- =============================================================================================
-- 2027-01-01 · FC bilíngue: login com código e dispositivos conectados. Jafé.
-- Projeto Supabase rwyyggtsjbwnwzsnlkgy. SÓ ADITIVA E IDEMPOTENTE: pode rodar de novo (não muda a configuração já gravada).
-- Depende de 20261231010000 (código por e-mail e chave) e 20270101010000 (Meu perfil). Colar no SQL Editor (não usar db push).
--
-- NASCE DESLIGADA: com login_config.exigir = false tudo continua como hoje. Ligar e desligar não precisa de deploy:
--   SELECT public.fc_login_ligar(30);    -- liga agora, com 30 dias de transição para quem já está conectado
--   SELECT public.fc_login_desligar();   -- volta ao login só com o e-mail, na hora
--
-- · aparelhos: um por navegador. O aparelho guarda uma chave aleatória; aqui fica só o hash.
--     confirmado = entrou com código (ou senha de admin, ou liberação do suporte). A mesma chave vale no Meu perfil.
--     não confirmado = já estava conectado antes de ligar. Usa o app, mas não vê nem mexe em perfil, plano ou dispositivos.
-- · Dois limites por conta: celulares/tablets e computadores. Quem garante é o gatilho aparelhos_limite, com trava por conta.
-- · Ninguém lista, desconecta ou bloqueia só com o e-mail: toda função pública recebe a chave ou o token do aviso.
-- · RLS ligada e sem política: anon e authenticated não leem nenhuma tabela daqui.
-- =============================================================================================
BEGIN;

DO $$ BEGIN
  IF to_regclass('public.assinatura_chaves') IS NULL OR to_regclass('public.perfis') IS NULL OR to_regclass('public.uso_eventos') IS NULL THEN
    RAISE EXCEPTION 'Rode antes as migrações 20261228010000, 20261231010000 e 20270101010000.';
  END IF;
END $$;

-- ---------- Configuração: TODOS os limites ficam nesta linha ----------
CREATE TABLE IF NOT EXISTS public.login_config (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  exigir boolean NOT NULL DEFAULT false,                -- a chave de ligar e desligar
  ligado_em timestamptz,                                -- só vale como prova o uso registrado antes disto
  transicao_ate timestamptz,                            -- até aqui, quem já estava conectado entra sem código
  transicao_exige_prova boolean NOT NULL DEFAULT false, -- true: na transição, só quem tem prova de uso anterior
  max_celulares integer NOT NULL DEFAULT 3 CHECK (max_celulares BETWEEN 1 AND 20),
  max_computadores integer NOT NULL DEFAULT 2 CHECK (max_computadores BETWEEN 1 AND 20),
  max_antigos integer NOT NULL DEFAULT 10,              -- teto por conta dos que entram sem código na transição
  antigos_origem_dia integer NOT NULL DEFAULT 20,
  celular_dias integer NOT NULL DEFAULT 180,            -- sem uso por este tempo: pede código de novo
  computador_dias integer NOT NULL DEFAULT 30,
  alheio_horas integer NOT NULL DEFAULT 12,             -- "este computador não é meu"
  codigo_minutos integer NOT NULL DEFAULT 15,
  codigo_erros integer NOT NULL DEFAULT 5,
  codigos_email_hora integer NOT NULL DEFAULT 3,
  codigos_email_dia integer NOT NULL DEFAULT 6,
  codigos_origem_dia integer NOT NULL DEFAULT 20,       -- operadora de celular e igreja dividem o mesmo endereço
  erros_origem_dia integer NOT NULL DEFAULT 40,
  codigos_dia integer NOT NULL DEFAULT 60,              -- plano grátis do Resend: 100 por dia somando a venda
  avisos_email_dia integer NOT NULL DEFAULT 15,
  emails_dia integer NOT NULL DEFAULT 85,               -- códigos + avisos + e-mails da venda
  liberacao_minutos integer NOT NULL DEFAULT 60);
INSERT INTO public.login_config (id) VALUES (true) ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.aparelhos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conta_id uuid NOT NULL REFERENCES public.approved_emails(id) ON DELETE CASCADE,
  chave_hash text NOT NULL UNIQUE CHECK (chave_hash ~ '^[0-9a-f]{64}$'),
  confirmado boolean NOT NULL DEFAULT false,
  entrada text NOT NULL CHECK (entrada IN ('codigo', 'suporte', 'admin', 'antigo')),
  grupo text NOT NULL CHECK (grupo IN ('celular', 'computador')), -- decidido na entrada: não muda depois
  tipo text NOT NULL, sistema text NOT NULL, navegador text NOT NULL,
  instalado boolean NOT NULL DEFAULT false,
  temporario boolean NOT NULL DEFAULT false,
  prova text UNIQUE,
  idioma text, push_token text,
  criado_em timestamptz NOT NULL DEFAULT now(),
  ultimo_uso timestamptz NOT NULL DEFAULT now(),
  expira_em timestamptz NOT NULL,
  bloqueado_em timestamptz);
CREATE INDEX IF NOT EXISTS aparelhos_conta_idx ON public.aparelhos (conta_id);
COMMENT ON TABLE public.aparelhos IS 'Só o que o navegador informa (sistema, navegador, tipo). Nunca guardar endereço IP, localização ou impressão digital.';

-- Conta que já desconectou ou bloqueou alguém: ninguém mais entra nela sem código, mesmo na transição.
CREATE TABLE IF NOT EXISTS public.aparelhos_contas (
  conta_id uuid PRIMARY KEY REFERENCES public.approved_emails(id) ON DELETE CASCADE, sem_transicao_em timestamptz NOT NULL DEFAULT now());

-- "Foi você?": um por dispositivo novo. Uma resposta só; vale 7 dias. Sai junto com o dispositivo.
CREATE TABLE IF NOT EXISTS public.aparelhos_avisos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  aparelho_id uuid NOT NULL UNIQUE REFERENCES public.aparelhos(id) ON DELETE CASCADE,
  token_hash text UNIQUE, criado_em timestamptz NOT NULL DEFAULT now(), expira_em timestamptz NOT NULL DEFAULT now() + interval '7 days',
  resposta text CHECK (resposta IN ('sim', 'nao')), respondido_em timestamptz);
-- E-mails de aviso mandados (conta para o teto do dia mesmo que o dispositivo saia depois).
CREATE TABLE IF NOT EXISTS public.avisos_emails (id bigserial PRIMARY KEY, em timestamptz NOT NULL DEFAULT now());

-- Histórico para o suporte. Sai com a conta.
CREATE TABLE IF NOT EXISTS public.aparelhos_registro (
  id bigserial PRIMARY KEY, conta_id uuid NOT NULL REFERENCES public.approved_emails(id) ON DELETE CASCADE,
  em timestamptz NOT NULL DEFAULT now(), acao text NOT NULL, aparelho text, quem text NOT NULL, motivo text);
CREATE INDEX IF NOT EXISTS aparelhos_registro_idx ON public.aparelhos_registro (conta_id, em DESC);

-- Código errado e entrada sem código, por endereço de internet. Some em 1 dia.
CREATE TABLE IF NOT EXISTS public.login_tentativas (id bigserial PRIMARY KEY, origem text NOT NULL, tipo text NOT NULL, em timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS login_tentativas_idx ON public.login_tentativas (origem, tipo);

-- Código certo mas sem vaga: a chave do próprio aparelho vale 30 min para escolher quem sai, sem gastar outro e-mail.
ALTER TABLE public.assinatura_codigos ADD COLUMN IF NOT EXISTS vale_ate timestamptz;
ALTER TABLE public.assinatura_codigos ADD COLUMN IF NOT EXISTS chave_hash text;
ALTER TABLE public.assinatura_codigos ADD COLUMN IF NOT EXISTS confirmado_em timestamptz;

DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['login_config', 'aparelhos', 'aparelhos_contas', 'aparelhos_avisos', 'avisos_emails', 'aparelhos_registro', 'login_tentativas'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM public, anon, authenticated', t);
  END LOOP;
END $$;
REVOKE ALL ON SEQUENCE public.avisos_emails_id_seq, public.aparelhos_registro_id_seq, public.login_tentativas_id_seq FROM public, anon, authenticated;

-- ---------- Peças internas ----------
CREATE OR REPLACE FUNCTION public.fc_ap_hash(_chave text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path = public, extensions, pg_temp AS $$
  SELECT CASE WHEN _chave ~ '^[0-9a-f]{64}$' THEN encode(extensions.digest(_chave, 'sha256'), 'hex') END;
$$;
-- Conta com acesso liberado e em dia.
CREATE OR REPLACE FUNCTION public.fc_ap_conta(_email text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT a.id FROM public.approved_emails a WHERE lower(a.email) = lower(btrim(coalesce(_email, '')))
     AND NOT coalesce(a.bloqueado, false) AND (a.expires_at IS NULL OR a.expires_at > now()) LIMIT 1;
$$;
-- O que o navegador disse, só com valores conhecidos. iPhone, iPad e Android nunca contam como computador.
CREATE OR REPLACE FUNCTION public.fc_ap_info(_ap jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('sistema', s.s, 'tipo', t.t, 'grupo', CASE WHEN t.t = 'computador' THEN 'computador' ELSE 'celular' END,
      'navegador', CASE WHEN _ap ->> 'navegador' IN ('safari', 'chrome', 'edge', 'firefox', 'samsung', 'opera', 'instagram', 'facebook') THEN _ap ->> 'navegador' ELSE 'outro' END,
      'instalado', coalesce(_ap -> 'instalado' = 'true'::jsonb, false),
      'temporario', t.t = 'computador' AND coalesce(_ap -> 'temporario' = 'true'::jsonb, false),
      'idioma', CASE WHEN _ap ->> 'idioma' ~ '^[a-z]{2}(-[A-Z]{2})?$' THEN _ap ->> 'idioma' END)
    FROM (SELECT CASE WHEN _ap ->> 'sistema' IN ('iphone', 'ipad', 'android', 'windows', 'mac', 'linux') THEN _ap ->> 'sistema' ELSE 'outro' END AS s) s,
  LATERAL (SELECT CASE WHEN s.s = 'ipad' OR _ap ->> 'tipo' = 'tablet' THEN 'tablet' WHEN s.s IN ('iphone', 'android') OR _ap ->> 'tipo' = 'celular' THEN 'celular' ELSE 'computador' END AS t) t;
$$;
CREATE OR REPLACE FUNCTION public.fc_ap_prazo(_grupo text, _temporario boolean) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT now() + CASE WHEN _temporario THEN make_interval(hours => c.alheio_horas) WHEN _grupo = 'computador' THEN make_interval(days => c.computador_dias)
                      ELSE make_interval(days => c.celular_dias) END FROM public.login_config c;
$$;
CREATE OR REPLACE FUNCTION public.fc_ap_json(_a public.aparelhos, _este uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('id', _a.id, 'grupo', _a.grupo, 'tipo', _a.tipo, 'sistema', _a.sistema, 'navegador', _a.navegador, 'instalado', _a.instalado,
    'temporario', _a.temporario, 'confirmado', _a.confirmado, 'desde', _a.criado_em, 'ultimo_uso', _a.ultimo_uso, 'bloqueado_em', _a.bloqueado_em, 'este', _a.id IS NOT DISTINCT FROM _este);
$$;
CREATE OR REPLACE FUNCTION public.fc_ap_lista(_conta uuid, _este uuid, _grupo text DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(public.fc_ap_json(a, _este) ORDER BY (a.id = _este) DESC NULLS LAST, a.ultimo_uso DESC), '[]'::jsonb)
    FROM public.aparelhos a WHERE a.conta_id = _conta AND a.bloqueado_em IS NULL AND a.expira_em > now() AND (_grupo IS NULL OR a.grupo = _grupo);
$$;
CREATE OR REPLACE FUNCTION public.fc_ap_registrar(_a public.aparelhos, _acao text, _quem text, _motivo text DEFAULT NULL) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  DELETE FROM public.aparelhos_registro WHERE conta_id = _a.conta_id AND em < now() - interval '13 months';
  INSERT INTO public.aparelhos_registro (conta_id, acao, aparelho, quem, motivo)
  VALUES (_a.conta_id, _acao, _a.sistema || '/' || _a.navegador || CASE WHEN _a.instalado THEN '/app' ELSE '' END, _quem, left(_motivo, 200));
$$;

-- O limite, por qualquer caminho: uma entrada por conta de cada vez, e conta de novo depois da trava.
CREATE OR REPLACE FUNCTION public.aparelhos_limite() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c public.login_config; n integer; total integer;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    -- Dispositivo que saiu da conta (bloqueado) ou trocou de dono ou de grupo não volta por atualização: entra de novo, com código.
    IF (OLD.bloqueado_em IS NOT NULL AND NEW.bloqueado_em IS NULL) OR NEW.conta_id <> OLD.conta_id OR NEW.grupo <> OLD.grupo OR NEW.chave_hash <> OLD.chave_hash THEN
      RAISE EXCEPTION 'aparelho_fixo';
    END IF;
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('fc_ap:' || NEW.conta_id));
  SELECT * INTO c FROM public.login_config;
  SELECT count(*) FILTER (WHERE a.grupo = NEW.grupo), count(*) INTO n, total FROM public.aparelhos a
   WHERE a.conta_id = NEW.conta_id AND a.bloqueado_em IS NULL AND a.expira_em > now();
  IF NEW.entrada = 'antigo' THEN
    IF total >= c.max_antigos THEN RAISE EXCEPTION 'limite_aparelhos'; END IF;
  ELSIF n >= (CASE WHEN NEW.grupo = 'computador' THEN c.max_computadores ELSE c.max_celulares END) THEN
    RAISE EXCEPTION 'limite_aparelhos';
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS aparelhos_limite ON public.aparelhos;
CREATE TRIGGER aparelhos_limite BEFORE INSERT OR UPDATE ON public.aparelhos FOR EACH ROW EXECUTE FUNCTION public.aparelhos_limite();

-- Saiu: a chave deixa de abrir o Meu perfil e o aparelho para de receber notificação desta conta.
CREATE OR REPLACE FUNCTION public.aparelhos_saiu() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  DELETE FROM public.assinatura_chaves WHERE hash = OLD.chave_hash;
  IF OLD.push_token IS NOT NULL THEN DELETE FROM public.push_inscricoes WHERE token = OLD.push_token; END IF;
  RETURN NULL;
END;
$$;
DROP TRIGGER IF EXISTS aparelhos_saiu ON public.aparelhos;
CREATE TRIGGER aparelhos_saiu AFTER DELETE ON public.aparelhos FOR EACH ROW EXECUTE FUNCTION public.aparelhos_saiu();
DROP TRIGGER IF EXISTS aparelhos_bloqueou ON public.aparelhos;
CREATE TRIGGER aparelhos_bloqueou AFTER UPDATE OF bloqueado_em ON public.aparelhos
  FOR EACH ROW WHEN (OLD.bloqueado_em IS NULL AND NEW.bloqueado_em IS NOT NULL) EXECUTE FUNCTION public.aparelhos_saiu();

-- E-mail trocado: todos entram de novo, com código no e-mail novo (as chaves já caem na migração 20261231010000).
CREATE OR REPLACE FUNCTION public.aparelhos_email_trocado() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN DELETE FROM public.aparelhos WHERE conta_id = NEW.id; RETURN NULL; END;
$$;
DROP TRIGGER IF EXISTS aparelhos_email_trocado ON public.approved_emails;
CREATE TRIGGER aparelhos_email_trocado AFTER UPDATE OF email ON public.approved_emails
  FOR EACH ROW WHEN (lower(OLD.email) IS DISTINCT FROM lower(NEW.email)) EXECUTE FUNCTION public.aparelhos_email_trocado();

-- Chave do Meu perfil que não está em nenhum dispositivo (app antigo no cache): não aparece na lista, então cai junto quando a
-- pessoa bloqueia alguém ou desconecta todos.
CREATE OR REPLACE FUNCTION public.fc_ap_chaves_soltas(_conta uuid) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  DELETE FROM public.assinatura_chaves k USING public.approved_emails e
   WHERE e.id = _conta AND k.email = lower(e.email) AND NOT EXISTS (SELECT 1 FROM public.aparelhos a WHERE a.chave_hash = k.hash);
$$;
-- Tira um dispositivo (ou todos, menos _menos) e fecha a entrada sem código nesta conta.
CREATE OR REPLACE FUNCTION public.fc_ap_tirar(_conta uuid, _ids uuid[], _menos uuid, _acao text, _quem text) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a public.aparelhos; n integer := 0;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('fc_ap:' || _conta));
  FOR a IN SELECT * FROM public.aparelhos x WHERE x.conta_id = _conta AND x.bloqueado_em IS NULL AND (_ids IS NULL OR x.id = ANY (_ids)) AND x.id IS DISTINCT FROM _menos LOOP
    PERFORM public.fc_ap_registrar(a, _acao, _quem);
    DELETE FROM public.aparelhos WHERE id = a.id;
    n := n + 1;
  END LOOP;
  IF _ids IS NULL THEN PERFORM public.fc_ap_chaves_soltas(_conta); END IF;
  IF n > 0 THEN INSERT INTO public.aparelhos_contas (conta_id) VALUES (_conta) ON CONFLICT DO NOTHING; END IF;
  RETURN n;
END;
$$;
-- "Não fui eu": bloqueia só aquele dispositivo e mata os códigos abertos. Nunca a conta nem o endereço de internet.
CREATE OR REPLACE FUNCTION public.fc_ap_bloquear(_id uuid, _quem text) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a public.aparelhos;
BEGIN
  UPDATE public.aparelhos SET bloqueado_em = now() WHERE id = _id AND bloqueado_em IS NULL RETURNING * INTO a;
  IF NOT FOUND THEN RETURN; END IF;
  INSERT INTO public.aparelhos_contas (conta_id) VALUES (a.conta_id) ON CONFLICT DO NOTHING;
  UPDATE public.assinatura_codigos k SET usado = true, chave_hash = NULL FROM public.approved_emails e WHERE e.id = a.conta_id AND k.email = lower(e.email);
  PERFORM public.fc_ap_chaves_soltas(a.conta_id);
  PERFORM public.fc_ap_registrar(a, 'bloqueou', _quem);
END;
$$;

-- ---------- Código por e-mail (só a função minha-assinatura chama) ----------
-- Troca a fc_codigo_criar antiga, com os limites da login_config. motivo: sem_cadastro | espera (esta pessoa) | limite (o dia).
CREATE OR REPLACE FUNCTION public.fc_login_codigo_criar(_email text, _origem text, _hash text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c public.login_config; v_email text := lower(btrim(coalesce(_email, ''))); v_origem text := left(coalesce(nullif(btrim(_origem), ''), '?'), 60);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('fc_codigo'));
  SELECT * INTO c FROM public.login_config;
  DELETE FROM public.assinatura_codigos WHERE criado_em < now() - interval '1 day';
  DELETE FROM public.assinatura_chaves WHERE expira_em < now();
  IF NOT EXISTS (SELECT 1 FROM public.approved_emails a WHERE lower(a.email) = v_email) THEN RETURN jsonb_build_object('enviar', false, 'motivo', 'sem_cadastro'); END IF;
  IF (SELECT count(*) FROM public.assinatura_codigos WHERE email = v_email AND origem <> 'suporte' AND criado_em > now() - interval '1 hour') >= c.codigos_email_hora
     OR (SELECT count(*) FROM public.assinatura_codigos WHERE email = v_email AND origem <> 'suporte') >= c.codigos_email_dia THEN
    RETURN jsonb_build_object('enviar', false, 'motivo', 'espera');
  END IF;
  IF (SELECT count(*) FROM public.assinatura_codigos WHERE origem = v_origem) >= c.codigos_origem_dia
     OR (SELECT count(*) FROM public.assinatura_codigos WHERE origem <> 'suporte') >= c.codigos_dia
     OR public.fc_emails_do_dia() >= c.emails_dia THEN
    RETURN jsonb_build_object('enviar', false, 'motivo', 'limite');
  END IF;
  INSERT INTO public.assinatura_codigos (email, origem, hash) VALUES (v_email, v_origem, _hash);
  RETURN jsonb_build_object('enviar', true);
END;
$$;
CREATE OR REPLACE FUNCTION public.fc_emails_do_dia() RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT (SELECT count(*) FROM public.assinatura_codigos WHERE origem <> 'suporte' AND criado_em > now() - interval '1 day')
       + (SELECT count(*) FROM public.avisos_emails WHERE em > now() - interval '1 day')
       + (SELECT count(*) FROM public.email_envios WHERE criado_em > now() - interval '1 day');
$$;

-- Entra neste aparelho. _hash: código; _admin: a função já conferiu a senha de admin. _tirar: quem a pessoa escolheu desconectar.
-- motivo: errado | vencido | limite | bloqueado | sem_acesso | desligado | cheio (com a lista do grupo e quantos faltam sair).
CREATE OR REPLACE FUNCTION public.fc_login_entrar(_email text, _origem text, _hash text, _admin boolean, _chave_hash text, _anterior_hash text, _ap jsonb, _tirar uuid[], _aviso_hash text)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c public.login_config; i jsonb := public.fc_ap_info(_ap); d public.aparelhos; k public.assinatura_codigos;
  v_email text := lower(btrim(coalesce(_email, ''))); v_origem text := left(coalesce(nullif(btrim(_origem), ''), '?'), 60);
  v_conta uuid; v_entrada text := 'admin'; v_antes integer; v_n integer; v_max integer; v_tokens jsonb; v_idioma text; v_aviso uuid; v_fim timestamptz;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('fc_codigo'));
  SELECT * INTO c FROM public.login_config;
  IF NOT c.exigir THEN RETURN jsonb_build_object('motivo', 'desligado'); END IF;
  DELETE FROM public.login_tentativas WHERE em < now() - interval '1 day';
  IF (SELECT count(*) FROM public.login_tentativas t WHERE t.origem = v_origem AND t.tipo = 'erro') >= c.erros_origem_dia THEN RETURN jsonb_build_object('motivo', 'limite'); END IF;

  v_conta := public.fc_ap_conta(v_email);
  SELECT * INTO d FROM public.aparelhos WHERE chave_hash = _chave_hash;
  IF d.id IS NOT NULL AND (d.bloqueado_em IS NOT NULL OR v_conta IS DISTINCT FROM d.conta_id) THEN
    RETURN jsonb_build_object('motivo', CASE WHEN d.bloqueado_em IS NOT NULL THEN 'bloqueado' ELSE 'errado' END);
  END IF;
  IF EXISTS (SELECT 1 FROM public.aparelhos b WHERE b.chave_hash = _anterior_hash AND b.conta_id = v_conta AND b.bloqueado_em IS NOT NULL) THEN
    RETURN jsonb_build_object('motivo', 'bloqueado');
  END IF;
  -- A resposta anterior se perdeu no caminho: este aparelho já está dentro.
  IF d.id IS NOT NULL AND d.confirmado AND d.expira_em > now() THEN RETURN jsonb_build_object('ok', true, 'novo', false); END IF;

  IF NOT coalesce(_admin, false) THEN
    SELECT * INTO k FROM public.assinatura_codigos x WHERE x.email = v_email AND x.chave_hash = _chave_hash AND x.confirmado_em > now() - interval '30 minutes' LIMIT 1;
    IF k.id IS NULL THEN
      SELECT * INTO k FROM public.assinatura_codigos x WHERE x.email = v_email AND x.hash = _hash AND NOT x.usado AND x.erros < c.codigo_erros
         AND coalesce(x.vale_ate, x.criado_em + make_interval(mins => c.codigo_minutos)) > now() LIMIT 1;
      IF k.id IS NULL THEN
        INSERT INTO public.login_tentativas (origem, tipo) VALUES (v_origem, 'erro');
        UPDATE public.assinatura_codigos x SET erros = x.erros + 1 WHERE x.email = v_email AND NOT x.usado AND x.erros < c.codigo_erros
           AND coalesce(x.vale_ate, x.criado_em + make_interval(mins => c.codigo_minutos)) > now();
        RETURN jsonb_build_object('motivo', CASE WHEN FOUND THEN 'errado' ELSE 'vencido' END);
      END IF;
      UPDATE public.assinatura_codigos SET usado = true, chave_hash = NULL WHERE email = v_email;
      UPDATE public.assinatura_codigos SET chave_hash = _chave_hash, confirmado_em = now() WHERE id = k.id;
    END IF;
    v_entrada := CASE WHEN k.origem = 'suporte' THEN 'suporte' ELSE 'codigo' END;
  END IF;
  IF v_conta IS NULL THEN RETURN jsonb_build_object('motivo', 'sem_acesso'); END IF;

  PERFORM pg_advisory_xact_lock(hashtext('fc_ap:' || v_conta));
  DELETE FROM public.aparelhos a WHERE a.conta_id = v_conta AND ((a.bloqueado_em IS NULL AND a.expira_em <= now()) OR a.bloqueado_em < now() - interval '180 days');
  SELECT * INTO d FROM public.aparelhos WHERE chave_hash = _chave_hash;

  -- Já estava conectado sem código (transição) e agora confirmou: é o mesmo dispositivo, não ocupa outra vaga.
  IF d.id IS NOT NULL THEN
    UPDATE public.aparelhos SET confirmado = true, ultimo_uso = now() WHERE id = d.id;
    INSERT INTO public.assinatura_chaves (hash, email, expira_em) VALUES (_chave_hash, v_email, d.expira_em) ON CONFLICT (hash) DO NOTHING;
    UPDATE public.assinatura_codigos SET chave_hash = NULL WHERE email = v_email;
    PERFORM public.fc_ap_registrar(d, 'confirmou', 'cliente');
    RETURN jsonb_build_object('ok', true, 'novo', false);
  END IF;

  -- Antes de tirar alguém: quem avisar. Só dispositivo confirmado recebe a pergunta, e nunca um que ainda está sob pergunta.
  SELECT count(*), coalesce(jsonb_agg(a.push_token) FILTER (WHERE a.confirmado AND a.push_token IS NOT NULL AND NOT public.fc_ap_em_duvida(a.id)), '[]'::jsonb),
         (array_agg(a.idioma ORDER BY a.ultimo_uso DESC) FILTER (WHERE a.idioma IS NOT NULL))[1]
    INTO v_antes, v_tokens, v_idioma FROM public.aparelhos a WHERE a.conta_id = v_conta AND a.bloqueado_em IS NULL;
  IF coalesce(array_length(_tirar, 1), 0) > 0 THEN PERFORM public.fc_ap_tirar(v_conta, _tirar, NULL, 'desconectou', 'entrada nova'); END IF;

  v_max := CASE WHEN i ->> 'grupo' = 'computador' THEN c.max_computadores ELSE c.max_celulares END;
  SELECT count(*) INTO v_n FROM public.aparelhos a WHERE a.conta_id = v_conta AND a.grupo = i ->> 'grupo' AND a.bloqueado_em IS NULL;
  IF v_n >= v_max THEN
    RETURN jsonb_build_object('motivo', 'cheio', 'grupo', i ->> 'grupo', 'max', v_max, 'faltam', v_n - v_max + 1, 'aparelhos', public.fc_ap_lista(v_conta, NULL, i ->> 'grupo'));
  END IF;

  v_fim := public.fc_ap_prazo(i ->> 'grupo', (i ->> 'temporario')::boolean);
  INSERT INTO public.aparelhos (conta_id, chave_hash, confirmado, entrada, grupo, tipo, sistema, navegador, instalado, temporario, idioma, expira_em)
  VALUES (v_conta, _chave_hash, true, v_entrada, i ->> 'grupo', i ->> 'tipo', i ->> 'sistema', i ->> 'navegador', (i ->> 'instalado')::boolean, (i ->> 'temporario')::boolean, i ->> 'idioma', v_fim)
  RETURNING * INTO d;
  INSERT INTO public.assinatura_chaves (hash, email, expira_em) VALUES (_chave_hash, v_email, v_fim) ON CONFLICT (hash) DO UPDATE SET expira_em = excluded.expira_em;
  UPDATE public.assinatura_codigos SET chave_hash = NULL WHERE email = v_email;
  PERFORM public.fc_ap_registrar(d, 'entrou', v_entrada);
  -- Primeiro dispositivo da conta: não há a quem perguntar.
  IF v_antes > 0 THEN INSERT INTO public.aparelhos_avisos (aparelho_id, token_hash) VALUES (d.id, _aviso_hash) RETURNING id INTO v_aviso; END IF;
  RETURN jsonb_build_object('ok', true, 'novo', true, 'aviso', v_aviso, 'tokens', v_tokens, 'idioma', v_idioma, 'aparelho', public.fc_ap_json(d, NULL));
END;
$$;
-- Entrou há pouco e ninguém respondeu "sim" ainda.
CREATE OR REPLACE FUNCTION public.fc_ap_em_duvida(_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.aparelhos_avisos v WHERE v.aparelho_id = _id AND v.resposta IS NULL AND v.expira_em > now());
$$;
-- Reserva um e-mail de aviso dentro dos tetos do dia. false = não manda (a pergunta continua aparecendo dentro do app).
CREATE OR REPLACE FUNCTION public.fc_aviso_email() RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c public.login_config;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('fc_codigo'));
  SELECT * INTO c FROM public.login_config;
  DELETE FROM public.avisos_emails WHERE em < now() - interval '1 day';
  IF (SELECT count(*) FROM public.avisos_emails) >= c.avisos_email_dia OR public.fc_emails_do_dia() >= c.emails_dia THEN RETURN false; END IF;
  INSERT INTO public.avisos_emails DEFAULT VALUES;
  RETURN true;
END;
$$;

-- ---------- O app chama direto (anon): sempre com a chave ou o token, nunca só com o e-mail ----------
CREATE OR REPLACE FUNCTION public.login_exige_codigo() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$ SELECT coalesce((SELECT exigir FROM public.login_config), false); $$;

-- Conferência ao abrir o app. status: ok | codigo (precisa entrar com código) | bloqueado.
-- Na transição, quem já estava conectado e não tem chave é registrado aqui, sem código. _provas: números de sessão de uso que só o
-- aparelho de verdade tem guardados (o servidor já os recebeu antes de ligar). Sem prova também entra (se a config deixar), mas os
-- dispositivos confirmados da conta veem a pergunta "Foi você?".
CREATE OR REPLACE FUNCTION public.aparelho_abrir(_chave text, _email text, _provas text[], _ap jsonb) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c public.login_config; h text := public.fc_ap_hash(_chave); i jsonb := public.fc_ap_info(_ap); a public.aparelhos; v_conta uuid; v_email text;
  v_prova text; v_conf boolean := false; v_trans boolean; v_origem text; v_outros boolean;
BEGIN
  SELECT * INTO c FROM public.login_config;
  IF NOT coalesce(c.exigir, false) THEN RETURN jsonb_build_object('exigir', false); END IF;
  IF h IS NULL THEN RETURN jsonb_build_object('exigir', true, 'status', 'codigo'); END IF;
  SELECT * INTO a FROM public.aparelhos WHERE chave_hash = h;
  IF a.bloqueado_em IS NOT NULL THEN RETURN jsonb_build_object('exigir', true, 'status', 'bloqueado'); END IF;

  IF a.id IS NULL THEN
    v_trans := c.transicao_ate > now();
    -- Confirmou o código no Meu perfil antes de o login por código ser ligado: a chave já prova quem é.
    SELECT k.email INTO v_email FROM public.assinatura_chaves k WHERE k.hash = h AND k.expira_em > now() AND k.criada_em < c.ligado_em;
    v_conf := FOUND;
    IF NOT v_conf THEN
      IF NOT coalesce(v_trans, false) THEN RETURN jsonb_build_object('exigir', true, 'status', 'codigo'); END IF;
      v_email := lower(btrim(coalesce(_email, '')));
    END IF;
    v_conta := public.fc_ap_conta(v_email);
    IF v_conta IS NULL OR (NOT v_conf AND EXISTS (SELECT 1 FROM public.aparelhos_contas x WHERE x.conta_id = v_conta)) THEN
      RETURN jsonb_build_object('exigir', true, 'status', 'codigo');
    END IF;
    IF NOT v_conf THEN
      SELECT u.sessao INTO v_prova FROM public.uso_eventos u WHERE u.email = v_email AND u.acao = 'sessao' AND u.sessao = ANY (_provas[1:3]) AND u.ocorreu_em < c.ligado_em
         AND NOT EXISTS (SELECT 1 FROM public.aparelhos x WHERE x.prova = u.sessao) LIMIT 1;
      IF v_prova IS NULL THEN
        IF c.transicao_exige_prova THEN RETURN jsonb_build_object('exigir', true, 'status', 'codigo'); END IF;
        v_origem := public.fc_origem_do_pedido();
        PERFORM pg_advisory_xact_lock(hashtext('fc_antigo:' || v_origem));
        IF (SELECT count(*) FROM public.login_tentativas t WHERE t.origem = v_origem AND t.tipo = 'antigo' AND t.em > now() - interval '1 day') >= c.antigos_origem_dia THEN
          RETURN jsonb_build_object('exigir', true, 'status', 'codigo');
        END IF;
      END IF;
    END IF;
    BEGIN
      INSERT INTO public.aparelhos (conta_id, chave_hash, confirmado, entrada, grupo, tipo, sistema, navegador, instalado, prova, idioma, expira_em)
      VALUES (v_conta, h, v_conf, CASE WHEN v_trans THEN 'antigo' ELSE 'codigo' END, i ->> 'grupo', i ->> 'tipo', i ->> 'sistema', i ->> 'navegador', (i ->> 'instalado')::boolean, v_prova, i ->> 'idioma',
              public.fc_ap_prazo(i ->> 'grupo', false)) RETURNING * INTO a;
      IF v_origem IS NOT NULL THEN INSERT INTO public.login_tentativas (origem, tipo) VALUES (v_origem, 'antigo'); END IF;
    EXCEPTION WHEN unique_violation THEN -- duas abas ao mesmo tempo, com a mesma chave
      SELECT * INTO a FROM public.aparelhos WHERE chave_hash = h AND bloqueado_em IS NULL;
      IF a.id IS NULL THEN RETURN jsonb_build_object('exigir', true, 'status', 'codigo'); END IF;
    WHEN raise_exception THEN -- sem vaga
      RETURN jsonb_build_object('exigir', true, 'status', 'codigo');
    END;
    PERFORM public.fc_ap_registrar(a, CASE WHEN v_conf OR v_prova IS NOT NULL THEN 'ja_conectado' ELSE 'ja_conectado_sem_prova' END, 'cliente');
    SELECT EXISTS (SELECT 1 FROM public.aparelhos x WHERE x.conta_id = v_conta AND x.id <> a.id AND x.bloqueado_em IS NULL AND x.expira_em > now()) INTO v_outros;
    IF v_outros AND NOT v_conf AND v_prova IS NULL THEN INSERT INTO public.aparelhos_avisos (aparelho_id) VALUES (a.id) ON CONFLICT DO NOTHING; END IF;
  ELSIF a.expira_em <= now() THEN
    DELETE FROM public.aparelhos WHERE id = a.id;
    RETURN jsonb_build_object('exigir', true, 'status', 'codigo');
  ELSIF a.ultimo_uso < now() - interval '10 minutes' THEN
    UPDATE public.aparelhos SET ultimo_uso = now(), sistema = CASE WHEN i ->> 'grupo' = grupo THEN i ->> 'sistema' ELSE sistema END,
           navegador = i ->> 'navegador', instalado = (i ->> 'instalado')::boolean, idioma = coalesce(i ->> 'idioma', idioma),
           expira_em = CASE WHEN temporario THEN expira_em ELSE public.fc_ap_prazo(grupo, false) END
     WHERE id = a.id RETURNING * INTO a;
  END IF;

  SELECT lower(e.email) INTO v_email FROM public.approved_emails e WHERE e.id = a.conta_id;
  IF a.confirmado THEN
    INSERT INTO public.assinatura_chaves (hash, email, expira_em) VALUES (h, v_email, a.expira_em) ON CONFLICT (hash) DO UPDATE SET expira_em = excluded.expira_em;
  END IF;
  RETURN jsonb_build_object('exigir', true, 'status', 'ok', 'email', v_email, 'confirmado', a.confirmado, 'temporario', a.temporario, 'avisos', public.fc_ap_avisos(a));
END;
$$;
-- Endereço de internet do pedido (o PostgREST entrega os cabeçalhos). Só serve para o teto do dia.
CREATE OR REPLACE FUNCTION public.fc_origem_do_pedido() RETURNS text
LANGUAGE plpgsql STABLE SET search_path = public, pg_temp AS $$
DECLARE j jsonb;
BEGIN
  j := nullif(current_setting('request.headers', true), '')::jsonb;
  RETURN left(coalesce(nullif(j ->> 'cf-connecting-ip', ''), nullif(btrim(split_part(j ->> 'x-forwarded-for', ',', 1)), ''), '?'), 60);
EXCEPTION WHEN OTHERS THEN RETURN '?';
END;
$$;
-- Perguntas abertas que ESTE dispositivo pode responder.
CREATE OR REPLACE FUNCTION public.fc_ap_avisos(_a public.aparelhos) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN NOT _a.confirmado OR public.fc_ap_em_duvida(_a.id) THEN '[]'::jsonb ELSE
    coalesce((SELECT jsonb_agg(jsonb_build_object('id', v.id, 'em', v.criado_em, 'aparelho', public.fc_ap_json(n, _a.id)) ORDER BY v.criado_em)
      FROM public.aparelhos_avisos v JOIN public.aparelhos n ON n.id = v.aparelho_id
     WHERE n.conta_id = _a.conta_id AND n.id <> _a.id AND n.bloqueado_em IS NULL AND n.expira_em > now() AND v.resposta IS NULL AND v.expira_em > now()), '[]'::jsonb) END;
$$;
-- O dispositivo desta chave, se estiver ativo e confirmado.
CREATE OR REPLACE FUNCTION public.fc_ap_dono(_chave text) RETURNS public.aparelhos
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT a.* FROM public.aparelhos a WHERE a.chave_hash = public.fc_ap_hash(_chave) AND a.confirmado AND a.bloqueado_em IS NULL AND a.expira_em > now();
$$;

CREATE OR REPLACE FUNCTION public.meus_aparelhos(_chave text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a public.aparelhos := public.fc_ap_dono(_chave);
BEGIN
  IF a.id IS NULL THEN RETURN NULL; END IF;
  RETURN (SELECT jsonb_build_object('aparelhos', public.fc_ap_lista(a.conta_id, a.id), 'avisos', public.fc_ap_avisos(a),
      'bloqueados', (SELECT coalesce(jsonb_agg(public.fc_ap_json(b, NULL) ORDER BY b.bloqueado_em DESC), '[]'::jsonb) FROM public.aparelhos b WHERE b.conta_id = a.conta_id AND b.bloqueado_em IS NOT NULL),
      'max', jsonb_build_object('celular', c.max_celulares, 'computador', c.max_computadores), 'dias_computador', c.computador_dias) FROM public.login_config c);
END;
$$;
-- _id null = todos os outros. Devolve quantos saíram; null = a chave não vale.
CREATE OR REPLACE FUNCTION public.aparelho_desconectar(_chave text, _id uuid) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a public.aparelhos := public.fc_ap_dono(_chave);
BEGIN
  IF a.id IS NULL THEN RETURN NULL; END IF;
  RETURN public.fc_ap_tirar(a.conta_id, CASE WHEN _id IS NOT NULL THEN ARRAY[_id] END, CASE WHEN _id IS NULL THEN a.id END, 'desconectou', 'cliente');
END;
$$;
-- Tira o bloqueio (foi engano): o dispositivo continua fora e pode entrar de novo com código.
CREATE OR REPLACE FUNCTION public.aparelho_desbloquear(_chave text, _id uuid) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a public.aparelhos := public.fc_ap_dono(_chave); b public.aparelhos;
BEGIN
  IF a.id IS NULL OR public.fc_ap_em_duvida(a.id) THEN RETURN false; END IF;
  DELETE FROM public.aparelhos WHERE id = _id AND conta_id = a.conta_id AND bloqueado_em IS NOT NULL RETURNING * INTO b;
  IF b.id IS NULL THEN RETURN false; END IF;
  PERFORM public.fc_ap_registrar(b, 'desbloqueou', 'cliente');
  RETURN true;
END;
$$;
-- "Sair" do app: libera a vaga. Não fecha a transição (ninguém foi posto para fora).
CREATE OR REPLACE FUNCTION public.aparelho_sair(_chave text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a public.aparelhos;
BEGIN
  DELETE FROM public.aparelhos WHERE chave_hash = public.fc_ap_hash(_chave) AND bloqueado_em IS NULL RETURNING * INTO a;
  IF a.id IS NULL THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM public.approved_emails e WHERE e.id = a.conta_id) THEN PERFORM public.fc_ap_registrar(a, 'saiu', 'cliente'); END IF;
  RETURN true;
END;
$$;
-- Resposta dada dentro do app.
CREATE OR REPLACE FUNCTION public.aparelho_responder(_chave text, _aviso uuid, _resposta text) RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a public.aparelhos := public.fc_ap_dono(_chave); v_alvo uuid;
BEGIN
  IF a.id IS NULL OR _resposta NOT IN ('sim', 'nao') OR _resposta IS NULL OR public.fc_ap_em_duvida(a.id) THEN RETURN false; END IF;
  UPDATE public.aparelhos_avisos v SET resposta = _resposta, respondido_em = now() FROM public.aparelhos n
   WHERE v.id = _aviso AND n.id = v.aparelho_id AND n.conta_id = a.conta_id AND n.id <> a.id AND v.resposta IS NULL AND v.expira_em > now() RETURNING n.id INTO v_alvo;
  IF v_alvo IS NULL THEN RETURN false; END IF;
  IF _resposta = 'nao' THEN PERFORM public.fc_ap_bloquear(v_alvo, 'cliente'); END IF;
  RETURN true;
END;
$$;
-- Link do e-mail ou da notificação. Sem _resposta só mostra (leitor de e-mail que abre o link não muda nada); a resposta vem do toque.
CREATE OR REPLACE FUNCTION public.aparelho_aviso(_token text, _resposta text DEFAULT NULL) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v public.aparelhos_avisos; n public.aparelhos;
BEGIN
  SELECT * INTO v FROM public.aparelhos_avisos WHERE token_hash = public.fc_ap_hash(_token) FOR UPDATE;
  IF v.id IS NULL OR (v.resposta IS NULL AND v.expira_em <= now()) THEN RETURN jsonb_build_object('status', 'vencido'); END IF;
  SELECT * INTO n FROM public.aparelhos WHERE id = v.aparelho_id;
  IF v.resposta IS NULL AND _resposta IN ('sim', 'nao') THEN
    UPDATE public.aparelhos_avisos SET resposta = _resposta, respondido_em = now() WHERE id = v.id RETURNING * INTO v;
    IF _resposta = 'nao' THEN PERFORM public.fc_ap_bloquear(n.id, 'cliente, pelo aviso'); END IF;
  ELSIF v.resposta IS NULL THEN
    RETURN jsonb_build_object('status', 'aberto', 'em', v.criado_em, 'aparelho', public.fc_ap_json(n, NULL),
      'email', (SELECT regexp_replace(e.email, '^(.)[^@]*', '\1***') FROM public.approved_emails e WHERE e.id = n.conta_id));
  END IF;
  RETURN jsonb_build_object('status', 'respondido', 'resposta', v.resposta);
END;
$$;
-- Notificação deste dispositivo: a inscrição de sempre, ligada à chave (só assim a pergunta "Foi você?" chega nele).
CREATE OR REPLACE FUNCTION public.aparelho_push(_chave text, _token text, _antigo text, _lang text, _plataforma text) RETURNS text
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a public.aparelhos; v_email text; v_r text;
BEGIN
  SELECT * INTO a FROM public.aparelhos WHERE chave_hash = public.fc_ap_hash(_chave) AND bloqueado_em IS NULL AND expira_em > now();
  IF a.id IS NULL THEN RETURN 'sem_acesso'; END IF;
  SELECT lower(e.email) INTO v_email FROM public.approved_emails e WHERE e.id = a.conta_id;
  IF _antigo IS NOT NULL AND _antigo = a.push_token AND _antigo <> _token THEN DELETE FROM public.push_inscricoes WHERE token = _antigo AND email = v_email; END IF;
  v_r := public.push_inscrever(v_email, _token, _antigo, _lang, _plataforma);
  IF v_r = 'ok' THEN
    UPDATE public.aparelhos SET push_token = NULL WHERE push_token = _token AND id <> a.id;
    UPDATE public.aparelhos SET push_token = _token WHERE id = a.id;
  END IF;
  RETURN v_r;
END;
$$;

-- ---------- Porta do que custa dinheiro ou é conteúdo pago (IA, biblioteca, imagem do mural) ----------
-- Desligado: passa, como hoje. Ligado: com chave, ela tem de valer. Sem chave só passa na transição (app antigo no cache do celular).
CREATE OR REPLACE FUNCTION public.fc_porta(_chave text, _email text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE c public.login_config; v_email text; v_em_dia boolean;
BEGIN
  SELECT * INTO c FROM public.login_config;
  IF NOT coalesce(c.exigir, false) THEN RETURN jsonb_build_object('ok', true, 'email', lower(btrim(_email))); END IF;
  IF coalesce(_chave, '') = '' THEN
    IF c.transicao_ate > now() THEN RETURN jsonb_build_object('ok', true, 'email', lower(btrim(_email))); END IF;
    RETURN jsonb_build_object('ok', false, 'motivo', 'aparelho');
  END IF;
  SELECT lower(e.email), NOT coalesce(e.bloqueado, false) AND (e.expires_at IS NULL OR e.expires_at > now()) INTO v_email, v_em_dia
    FROM public.aparelhos a JOIN public.approved_emails e ON e.id = a.conta_id
   WHERE a.chave_hash = public.fc_ap_hash(_chave) AND a.bloqueado_em IS NULL AND a.expira_em > now();
  IF v_email IS NULL THEN RETURN jsonb_build_object('ok', false, 'motivo', 'aparelho'); END IF;
  IF NOT v_em_dia THEN RETURN jsonb_build_object('ok', false, 'motivo', 'acesso'); END IF;
  RETURN jsonb_build_object('ok', true, 'email', v_email);
END;
$$;

-- ---------- Ficha do cliente no Admin (mesma trava da Receita) ----------
CREATE OR REPLACE FUNCTION public.admin_aparelhos(_admin_email text, _admin_password text, _email text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_conta uuid;
BEGIN
  IF NOT public.receita_autorizado(_admin_email, _admin_password) THEN RAISE EXCEPTION 'unauthorized'; END IF;
  SELECT id INTO v_conta FROM public.approved_emails WHERE lower(email) = lower(btrim(_email)) LIMIT 1;
  RETURN (SELECT jsonb_build_object('exigir', c.exigir, 'transicao_ate', c.transicao_ate, 'max', jsonb_build_object('celular', c.max_celulares, 'computador', c.max_computadores),
      'aparelhos', public.fc_ap_lista(v_conta, NULL),
      'bloqueados', (SELECT coalesce(jsonb_agg(public.fc_ap_json(b, NULL) ORDER BY b.bloqueado_em DESC), '[]'::jsonb) FROM public.aparelhos b WHERE b.conta_id = v_conta AND b.bloqueado_em IS NOT NULL),
      'registro', (SELECT coalesce(jsonb_agg(jsonb_build_object('em', r.em, 'acao', r.acao, 'aparelho', r.aparelho, 'quem', r.quem, 'motivo', r.motivo) ORDER BY r.em DESC, r.id DESC), '[]'::jsonb)
                     FROM (SELECT * FROM public.aparelhos_registro x WHERE x.conta_id = v_conta ORDER BY x.em DESC, x.id DESC LIMIT 20) r)) FROM public.login_config c);
END;
$$;
-- _id null = todos. Serve também para tirar o bloqueio de um dispositivo bloqueado.
CREATE OR REPLACE FUNCTION public.admin_aparelho_tirar(_admin_email text, _admin_password text, _email text, _id uuid) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_conta uuid; b public.aparelhos; v_quem text := coalesce(nullif(lower(btrim(_admin_email)), ''), public.session_admin_email(), 'admin');
BEGIN
  IF NOT public.receita_autorizado(_admin_email, _admin_password) THEN RAISE EXCEPTION 'unauthorized'; END IF;
  SELECT id INTO v_conta FROM public.approved_emails WHERE lower(email) = lower(btrim(_email)) LIMIT 1;
  IF v_conta IS NULL THEN RETURN 0; END IF;
  DELETE FROM public.aparelhos WHERE id = _id AND conta_id = v_conta AND bloqueado_em IS NOT NULL RETURNING * INTO b;
  IF b.id IS NOT NULL THEN PERFORM public.fc_ap_registrar(b, 'desbloqueou', v_quem); RETURN 1; END IF;
  RETURN public.fc_ap_tirar(v_conta, CASE WHEN _id IS NOT NULL THEN ARRAY[_id] END, NULL, 'desconectou', v_quem);
END;
$$;
-- Liberação de suporte: um código que o atendente passa ao cliente (não gasta e-mail). Um uso, vale pouco e fica registrado.
CREATE OR REPLACE FUNCTION public.admin_liberar_entrada(_admin_email text, _admin_password text, _email text, _motivo text) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public, extensions, pg_temp AS $$
DECLARE v_email text := lower(btrim(coalesce(_email, ''))); v_conta uuid; v_min integer; v_cod text; v_quem text := coalesce(nullif(lower(btrim(_admin_email)), ''), public.session_admin_email(), 'admin');
BEGIN
  IF NOT public.receita_autorizado(_admin_email, _admin_password) THEN RAISE EXCEPTION 'unauthorized'; END IF;
  IF char_length(btrim(coalesce(_motivo, ''))) < 3 THEN RETURN jsonb_build_object('erro', 'motivo'); END IF;
  v_conta := public.fc_ap_conta(v_email);
  IF v_conta IS NULL THEN RETURN jsonb_build_object('erro', 'sem_acesso'); END IF;
  SELECT liberacao_minutos INTO v_min FROM public.login_config;
  PERFORM pg_advisory_xact_lock(hashtext('fc_codigo'));
  v_cod := lpad((('x' || encode(extensions.gen_random_bytes(6), 'hex'))::bit(48)::bigint % 1000000)::text, 6, '0');
  UPDATE public.assinatura_codigos SET usado = true WHERE email = v_email AND origem = 'suporte';
  INSERT INTO public.assinatura_codigos (email, origem, hash, vale_ate)
  VALUES (v_email, 'suporte', encode(extensions.digest(v_email || ':' || v_cod, 'sha256'), 'hex'), now() + make_interval(mins => v_min));
  INSERT INTO public.aparelhos_registro (conta_id, acao, quem, motivo) VALUES (v_conta, 'liberou', v_quem, left(btrim(_motivo), 200));
  RETURN jsonb_build_object('codigo', v_cod, 'minutos', v_min);
END;
$$;

-- ---------- Ligar e desligar (só no SQL Editor) ----------
CREATE OR REPLACE FUNCTION public.fc_login_ligar(_dias_de_transicao integer DEFAULT 30) RETURNS text
LANGUAGE plpgsql VOLATILE SET search_path = public, pg_temp AS $$
BEGIN
  IF _dias_de_transicao IS NULL OR _dias_de_transicao NOT BETWEEN 0 AND 120 THEN RAISE EXCEPTION 'transição: de 0 a 120 dias'; END IF;
  UPDATE public.login_config SET exigir = true, ligado_em = now(), transicao_ate = now() + make_interval(days => _dias_de_transicao);
  RETURN 'ligado, transição até ' || to_char((now() + make_interval(days => _dias_de_transicao)) AT TIME ZONE 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI');
END;
$$;
CREATE OR REPLACE FUNCTION public.fc_login_desligar() RETURNS text
LANGUAGE sql VOLATILE SET search_path = public, pg_temp AS $$ UPDATE public.login_config SET exigir = false; SELECT 'desligado: login só com o e-mail'::text; $$;

-- ---------- Permissões: tudo fechado, e abre só o que cada um usa ----------
DO $$ DECLARE r record; BEGIN
  FOR r IN SELECT p.oid::regprocedure AS f, p.proname AS n FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN (
      'fc_ap_hash', 'fc_ap_conta', 'fc_ap_info', 'fc_ap_prazo', 'fc_ap_json', 'fc_ap_lista', 'fc_ap_registrar', 'aparelhos_limite', 'aparelhos_saiu', 'aparelhos_email_trocado', 'fc_ap_tirar', 'fc_ap_chaves_soltas',
      'fc_ap_bloquear', 'fc_login_codigo_criar', 'fc_emails_do_dia', 'fc_login_entrar', 'fc_ap_em_duvida', 'fc_aviso_email', 'login_exige_codigo', 'aparelho_abrir', 'fc_origem_do_pedido',
      'fc_ap_avisos', 'fc_ap_dono', 'meus_aparelhos', 'aparelho_desconectar', 'aparelho_desbloquear', 'aparelho_sair', 'aparelho_responder', 'aparelho_aviso', 'aparelho_push', 'fc_porta',
      'admin_aparelhos', 'admin_aparelho_tirar', 'admin_liberar_entrada', 'fc_login_ligar', 'fc_login_desligar') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM public, anon, authenticated, service_role', r.f);
    IF r.n IN ('fc_login_codigo_criar', 'fc_login_entrar', 'fc_aviso_email', 'fc_porta') THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.f); END IF;
    IF r.n IN ('login_exige_codigo', 'aparelho_abrir', 'meus_aparelhos', 'aparelho_desconectar', 'aparelho_desbloquear', 'aparelho_sair', 'aparelho_responder', 'aparelho_aviso', 'aparelho_push',
               'fc_porta', 'admin_aparelhos', 'admin_aparelho_tirar', 'admin_liberar_entrada') THEN EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO anon, authenticated', r.f); END IF;
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
COMMIT;

-- Conferir: SELECT exigir, max_celulares, max_computadores FROM public.login_config;   → false, 3, 2
--
-- VOLTAR ATRÁS (primeiro a tela e as funções antigas; todos voltam ao login só com o e-mail):
--   SELECT public.fc_login_desligar();
--   DROP TRIGGER IF EXISTS aparelhos_email_trocado ON public.approved_emails;
--   DROP TABLE IF EXISTS public.aparelhos_avisos, public.avisos_emails, public.aparelhos_registro, public.aparelhos_contas, public.login_tentativas CASCADE;
--   DO $d$ DECLARE r record; BEGIN
--     FOR r IN SELECT p.oid::regprocedure AS f FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.proname IN (
--       'fc_ap_hash','fc_ap_conta','fc_ap_info','fc_ap_prazo','fc_ap_json','fc_ap_lista','fc_ap_registrar','aparelhos_limite','aparelhos_saiu','aparelhos_email_trocado','fc_ap_tirar','fc_ap_chaves_soltas','fc_ap_bloquear',
--       'fc_login_codigo_criar','fc_emails_do_dia','fc_login_entrar','fc_ap_em_duvida','fc_aviso_email','login_exige_codigo','aparelho_abrir','fc_origem_do_pedido','fc_ap_avisos','fc_ap_dono','meus_aparelhos',
--       'aparelho_desconectar','aparelho_desbloquear','aparelho_sair','aparelho_responder','aparelho_aviso','aparelho_push','fc_porta','admin_aparelhos','admin_aparelho_tirar','admin_liberar_entrada',
--       'fc_login_ligar','fc_login_desligar') LOOP EXECUTE format('DROP FUNCTION IF EXISTS %s CASCADE', r.f); END LOOP; END $d$;
--   DROP TABLE IF EXISTS public.aparelhos, public.login_config CASCADE;
--   ALTER TABLE public.assinatura_codigos DROP COLUMN IF EXISTS vale_ate, DROP COLUMN IF EXISTS chave_hash, DROP COLUMN IF EXISTS confirmado_em;
--   NOTIFY pgrst, 'reload schema';
