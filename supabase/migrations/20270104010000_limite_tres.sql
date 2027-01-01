-- Limite decidido pelo dono em 01/01/2027: 3 dispositivos por conta = 2 de mão (celular + tablet, ou 2 celulares) + 1 computador.
-- 30 dias sem uso: sai sozinho e pede o código do e-mail de novo. Só muda a configuração; não liga nada nem desconecta ninguém
-- (quem já estava conectado continua, mesmo acima do limite). Rodar depois do 20270102010000. Pode rodar de novo.
-- VOLTAR ATRÁS: UPDATE public.login_config SET max_celulares = 3, max_computadores = 2, celular_dias = 180, computador_dias = 30;
ALTER TABLE public.login_config ALTER COLUMN max_celulares SET DEFAULT 2, ALTER COLUMN max_computadores SET DEFAULT 1, ALTER COLUMN celular_dias SET DEFAULT 30;
UPDATE public.login_config SET max_celulares = 2, max_computadores = 1, celular_dias = 30, computador_dias = 30;
