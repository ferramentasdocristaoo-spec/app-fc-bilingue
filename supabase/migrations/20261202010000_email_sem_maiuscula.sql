-- E-mail aprovado sem diferença de maiúscula (pedido do dono, 02/12/2026: o celular põe a 1ª letra maiúscula,
-- ex. "Javigarcial1989@gmail.com"). O app já manda o e-mail em minúsculo e as RPCs comparam com lower(trim(_email));
-- o que faltava era o e-mail GUARDADO também estar em minúsculo. Pode rodar mais de uma vez.

-- 1) Todo e-mail que entrar ou mudar fica em minúsculo e sem espaço (webhook de compra, painel admin, SQL à mão).
CREATE OR REPLACE FUNCTION app_normaliza_email_aprovado() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  NEW.email := lower(trim(NEW.email));
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS approved_emails_minusculo ON public.approved_emails;
CREATE TRIGGER approved_emails_minusculo BEFORE INSERT OR UPDATE OF email ON public.approved_emails
  FOR EACH ROW EXECUTE FUNCTION app_normaliza_email_aprovado();

-- 2) Corrige os que já estão com maiúscula. Se já existir a versão minúscula do mesmo e-mail, não mexe (evita duplicar):
--    esses aparecem no SELECT do fim para o dono decidir.
UPDATE public.approved_emails a
   SET email = lower(trim(a.email))
 WHERE a.email <> lower(trim(a.email))
   AND NOT EXISTS (SELECT 1 FROM public.approved_emails b WHERE b.id <> a.id AND b.email = lower(trim(a.email)));

SELECT id, email AS ficou_com_maiuscula_por_ter_duplicado FROM public.approved_emails WHERE email <> lower(trim(email));
