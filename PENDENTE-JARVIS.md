# Pendente para o Jarvis — App FC (wt-oficina, branch `oficina-pdf`)

## 2027-01-01 · LOGIN COM CÓDIGO, DISPOSITIVOS, ABAS DO PERFIL E VENCIMENTO (Jafé) — NO AR DESLIGADO desde 01/01 12h33 (8309f6f; passos 1 a 4 feitos, faltam 5, 6 e 7)
Ramo local `login-aparelhos` (worktree `wt-aparelhos`), em cima de d3aa967 (Meu perfil, no ar desde 01/01 10h39). Sem push, deploy, SQL, e-mail ou notificação real. Prévia: palco `fc-aparelhos-2027-01-01` (a lista no topo troca a situação; código de exemplo 123456).

**ANTES DE LIGAR (dono):** as páginas de venda no ar prometem **"Sem limite de aparelhos"** (BR, ES, FR, DE e PT, conferido em 01/01/2027). Trocar o texto antes e decidir o que vale para quem já comprou com essa promessa. Publicar desligado não muda o acesso de ninguém.

**Publicar (só com o "confirma" do dono), nesta ordem. As exigências nascem DESLIGADAS:**
1. **SQL** no SQL Editor (rwyyggtsjbwnwzsnlkgy), inteiros: `20270102010000_aparelhos.sql`, depois `20270103010000_vencimento.sql`. Conferir: `SELECT exigir, max_celulares, max_computadores FROM public.login_config;` → false, 3, 2 · `SELECT ligado, etapas FROM public.vencimento_config;` → false, {7,3,1} · `SELECT jobname FROM cron.job WHERE jobname = 'fc-vencimentos';` → 1 linha.
2. **Funções:** `minha-assinatura`, `push-send`, `ai-assistant` (`--no-verify-jwt`) e `library-content` (com a configuração de hoje). Nunca antes do SQL: o código do Meu perfil pararia. Nenhuma chave nova.
3. **Worker** `fc-bilingue-content` (`cloudflare/content-worker`).
4. **Tela:** merge no `app-novo`, `npm test`, build, `wrangler pages deploy dist --branch main`.
5. **Esperar uns 7 dias ou mais com tudo desligado.** Nesse tempo o app novo guarda a prova de uso de cada aparelho; quanto mais gente abrir, menos gente entra na transição sem prova.
6. **Ligar o login por código:** `SELECT public.fc_login_ligar(30);` (30 dias de transição). Logo depois, testar com a conta do dono. **Desligar na hora:** `SELECT public.fc_login_desligar();`
7. **Ligar o aviso de vencimento** (separado): `UPDATE public.vencimento_config SET ligado = true;` Desligar: `= false`.

**Meu perfil SEM código (dono, 01/01/2027):** o código é só na entrada. `20270105010000_perfil_sem_codigo.sql` ANTES da tela deste commit (sem o SQL a tela mostra "tentar de novo"). Nenhuma função nova.

**Limite do dono (01/01/2027): 3 dispositivos = 2 de mão (celular + tablet ou 2 celulares) + 1 computador; 30 dias sem uso pede o código.** Está em `20270104010000_limite_tres.sql` (só configuração): FALTA rodar no banco ANTES do passo 6, junto com a publicação da tela deste commit. Até lá o banco está em 3 + 2, desligado.

**Limites, todos em `login_config`** (ex.: depois de melhorar o Resend: `UPDATE public.login_config SET codigos_dia = 500, avisos_email_dia = 200, emails_dia = 800;`): 3 celulares/tablets + 2 computadores; celular 180 dias e computador 30 dias sem uso pedem código; computador emprestado 12 h; código de 15 min e 5 erros; 3 códigos por hora e 6 por dia por pessoa; 20 por endereço; 60 por dia no total; 15 avisos por e-mail por dia; 85 somando a venda.
**Acabou a cota:** a tela manda para o WhatsApp; no Admin → ficha → Dispositivos → "Liberar uma entrada" gera um código (60 min, um uso, com motivo no histórico).

**Desfazer:** `fc_login_desligar()` e `ligado = false` já devolvem o acesso de hoje. Completo: tela e Worker anteriores → funções do d3aa967 → bloco "VOLTAR ATRÁS" do `20270103010000` e DEPOIS o do `20270102010000` (os dois testados).

**Como funciona:**
- A chave aleatória nasce no aparelho; o banco guarda só o hash. É a mesma chave do Meu perfil: um código só.
- Limite garantido por gatilho com trava por conta. Testado com 12 conexões ao mesmo tempo num Postgres de verdade (`scripts/teste-corrida-dispositivos.mjs`); sem a trava o teste falha.
- Quem já está conectado entra na lista sem código durante a transição. Prova = número de sessão do registro de uso, que só o aparelho e o servidor têm (desde 28/12). Sem prova também entra (a opção `transicao_exige_prova` recusa), mas a pergunta "Foi você?" aparece nos dispositivos confirmados. Não vê perfil, plano nem dispositivos sem o código. Conta que desconectou ou bloqueou alguém não aceita mais ninguém sem código.
- Já tem mais de 3: ninguém cai. Só não entra outro enquanto passar do limite. Teto de 10 por conta sem código.
- "Foi você?" sai só quando alguém ENTRA, por notificação aos dispositivos confirmados; sem nenhuma entregue, por e-mail. Abrir o link não faz nada, só o toque.

**O que ainda confia só no e-mail digitado:** `app_access_info` e `app_access_status` (dizem se o e-mail tem plano e até quando), `has_library_access`, `registrar_uso`, `log_tool_usage`, `push_inscrever` (app antigo) e o Mural (aberto). **Passam a exigir a chave** depois da transição: IA, Livraria e envio de imagem do Mural. A Jornada, a Bíblia e as telas vão dentro do app ou são públicas: quem burlar a tela de entrada ainda as vê.

**Planos e vencimento:** o bônus só aparece quando a conta fecha com os pagamentos gravados (1 dia de folga); senão, só a data final. No Brasil, depois de uma troca, a próxima cobrança vem ANTES do fim do acesso: a tela mostra as duas datas. Aviso só para 3, 6 e 12 meses, 7/3/1 dia antes, de dia no fuso do idioma. Não repete e-mail: os que existem saem depois de vencer ou quando o pagamento falha.

**Não testado:** Supabase, Firebase e Resend reais; iPhone, iPad e Android físicos; conta real; agendador.

## 2027-01-01 · MEU PERFIL (foto, nome, Meu plano) + troca de plano Brasil e fora (Jafé) — NO AR desde 01/01 10h39 (roteiro já executado)
Ramo local `minha-assinatura` (worktree `wt-assinatura`, sobre `origin/app-novo` baece37). Sem push, deploy nem SQL. Prévia: palco `fc-minha-assinatura-2026-12-30` (dados de exemplo; a lista no topo troca a situação).

**ANTES DE TUDO:** só publicar o app depois que o KawaiPay publicar a troca no Brasil. O código já está no `main` dele (be5a133f e 9aa1568a, 01/01/2027); falta confirmar que as funções e o SQL `20270101120000_troca_de_plano.sql` DELE estão em produção. O SQL 1 daqui já liga o botão no Brasil.

**Publicar (só com o "confirma" do dono), nesta ordem:**
1. **SQL** no SQL Editor (rwyyggtsjbwnwzsnlkgy), inteiros: `20261231010000_minha_assinatura.sql` e depois `20270101010000_perfil.sql` (cria o bucket privado `perfil-fotos`). Conferir: `SELECT public.fc_troca_moedas();` → BRL, EUR, GBP, USD; `SELECT public FROM storage.buckets WHERE id = 'perfil-fotos';` → false; `SELECT jobname FROM cron.job WHERE jobname = 'fc-perfil-fotos';` → 1 linha.
2. **Funções** (`--no-verify-jwt`): `minha-assinatura` (nova), `perfil` (nova), `purchase-webhook`, `email-send` (usa o renovar.ts). Nenhuma chave nova.
3. **Tela:** `git fetch`, merge no `app-novo`, `npm test`, build e deploy no Pages `app-fc-bilingue`.
4. Testar com a conta do dono: código no e-mail, foto, nome, remover foto, ficha no Admin. Não comprar.
(Tela antes do SQL também funciona: avisa, não pede código e manda a troca para o WhatsApp.)

**Desligar só a troca no Brasil:** `UPDATE public.assinatura_troca SET ativa = false WHERE moeda = 'BRL';` (volta o WhatsApp com mensagem pronta; é a única configuração).
**Desfazer:** tela → redeploy do deploy anterior no Pages; funções → redeploy de `purchase-webhook` e `email-send` do baece37; SQL → bloco "VOLTAR ATRÁS" no fim de cada arquivo, primeiro o do perfil (esvaziar o bucket pelo painel).

**Regras conferidas no KawaiPay:** antigo cancelado em silêncio (cartão, Pix e Pix Automático), só no MESMO produto e e-mail; no Pix só depois de pago; dias de crédito pelo valor só na Stripe. No Brasil a próxima cobrança sai na data normal (hoje + período) e o acesso no app vai além dela.
**Conta dos dias:** só com dias corridos, mensal com 20 dias + anual fora do Brasil venceria 7 dias ANTES da cobrança (21/01/2028 contra 28/01/2028). O webhook usa a maior entre a soma e a data que o KawaiPay manda (`acesso_valido_ate`); testado em todas as trocas (`src/test/troca-dias.test.ts`).
**Assinatura antiga do Brasil** (SKUs KS10874, KS10595, KS10596, KS10597): é OUTRO produto, o KawaiPay não encerra. Vai para o WhatsApp; o suporte cancela a antiga à mão.
**Reembolso da assinatura antiga depois da troca:** não trava quem paga a nova, e os dias devolvidos saem da validade.
**Limites:** código por e-mail até 60/dia no total e 85 somados aos e-mails da venda (Resend: 100/dia). Foto: 20 por dia por conta. A limpeza de 30 dias e a exclusão no Admin apagam perfil e foto (o arquivo sai em até 1 h, pelo agendador).
**Conferir links de novo:** `node scripts/conferir-checkout-planos.mjs --abrir` (27 links, sem comprar).
**Não testado:** Supabase real (Storage, agendador), iPhone/Android físicos, compra de verdade.

## 2026-12-30 00h15 · FINANCEIRO + atualização do app — NO AR (e30f460, dono confirmou)
SQL 20261230010000 aplicado (`fc-financeiro-sql`), `financeiro` = `app-novo` no GitHub, Pages `main` 88b458f1. Falta: dono abrir no iPhone e decidir o gasto automático de anúncio.

## 2026-12-29 · FINANCEIRO + atualização do app (Jafé) — roteiro (já executado)
Ramo local `financeiro` (worktree `wt-receita`, a partir de `origin/app-novo` 16044bd). Sem push, deploy nem SQL. Prévia navegável: palco `fc-financeiro-2026-12-29`.

**Publicar (só com o "confirma" do dono), nesta ordem:**
1. **SQL:** colar `supabase/migrations/20261230010000_financeiro.sql` inteiro no SQL Editor (rwyyggtsjbwnwzsnlkgy). Só cria coisas novas; não rodar as antigas de novo. Conferir: `SELECT count(*) FROM public.financeiro_gastos;` → 0.
2. **Tela:** `git fetch`, merge do `financeiro` no `app-novo`, `npm test`, build e deploy no Pages `app-fc-bilingue`. Conferir `https://app.ferramentadocristao.com/versao.json`. Nenhuma função muda.
3. **iPhone do dono, UMA vez:** fechar o app por completo (deslizar para cima no seletor de apps), abrir e esperar uns 20 s na internet, fechar por completo de novo e abrir. Daí em diante atualiza sozinho.
(Tela antes do SQL também funciona: avisa que falta uma etapa e não deixa lançar gasto.)

**Desfazer:** tela → redeploy do deploy anterior no Pages (16044bd). SQL → bloco "VOLTAR ATRÁS" no fim da migração (apaga os gastos lançados).

**Causa do celular (provada no Chrome com o build que está no ar, `scripts/teste-atualizacao.mjs`; não testado em iPhone físico):** a Receita já está no ar, mas o app só procura versão ao carregar a página. Voltar da memória faz 0 pedidos ao servidor, e a 1ª abertura completa ainda mostra a tela velha.

**Regras da previsão (conferidas nos 9 produtos do catálogo e no código da KawaiPay):** TODOS os planos (1, 3, 6 e 12 meses) são assinatura; no cartão renovam sozinhos. Pix fica em "depende do cliente": o aviso não diz se é Pix Automático ou um Pix novo a cada ciclo. PayPal não vale para assinatura. Valor = último pago.

**Decisões do dono:**
- Pix: para contar como "renova sozinho", a KawaiPay precisa mandar no aviso se o débito automático está ativo. Sem pressa: Pix só existe nos planos de 3 meses ou mais.
- Ligar o gasto automático de anúncio (exige gerar uma chave; passos no fim da migração; nunca contas do KawaiTrack).

**Limites conhecidos:** valores brutos (sem taxa da adquirente); meses antigos convertidos pela cotação de hoje; IA é estimativa com a tabela de custo antiga e diminui se o cadastro da pessoa for apagado; uma previsão por e-mail (quem tem duas assinaturas conta a última); venda importada depende dos dados do relatório.

## 2026-12-27 23h40 · RECEITA etapas 1 e 2 NO AR (5a2bda9)
SQL 1 e 2, função purchase-webhook e importação das vendas antigas: rodados pelo dono (`fc-publicar-receita`). Front: Pages `main` 976409dd (anterior, para voltar: 58f3b8e6 = 9397f0f). **Falta:** eventos extras no webhook da KawaiPay (compra_recusada, pix_gerado, pix_expirado, boleto_gerado, paypal_pendente, paypal_expirado) e o KAWAIPAY_WEBHOOK_TOKEN. Dono decidiu NÃO mudar a política de privacidade (27/12).

## 2026-12-28 · RECEITA etapas 1 e 2 — ROTEIRO ÚNICO DE PUBLICAÇÃO (Jafé) — nada publicado
Ramo `receita-admin` (worktree `wt-receita`), commits até `41ed018`. **Sem push, deploy nem SQL em produção.** Este roteiro substitui os "Passos para publicar" de 27/12 (abaixo, só como detalhe). Prévias: palcos `fc-receita-admin-2026-12-27` (etapa 1) e `fc-receita-ficha-2026-12-27` (etapa 2), prints com DADOS DE EXEMPLO.

**Etapa 2 (o que é):** tocar no nome em qualquer lista (Mensalidades, Faturas, Inadimplentes, Uso e Assinantes) abre a **ficha completa** em tela cheia; "Voltar para a lista" (ou o voltar do celular) volta na mesma posição e filtro. Topo (nome, bandeira/idioma, plano, forma, cliente desde, situação) → uma frase da saúde (em dia e usando / em dia mas parou / pagou e nunca entrou / atrasado / não concluiu) → já pagou (moedas separadas), próxima cobrança, último acesso, usos no mês → ações (WhatsApp com texto pronto, só abre a conversa; reenviar o acesso pela função `email-send`, com confirmação; copiar link de pagamento só com atraso/fatura aberta) → abas **Consumo** (abre primeiro: o que mais usa 30/90/tudo, o que já fez, calendário de 30 dias por intensidade, horário preferido, dias seguidos, aparelho, tempo no app, custo de IA rotulado "estimativa"), Faturas, Linha do tempo, Dados.
**Registro novo (mínimo):** tabela `uso_eventos` + RPC `registrar_uso`. O app grava só QUE fez e quando: esboço montado, esboço salvo (toque em Salvar), PDF, versículo analisado, devocional, garimpo, nome, capítulo da Jornada concluído (`livro:capítulo`, o único detalhe aceito), anotação na Jornada (só a contagem), pedido no Mural, orou por alguém, e a sessão (celular/tablet/computador, sistema, instalado, tempo aproximado com o app na tela). **Nunca conteúdo** (tema, anotação, pedido, versículo). E-mail da sessão quando existe; no login antigo só por e-mail, o informado, mas só se tem acesso válido; limite 20/chamada, 120/10 min, 600/dia com trava por pessoa; guarda de 13 meses; apagar o cadastro (limpeza de 30 dias ou exclusão) apaga o uso junto, trocar o e-mail leva junto. Falhou/sem internet/sem o SQL: o app segue (testado). O que não tem histórico mostra "contando desde DD/MM" (nunca zero).
**Testes reais (28/12):** `npm test` **581/581** (57 arquivos; novos: SQL no PGlite com permissões — anônimo, cliente e admin não leem `uso_eventos` direto; só a sessão de admin lê o consumo —, regras do registro, gatilhos, prazo; fila/sessão do app; contas da ficha; tela). `npm run build` ok (a ficha vai em pedaço separado; o pacote principal ficou em 2,07 MB, perto do limite de 2 MiB do PWA — atenção nas próximas entregas). `tsc` sem erro novo. Chrome com Supabase simulado: `scripts/teste-receita-ficha.mjs` 26 prints (390/1440, claro/escuro) + `scripts/teste-receita.mjs` 24 — nenhum texto < 14 px, nenhum toque < 44 px, sem rolagem lateral, sem erro de página; reenviar só depois de confirmar. Revisado por **code-reviewer** e **security-auditor**; achados corrigidos em `41ed018`. Não testado: banco real, iPhone/Android físicos.

### Roteiro de publicação (etapas 1 + 2), na ordem — só com o "confirma" do dono
0. **Antes:** cadastrar o token do webhook da KawaiPay (`KAWAIPAY_WEBHOOK_TOKEN`, pendente desde 22/12; ordem: painel da KawaiPay → secret → conferir log). Juntar este ramo num `app-novo` atualizado que já tenha os ramos não publicados que mexem no `purchase-webhook` (`idiomas-com-limpeza`).
1. **SQL etapa 1** no SQL Editor (rwyyggtsjbwnwzsnlkgy): `supabase/migrations/20261227010000_receita.sql` inteiro. Marcar contas de teste em `receita_contas_teste`. Conferir `SELECT email, user_id IS NOT NULL AS ligado FROM public.admin_users;` (a Receita só abre pela sessão de admin).
2. **SQL etapa 2**: `supabase/migrations/20261228010000_receita_consumo.sql` inteiro (depois do 1). **Não testar o app novo contra a produção antes de publicar**; se testar, rodar `DELETE FROM public.uso_eventos;` antes do passo 5 (senão o "contando desde" fica com a data do teste).
3. **Função** `purchase-webhook` (`--no-verify-jwt`), a partir do `app-novo` juntado. Conferir na próxima venda: "Acesso liberado" + "Receita: compra_aprovada … → novo". (Etapa 2 não mexe em função; o reenviar usa a `email-send` que já está no ar.)
4. **KawaiPay**: marcar nos webhooks "FC- Assinaturas" e "FC- Assinaturas Gringa" os eventos `compra_recusada`, `pix_gerado`, `pix_expirado`, `boleto_gerado`, `paypal_pendente`, `paypal_expirado` (não marcar `carrinho_abandonado`).
5. **Front** (Pages `app-fc-bilingue`): merge de `receita-admin` no `app-novo`, build e deploy. É aqui que o app começa a registrar o uso (dia do "contando desde").
6. **Importação das vendas antigas** (`scripts/receita-importar.ts`, simula primeiro; com `--aplicar` depois). Detalhe na seção de 27/12.
7. **Política de privacidade** (aprovar o texto abaixo) antes ou junto do passo 5.

### Voltar atrás (na ordem inversa)
- Front: redeploy do deploy anterior do Pages (o app para de registrar; a ficha some).
- KawaiPay: desmarcar os eventos novos.
- Função: redeploy da versão anterior do `purchase-webhook`.
- SQL etapa 2: bloco "VOLTAR ATRÁS" no fim do `20261228010000_receita_consumo.sql` (gatilhos, funções e `uso_eventos`). App novo sem esse SQL segue normal (para de tentar gravar).
- SQL etapa 1: bloco "VOLTAR ATRÁS" no fim do `20261227010000_receita.sql`. Nada de acesso é tocado em nenhum dos dois.

### Decisões do dono (etapa 2)
1. **Privacidade (LGPD — conteúdo religioso é dado sensível):** o app não tem política dentro dele; a do site (`FC-Site-Institucional/privacidade.html`, rascunho) **não cobre** o registro de uso. Frase sugerida para aprovar, na seção "Quais dados o aplicativo guarda": *"Uso do aplicativo. Para melhorar o serviço e dar suporte, registramos quais ferramentas você usa e quando (por exemplo: abriu a Oficina, gerou um PDF, concluiu um capítulo da Jornada, fez um pedido no Mural), o tipo de aparelho (celular, tablet ou computador) e o tempo aproximado de uso. Não guardamos o que você escreve nessas ferramentas: temas, anotações, pedidos de oração e versículos buscados ficam fora desse registro. Esses dados ficam guardados por até 13 meses e são apagados junto com a sua conta."*
2. **Limite conhecido:** sem sessão (login só por e-mail, o de hoje), quem souber o e-mail de um cliente pode inventar uso para ele (nunca acesso nem dinheiro; teto de 600/dia). A ficha avisa "informado pelo aparelho". Resolve de vez quando o login tiver sessão (link mágico/senha).
3. **Custo de IA** = gerações reais (cache não conta) × custo médio do `cost-map` (tabela antiga do gpt-4o-mini, em US$). A função hoje usa Claude Haiku: atualizar a tabela de custos se quiser a estimativa mais fiel.
4. Sessão: só o tempo com o app na tela; fechar o app pode perder até os últimos 5 min (fica a menos, nunca a mais).

---

## 2026-12-27 · Setor RECEITA no Admin (Jafé) — PRONTO PARA APROVAR, nada publicado
Ramo `receita-admin` (worktree `wt-receita`, criado de `origin/app-novo` 2b1b63e). **Sem push, sem deploy, sem SQL em produção.** Prévia: palco `fc-receita-admin-2026-12-27` (prints com DADOS DE EXEMPLO).

**O que é:** item "Receita" na lateral do Admin (grupo próprio logo abaixo de Painel) e em destaque na barra do celular (a Jornada foi para o "Mais"). Sub-opções: Resumo ("Está tudo em dia?", recebido hoje/mês/mês passado, receita mensal recorrente, assinantes pagando, em atraso, previsto 7/30 dias, novas × renovações × canceladas, gráfico por dia, divisão por plano/forma/produto), Faturas (filtros + CSV), Mensalidades, Inadimplentes (link da fatura + textos prontos de WhatsApp/e-mail; nada é enviado sozinho), Uso do app (quem paga e não entra há 7/14/30 dias, quem nunca entrou) e Ficha do cliente. Moedas sempre separadas (R$, US$, €, £); valores brutos; contas de teste/admin, acessos à mão e vitalícios ficam fora da receita. **Só abre pela conta de admin do app** (sessão conferida no servidor, `is_session_admin`); o login antigo por senha do painel mostra "Entre pela conta de admin do app" (revisão de segurança: a senha seria testável à vontade com a anon key). Só produtos do FC entram (e-books da Livraria vendidos na mesma loja ficam fora).

**Como os dados entram:** o `purchase-webhook` passa a chamar `receita_registrar` em segundo plano (`waitUntil`), sem mudar acesso, e-mail ou resposta; se o SQL não existir ou falhar, só aparece "Receita: não gravou…" no log. Cada cobrança é uma linha em `receita_cobrancas` (aviso repetido não soma de novo). Histórico antigo: `scripts/receita-importar.ts` (simula por padrão).

### Passos para publicar — SUBSTITUÍDOS pelo roteiro único de 28/12 acima (fica aqui só o detalhe)
1. **SQL** no SQL Editor do Supabase FC-Bilingue (rwyyggtsjbwnwzsnlkgy): colar `supabase/migrations/20261227010000_receita.sql` inteiro. Idempotente, só cria coisas novas. Depois, marcar as contas de teste: `INSERT INTO public.receita_contas_teste (email, motivo) VALUES ('<e-mail de teste>', 'teste') ON CONFLICT DO NOTHING;` (os e-mails de `admin_users` já ficam fora sozinhos). **Conferir também** que a conta do dono está ligada ao admin pela sessão (senão a Receita não abre): `SELECT email, user_id IS NOT NULL AS ligado FROM public.admin_users;` — se `ligado` for falso, rodar o `UPDATE public.admin_users SET user_id = …` da seção de 21/11 (Admin pela sessão).
2. **Função** `purchase-webhook` (mantém `--no-verify-jwt`): `supabase functions deploy purchase-webhook --project-ref rwyyggtsjbwnwzsnlkgy --no-verify-jwt`. **Atenção:** este ramo saiu do `app-novo` de 26/12; publicar a função a partir de um `app-novo` que já tenha juntos os ramos ainda não publicados que mexem no webhook (`idiomas-com-limpeza`). O diff da Receita no `index.ts` é só a chamada `agendarReceita(raw)` + a função dela; `receita.ts` é novo; `_shared/email/renovar.ts` ganhou `moedaDoProduto`. Conferir no log a próxima venda: "Acesso liberado" (como antes) e "Receita: compra_aprovada KP… → novo".
3. **Eventos do webhook na KawaiPay** (webhooks "FC- Assinaturas" e "FC- Assinaturas Gringa"): hoje marcam compra_aprovada, assinatura_renovada/atrasada/suspensa/reativada/cancelada, reembolso e chargeback. **Marcar também: `compra_recusada`, `pix_gerado`, `pix_expirado`, `boleto_gerado`, `paypal_pendente`, `paypal_expirado`** (para aparecer recusada / em aberto / não paga). O acesso continua ignorando esses eventos (testado). Não marcar `carrinho_abandonado` (não é cobrança).
4. **Front** (Pages `app-fc-bilingue`): merge de `receita-admin` no `app-novo`, build e deploy normal. Sem OTA (o Admin é web).
5. **Importação das vendas antigas:** o Jarvis exporta os produtos do FC (10609–10612, 10849–10857, 10889–10896) com `kawaipay_listar_vendas` (todas as páginas, todos os status, desde o começo) para um JSON (`[{data:[…]}, …]` serve). Depois, na pasta do projeto, com a service_role do FC no ambiente (nunca em arquivo): `npx vite-node scripts/receita-importar.ts -- vendas.json` (SIMULA: mostra novos / já gravados pelo webhook / parecidos) e, se fizer sentido, o mesmo com `--aplicar`. Pode rodar de novo sem somar duas vezes.

**Segurança (antes ou junto do passo 2):** com o secret `KAWAIPAY_WEBHOOK_TOKEN` ainda vazio (pendente desde 22/12), qualquer um que conheça o endereço pode mandar aviso falso — já era assim para o acesso; agora também sujaria a Receita. O link de fatura só é aceito de Asaas, Stripe, Pagar.me, Mercado Pago e KawaiPay (aviso forjado não põe site de golpe no texto de cobrança). Recomendo cadastrar o token antes de publicar.

**Testes (27/12, reais):** `npm test` **542/542** (54 arquivos; 59 novos da Receita: SQL no PGlite com permissões — anônimo, cliente logado e até o login antigo por senha não leem nada; nem o admin lê as tabelas direto —, aviso → lançamento, importação ponta a ponta sem duplicar, tela com Supabase simulado). `npm run build` ok; `deno check` da função ok; `tsc` sem erro novo (os 25 que existem são de arquivos antigos). Chrome (`scripts/teste-receita.mjs`, Supabase simulado, dados de exemplo): **48 telas** (6 sub-opções × 390/1440 × claro/escuro, com dados e vazio) — nenhum texto < 14 px, nenhum toque < 44 px, sem rolagem lateral, nenhum erro de página; barra → Receita → Inadimplentes → toque no nome → ficha; lateral com o grupo Receita logo abaixo de Painel. Revisado por **code-reviewer** e **security-auditor**; achados corrigidos (commits `cdd9827` e `fb23eae`). Não testado: banco real e iPhone físico.

### Voltar atrás
- Front: redeploy do commit anterior do Pages (o item some; nada mais muda).
- Função: redeploy da versão anterior do `purchase-webhook` (a Receita é só um acréscimo; sem ela o webhook fica igual a hoje).
- SQL (apaga só o que a Receita criou; acesso não é tocado): bloco "VOLTAR ATRÁS" no fim do `20261227010000_receita.sql`.
- Eventos marcados na KawaiPay: desmarcar (o webhook antigo já ignora).

### O que a KawaiPay NÃO manda no aviso (o painel mostra "—" ou "bruto", nada inventado)
- **Moeda** (sai do produto/SKU; produto desconhecido fica "moeda?" e nunca vira real), **adquirente, parcelas, motivo da recusa, taxa da adquirente** (o `net_amount` quase sempre repete o bruto). Adquirente, parcelas, moeda e motivo vêm no relatório de vendas, então aparecem nas vendas importadas. Sugestão para a KawaiPay (não feito): mandar `currency`, `gateway`, `installments` e `refusal_reason` no aviso.
- **Link de pagamento e vencimento** só vêm em assinatura_atrasada/suspensa. Sem fatura aberta, Inadimplentes oferece o checkout de renovação do plano (a tela avisa).
- Bumps chegam sem número de pedido próprio: viram cobrança `pedido:item:produto`; se o pedido do bump também for avisado à parte, ele é juntado (mesmo e-mail, produto e até 6 h).

### Suposições / decisões do dono
1. **Limpeza de 30 dias:** as faturas NÃO são apagadas quando a pessoa é apagada (registro financeiro fica; a limpeza não foi alterada). Decidir se quer anonimizar e-mail/nome/telefone das cobranças de quem foi apagado.
2. "Receita mensal recorrente" = último valor pago ÷ meses do plano, só de quem está em dia. "Previsto" = quem vence nos próximos 7/30 dias, se todos renovarem.
3. "Entrar no app" = abrir ferramenta (`usage_logs`).
4. Renovação que repete o número do pedido da 1ª compra vira cobrança `pedido:rN` (pela `renovacao_numero`).
5. Importação: o relatório da KawaiPay não diz se a venda é renovação nem o período. Plano BR deduzido pelo valor (19,90/49,90/89,90/159,90); internacionais ficam mensais; **renovação é estimada** (mesmo e-mail e produto já pagos antes) e o script mostra quantas foram estimadas. Bumps do relatório viram lançamento próprio.
6. Data da cobrança pelo webhook = `event_time` (hora em que a KawaiPay montou o aviso; numa retentativa pode cair no dia seguinte). A importação usa `paid_at`.
7. Tempo: Resumo/Mensalidades/Uso recalculam tudo a cada abertura (lê `usage_logs`); criei o índice `usage_logs (email, created_at)`. Com dezenas de milhares de assinantes pode precisar de tabela resumida.

---



## 2026-12-24 · Idiomas avulsos no Brasil, order bump de pagamento único (Jafé) — RASCUNHO, nada publicado

Feito por **Jafé** (Tecnologia). Worktree `wt-idiomas`, ramo `idiomas-extras` (origin/app-novo + 7c9d66b + c2bc09d). Ramo `idiomas-com-limpeza` (39a7420) = o mesmo já juntado com `limpeza-avisos` 8d2dc1c do Noé (os dois mexem no purchase-webhook). Sem push, deploy nem SQL.
- Banco: `approved_emails.idiomas_extras text[]`, `sku_plans.idiomas`, `idiomas_compras` (um registro por e-mail+produto; reembolso de "Todos os 6" não tira o idioma comprado à parte), funções `fc_idiomas_adicionar/remover` (só service role), gatilhos na exclusão (limpeza apaga junto) e na troca de e-mail, `app_access_info` com `idiomas_extras`.
- Webhook: SKU de idioma (bump no mesmo aviso ou pedido próprio) soma idiomas sem mexer em plano/validade; reembolso/chargeback só tira idioma quando ele é o produto principal do aviso. `idiomas_liberados=true` antigo continua = todos. intl_* igual.
- App: br_* = pt-BR + idiomas comprados; cadeado abre "Liberar este idioma" (checkout 10891–10896 com e-mail preenchido + "Todos os 6" 10890); ao voltar do checkout confere o plano e o idioma aparece. 7 idiomas, texto ≥ 17 px, toque ≥ 48 px. push-send: público "idiomas" inclui quem comprou.
- Testes: 453/453 (`idiomas-extras`), 483/483 (`idiomas-com-limpeza`), build ok, SQL no PGlite, Chrome `scripts/teste-idiomas.mjs` 13 ok. Revisão de código feita e corrigida. Prévia: palco `fc-idiomas-avulsos-2026-12-24`.
**Para publicar (com o ok do dono), nesta ordem:** (1) SQL `supabase/migrations/20261224020000_idiomas_extras.sql`; (2) deploy de `purchase-webhook` e `push-send` a partir de `idiomas-com-limpeza` (ou de `idiomas-extras` se a limpeza não for junto); (3) SQL `supabase/sql/2026-12-24-idiomas-produtos.sql` — SÓ depois da função nova (a do ar liberaria os 7 com months=0); (4) KawaiPay: pôr os produtos 10890–10896 no webhook "FC- Assinaturas" (hoje só tem 10609 e 10889 válidos), senão compra avulsa e reembolso do bump não chegam; (5) KawaiPay: ligar os order bumps de idioma nos checkouts 10609 e 10889 (hoje sem nenhum bump); (6) merge, push e deploy do app.
**Limites conhecidos:** mesmo idioma comprado 2x (bump + avulso) conta como 1 compra: reembolsar uma tira o idioma (a janela some quando o idioma já está liberado, então pelo app não dá para comprar 2x). Se o aviso da assinatura+bump chegar e só a parte do idioma falhar no banco, fica só no log (não dá 500 para não estender a validade de novo).
## 2026-12-24 · Revisão do ramo limpeza-avisos (Jafé) — corrigido, nada publicado

Commit `3907cf7` neste ramo: e-mail suspensa/atrasada usa o `payment_url` da KawaiPay (sem ele, WhatsApp; nunca o checkout, que abriria 2ª assinatura); renovação Pix/boleto do Asaas (chega como `compra_aprovada` com `sale_type: renewal`) manda renovação/reativada em vez de boas-vindas; suspensão/reativação fora de ordem não trava reembolso nem quem já estava bloqueado, suspensão velha não trava quem pagou, atrasada não sobrescreve "suspensa". vitest 457/457, build ok, deno check ok. Sessão no Obsidian: `2026-12-24 Revisão limpeza e avisos`.
**Antes de LIGAR a limpeza (decisão do dono):** (1) avisos 15/7/1 de quem está suspenso ainda vão ao checkout (2ª assinatura); (2) aviso final com status `falhou` conta como avisado; (3) conferir a simulação contra a KawaiPay (pagante com webhook recusado pode entrar na lista); (4) apagar não cancela a assinatura suspensa na KawaiPay.

## 2026-12-24 · Limpeza de quem não renovou + avisos 15/7/1 + e-mails suspensa/reativada (Noé) — PRONTO, nada publicado nem ligado

Ramo `limpeza-avisos` (worktree `wt-email`), sobre `email-resend` 7314ab7 (produção). Sessão no Obsidian: `2026-12-24 Limpeza de quem não renovou e avisos`. Prévia: palco `fc-avisos-exclusao-2026-12-24`.
- SQL `supabase/migrations/20261224010000_limpeza_e_avisos.sql`: `limpar_clientes_vencidos(30, true)` simula / `(30, false)` apaga; auditoria `limpeza_registros` (hash do e-mail); `limpeza_config` desligada; pg_cron `fc-limpeza-diaria` (09:00 BRT) só simula enquanto desligado. Testado em produção numa transação desfeita (22/22, depois da revisão). Simulação de hoje: **0** a apagar.
- Avisos 15/7/1 (7 idiomas, botão no checkout do plano da pessoa), renovação com plano/valor/data/validade, suspensa e reativada (ligadas ao publicar), atrasada (desligada).
- vitest 448/448, build ok, deno check ok. Revisão do code-reviewer aplicada (5872367).
**Para publicar (com o ok do dono), nesta ordem:** (1) SQL; (2) deploy `purchase-webhook` e `email-send`; (3) merge no `email-resend` + deploy do app; (4) só com outro ok, ligar: `UPDATE public.limpeza_config SET apagar_ligado = true, avisos_ligados = true, avisos_ligados_em = now(), atualizado_em = now(), atualizado_por = 'dono' WHERE id = 1;`
**Dúvidas do dono:** apagar também quem tem e-book da Livraria? (hoje fica de fora). Suspensa: usar o link da fatura em aberto da KawaiPay em vez de checkout novo, se existir.

## 2026-12-23 · E-mail do FC no Admin pelo Resend (Noé) — RASCUNHO, nada publicado

Ramo `email-resend` (worktree `wt-email`), sobre a produção 8752c90. Aba E-mail (só envio, tiques, registro de prova, Reenviar, Escrever com motivo, modelos), entrega automática da venda (purchase-webhook só enfileira; falha não afeta o acesso), webhook `email-eventos` (Svix) e agendador pg_cron. Testes 418/418, build ok. Prévia: palco `fc-email-admin-2026-12-23`. Sessão no Obsidian: `2026-12-23 E-mail Resend`.
**Para publicar (com o ok do dono), nesta ordem:** (1) SQL `supabase/migrations/20261223010000_email_resend.sql`; (2) secret `RESEND_API_KEY` (cofre `fc/resend/api-key`) e deploy de `email-send`, `email-eventos` (verify_jwt=false) e `purchase-webhook`; (3) domínio no Resend + DNS na Cloudflare (MX/TXT `send`, TXT `resend._domainkey`, TXT `_dmarc`, CNAME `links` sem proxy) e tracking de abertura; (4) webhook no Resend → `/functions/v1/email-eventos`, secret `RESEND_WEBHOOK_SECRET`; (5) `EMAIL_CRON_SECRET` na função + `email_cron_secret` no Vault; (6) merge e deploy do app. Até o domínio ser verificado, os e-mails da venda ficam na fila (o acesso é liberado normalmente).

## 2026-12-23 · Passo a passo de primeiro acesso (Aoliabe) — RASCUNHO, aguarda o dono

Feito por **Aoliabe** (Criação). Worktree `wt-tour`, ramo `tour-primeiro-acesso` criado de `publicar-2111` 8752c90 (= produção). Commits locais, **sem push, sem deploy, sem SQL**.
- Tour com 7 passos: as 3 etapas da Início, Oficina, Raio-X, Bíblia, Jornada, Menu (ou Ajustes, no computador) e instalar. O de instalar some se o app já estiver instalado. Abre sozinho uma vez por e-mail, na Início. Para rever: Menu → "Como usar o app" (no computador, em Ajustes). 7 idiomas.
- O "já viu" fica no aparelho (`fc-tour-v1:<email>`). Não há tabela de perfil no Supabase; gravar no banco precisaria de SQL e do ok do dono.
- Vídeo tutorial: o lugar já existe. Basta preencher `VIDEO_TUTORIAL_URL` em `src/lib/tour.ts` e aparece no Menu, nos Ajustes e no último passo.
- Testes: `npm test` 396/396, build ok, Chrome `scripts/teste-tour.mjs` com 50 conferências. Prévia no palco: `fc-tour-app-2026-12-23`.
- **Depende do dono:** aprovar o visual e os textos, depois merge + push + deploy, e o link do vídeo. Testar num iPhone e num Android de verdade.

## 2026-12-22 · Entrega das assinaturas (Noé) — NO AR, falta o token do webhook

Feito por **Noé** (Tecnologia). Branch `entrega-assinaturas` = `app-novo` + 4 commits.
- **No ar:** SQL `supabase/sql/2026-12-22-entrega-assinaturas.sql` rodado em produção (rwyyggtsjbwnwzsnlkgy) e função `purchase-webhook` v11 (verify_jwt=false). Testada com e-mails fictícios (compra intl trimestral, aviso repetido, renovação, cancelamento, compra BR 3M, reembolso, SKU desconhecido); linhas de teste apagadas. Backup da v10: `/tmp/fc-pw-backup/body.eszip`.
- **Falta (segurança):** a função já confere `Authorization: Bearer <token>` quando o secret `KAWAIPAY_WEBHOOK_TOKEN` existe; hoje ele NÃO existe (modo de transição: aceita e loga o tamanho do header). Ordem: (1) cadastrar um token nos webhooks "FC- Assinaturas" e "FC- Assinaturas Gringa" no painel da KawaiPay; (2) gravar o MESMO valor no secret `KAWAIPAY_WEBHOOK_TOKEN` do projeto FC; (3) conferir no log da função que a próxima compra passa ("Acesso liberado"). Inverter a ordem recusa compras reais (401).
- **Front (não publicado):** idiomas `intl_*` = todos menos pt-BR e "Renovar" levando ao checkout internacional. Até publicar o app, quem compra intl vê os 7 idiomas (inclusive pt-BR).

## 2026-11-20 · Oficina: PDF com a marca, edição por partes e cópia de segurança
Feito por **Aoliabe** (Criação, chefe Bezalel). Worktree `wt-oficina`, branch `oficina-pdf` criada do `app-novo` 0d08bb4 (= produção). Commit local `07d95fc`. **Sem push, sem deploy, sem merge.** A `wt-final` (Noé, Jornada) não foi tocada.

**1 · PDF com a marca (Oficina e Meus Esboços)**
- Gerado no próprio aparelho com `pdf-lib` + `@pdf-lib/fontkit` (carregados só quando a folha abre; pedaço `sermon-pdf-*.js` de ~514 KB gzip, fora do pacote principal). Texto de verdade, A4, fontes do app (Source Serif 4, Cormorant Garamond, Cinzel) em `.woff` (o fontkit falha ao recortar `.woff2`).
- **Entrega:** celular (tela de toque) → folha de compartilhar com o arquivo (Salvar em Arquivos, WhatsApp, Imprimir); computador ou sem compartilhar → download direto. Se a geração falhar (ex.: fontes sem rede na 1ª vez), cai na impressão do navegador como antes. Escolhi gerar o arquivo (não `@media print`) porque no iPhone, principalmente no app instalado, a janela de impressão não salva PDF de forma confiável. As fontes `.woff` entram no cache do PWA no 1º uso (offline depois).
- **3 direções** em `src/lib/pdf/pdf-temas.ts` (cores = tokens do tema claro): A clássica dourada (padrão até o dono escolher), B editorial limpa (menos tinta), C pergaminho. Moldura com cantos ornamentados, capitular, medalhões I/II/III, fleurons, caixa de versículo com fio dourado e referência em versalete (Source Serif: na Cinzel o "1" parece "I"), marca-d'água suave do logo, cabeçalho compacto nas páginas seguintes, rodapé com o nome do app e "n / total". Corpo 12,5 pt, nada < 10,5 pt, contraste ≥ 7:1 (testado).
- **Logo:** o do app (`appLogo(idioma)`, sem fundo, reduzido para 320 px). Não gerei a opção com o símbolo do Instagram: o arquivo só tem 240 px, com fundo creme, e sairia borrado impresso.
- **Prévias:** `Kawai-Jarvis/web/palco/fc-pdf-modelo/index.html` (2 PDFs por direção + PNG das páginas). Regerar: `npx vite-node scripts/pdf-modelo/gerar.ts -- <pasta>` (precisa do `pdftoppm`).

**2 · Edição por partes** (`src/components/oficina/FolhaPartes.tsx`, `src/lib/sermon-parts.ts`)
- Na folha, cada parte tem "Editar esta parte" (campos no lugar: título do tópico, texto, versículos) e "＋ Anotação". "Editar texto" (texto corrido) continua; "← Editar na folha" lê o texto de volta em partes sem perder nada. Anotações ficam no texto corrido como `✎ …` (TXT, copiar, busca).
- Meus Esboços grava `partes` (com anotações) e `atualizadoEm`; "Continuar na Oficina" abre na folha quando o esboço tem estrutura (texto livre antigo continua no modo texto).

**3 · Cópia de segurança** (Meus Esboços)
- "Fazer cópia de segurança" baixa `esbocos-AAAA-MM-DD.json` (todos os esboços com partes e anotações); "Restaurar cópia" junta sem duplicar (identificador = data de criação; se existe nos dois, fica a versão gravada por último). `navigator.storage.persist()` ao abrir Meus Esboços e ao salvar/restaurar. Texto explicando que os esboços ficam no aparelho.

**Testado de verdade** (vite local + Chrome headless, conta `ferramentasdocristaoo@gmail.com`, pt-BR): computador 1440×900 (anotação, edição de tópico, PDF baixado em 0,4 s com a anotação e a edição dentro, salvar, cópia baixada, restaurar = 1 item, PDF de Meus Esboços) e celular 390×844 com toque (folha de compartilhar recebeu o PDF de 222 KB 0,35 s após o toque). **Não testado em iPhone/Android físicos**: vale o dono abrir um PDF no celular antes de publicar.
**Qualidade:** `npm test` **263/263** (238 + 25 novos), `npm run build` ok, ESLint dos arquivos alterados limpo, `tsc` só com os 10 erros que já existiam.

**Depende do dono**
1. **Escolher a direção do PDF** (A, B ou C, ou mistura) no palco. Trocar o padrão = 1 linha (`TEMA_PDF_PADRAO` em `pdf-temas.ts`).
2. Merge de `oficina-pdf` no `app-novo` + push + deploy (o Jarvis faz depois do ok). Não há SQL nem função do Supabase nesta entrega.
3. Teste num iPhone e num Android de verdade (compartilhar → Salvar em Arquivos / Imprimir).
4. Se quiser o símbolo do Instagram no PDF: arquivo original em alta do designer.
5. Ideia anotada: opção "economizar tinta" (papel branco, sem textura) para quem imprime em casa; a B já é a mais econômica.

---

# Histórico herdado do `app-novo` (wt-final)

## 2026-11-21 · Bíblia offline por versão (Noé, Tecnologia)
Branch **`biblia-offline`** (worktree `wt-offline`, a partir do `icone-azul` 51cdf94), commits `65ee1b2` + `c2f6c7b`. **Sem push, sem deploy, sem SQL, sem secret.** Nada novo no servidor: o arquivo da Bíblia vem direto do bolls.life (CORS liberado), sem proxy nosso.

**Como funciona**
- Na leitura, o botão da versão (ex.: "ARA ▾") abre a **lista de versões**. Tocar numa versão troca a leitura **e já guarda a versão inteira no celular** (sem botão "baixar"). Abrir a leitura também guarda sozinha a versão que está sendo lida.
- Na linha da versão: "Baixando… 45%" com barrinha, depois **"No celular ✓ · 5,0 MB"**; lixeira para **tirar do celular** (com confirmação) e total no rodapé ("2 versões no celular · 10,4 MB"). A leitura começa na hora pela internet enquanto baixa.
- Leitura **primeiro do aparelho** (IndexedDB `fc-biblia-offline`), só vai à internet se a versão não estiver guardada. Mesmo texto limpo de hoje (`cleanBibleText`). O versículo do dia também passa a ler do aparelho.
- **Sem internet:** versão guardada abre normal (até recarregando o app: o service worker continua igual). Versão não guardada: aviso "Você está sem internet… ainda não está salva no celular" com botões "Ler na NAA" etc.
- O app agora **lembra a última versão escolhida** por idioma (antes voltava sempre na padrão).
- Pede `navigator.storage.persist()` no primeiro download. Versão que a pessoa tirou **não volta sozinha** (só tocando nela); com "economia de dados" ligada só baixa com toque. Gratuito: sem cobrança nem propaganda.
- Textos nos 7 idiomas. Lista de versões **não mudou**.

**Quanto ocupa (medido nos arquivos reais do bolls.life, 21/11)** — download (ZIP) / espaço no celular:
- pt-BR: ACF 1,6/5,3 · ARA 1,6/5,0 · ARC 2,1/5,1 · AS21 1,6/5,0 · KJA 1,9/5,7 · NAA 1,9/5,4 · NBV 1,9/5,6 · NTLH 1,7/5,4 · NVT 1,8/5,2 · TB 2,3/5,0 · VFL 1,8/5,4 · MENS 1,7/4,8 · CNBB 1,7/4,9 · OL 1,8/5,2 · NTJ (só NT) 0,4/1,2 MB
- en: KJV 2,6/9,4 · NKJV 2,4/5,3 · ESV 2,4/5,1 · NLT 1,8/5,2 · WEB 1,9/5,1 · ASV 2,2/9,0 · YLT 1,6/5,2 · MSG 1,8/5,1
- es: RVR60 1,7/5,1 · RVG 1,6/5,0 · BTX3 1,9/5,0 · NTV 1,9/5,5 · PDT 1,9/5,4 · LBLA 2,0/5,4
- fr: LSG 1,7/5,4 · NBS 4,5/5,4 · PDV 2,0/5,7 · BDS 2,3/5,9 · DBY 1,7/5,4 · it: NR06 1,7/5,2 · de: LUT 1,7/5,2 · SCH2000 2,0/5,5 · HFA 2,0/5,7 · ELB 1,8/5,8
- (KJV e ASV ocupam mais porque o texto traz marcações de Strong, que o app já esconde.) Com 2 versões + o app, o Chrome mediu ~28 MB de uso total.

**Qualidade:** `npm test` **342/342** (+18 da Bíblia offline: ZIP, montagem, fila, remoção, rede parada, banco que não abre, leitura do aparelho, tela sem internet e lista). `npm run build` ok, `tsc` só com os 10 erros antigos. Chrome real (`scripts/teste-biblia-offline.mjs`, Supabase simulado, texto e ZIP reais do bolls.life): **24 conferências** em 390×844 e 1440×900 — progresso na linha, ARA guardada sozinha, NAA ao tocar, sem internet João 4 do aparelho sem pedir à rede, **recarregar o app sem internet abre a Bíblia**, trocar de versão sem internet, aviso da versão não guardada, remover, nenhum texto < 14 px nem toque < 48 px, nenhum erro de página. Prints: `direcoes-identidade/prints/biblia-offline/` (14). Revisado pelo **code-reviewer**; achados corrigidos (conexão do IndexedDB perdida no iOS, download parado, remoção que se desfazia, memória no iPhone, erro de cota, foco/leitor de tela).

**Não testado:** iPhone de verdade (Safari 16.4+ necessário para descompactar; iPhone mais antigo continua lendo pela internet, sem quebrar) e memória num iPhone antigo com a versão maior.

**Decisões / pendências do dono**
1. **NVI fora do ar no bolls.life (já hoje, em produção):** as versões **NVI pt-BR/pt-PT (NVIPT), NIV inglês (NIV2011) e NVI espanhol (NVI)** não trazem mais o texto bíblico — em todos os versículos vem um aviso do bolls.life dizendo que a Biblica proibiu o uso. Quem escolhe NVI no app hoje lê esse aviso. No offline elas ficam marcadas "Só com internet" (não baixamos 50 MB de aviso). **Decidir: tirar essas 3 da lista** (pedido dizia não mexer na lista, então não tirei) ou trocar por outra fonte licenciada.
2. **Direitos autorais (uso offline):** o texto vem do bolls.life, que distribui versões com direitos de editoras. **Domínio público** (sem problema guardar no aparelho): KJV, ASV, YLT, WEB, Luther 1912, Louis Segond 1910, Darby, TB 1917, ARC 1909 (com ressalvas de edição). **Com direitos** (ARA, NAA, ACF, AS21, KJA, NBV, NTLH, NVT, VFL, A Mensagem, CNBB, O Livro, NTJ, NKJV, ESV, NLT, MSG, RVR60, RVG, BTX3, NTV, PDT, LBLA, NBS, PDV, BDS, NR06, Schlachter 2000, HFA, Elberfelder): o app já exibe essas versões online pelo bolls.life sem licença própria; guardar a versão inteira no aparelho é uma cópia completa e aumenta a exposição. Recomendo o dono decidir se libera o offline só para as de domínio público (1 linha no código: lista `ONLINE_ONLY_VERSIONS`) ou para todas, e, idealmente, buscar licença (SBB para ARA/NAA/NTLH etc.).
3. Se quiser não depender do bolls.life para o arquivo, dá para servir o ZIP pelo nosso Worker (`VITE_BIBLE_OFFLINE_BASE`, já previsto no código; precisa de rota nova e deploy).
4. Publicar: merge de `biblia-offline` (junto com `icone-azul`/`admin-push`), push e deploy só com o ok do dono. Não precisa de SQL nem secret.

---

## 2026-11-21 · Admin novo no padrão do app (Aoliabe, Criação)
Branch **`admin-push`**, commits `089a954` + `a256fbe` + `9957b44`. **Sem push, sem deploy, sem SQL, sem secret, nenhuma notificação enviada.** Só a apresentação mudou: login antigo, sessão, RPCs e o fluxo de envio/tradução continuam iguais.

**Direções:** 2 rápidas (`direcoes-identidade/prints/admin-novo/direcoes/`, 390×844 e 1440×900): A "livro-razão" (filetes, sem cartões) e **B "cartões do app" (escolhida)**: mesma linguagem do Início, do menu em cartõezinhos e da barra inferior do app; é o que o dono já reconhece como "o app novo". Dá para trocar.

**O que ficou**
- **Celular (PWA):** cabeçalho com a logo discreta + "Painel", tema claro/escuro e **"App" (voltar) sempre à vista**; **barra inferior igual à do app** (Início, Pessoas, Avisos, Jornada, Mais) e folha **"Mais"** em cartõezinhos (Análises, Livraria, Esboços, Cache da IA, Voltar ao app, tema, trocar senha/sair).
- **Computador:** lateral azul-noite (nos dois temas) com a marca pequena, grupos Painel / Pessoas / Conteúdo e "Voltar ao app" no rodapé. Marca-d'água do brasão bem suave no fundo.
- **Início do painel:** saudação + data, atalhos **Enviar notificação / Buscar assinante (já abre com o cursor na busca) / Jornada**; números-chave: **assinantes ativos por plano** (Brasil, Internacional, lista antiga; vencidos, bloqueados e ativos em 7 dias), **novos acessos em 30 dias** (+ hoje), **aparelhos com notificação**, **IA da Jornada hoje** (x de 40) + economia do cache, **último envio** (somando os idiomas da mesma campanha, com selo se parcial/falhou); ferramentas mais abertas e assinantes mais ativos com período 7/30/90.
- **Tabelas viram cartões no celular** (Assinantes, Livraria, Cache, Análises, histórico das Notificações), com papéis de tabela para leitor de tela. Estados **carregando** (esqueleto no formato do conteúdo) e **vazios** separados (sem dados / busca sem resultado / erro com "Tentar de novo").
- **pt-BR** no painel inteiro (era pt-PT fixo): datas, "Liberar acesso", "Vencido", US$ com vírgula etc. A aba fica no endereço (`/fc-control-panel#notificacoes`): recarregar o PWA volta na mesma aba.
- Legibilidade FC: corpo 17 px, nada < 14 px, toques ≥ 48 px (também nos diálogos), campos em caixa, números em Inter (a Cormorant usa numerais antigos e o "1" parecia "I").

**Qualidade:** `npm test` **324/324** (+3: contas do Início), `npm run build` ok, `tsc` só com os 10 erros antigos. Chrome com Supabase simulado (`scripts/teste-admin-novo.mjs`): **32 telas** (8 abas × 390/1440 × claro/escuro) + 32 com banco vazio (`VAZIO=1`): nenhum texto < 14 px, nenhum toque < 44 px, nada passando da borda; folha Mais, atalho de busca e "Voltar ao app" conferidos. Testes antigos: `teste-admin-push.mjs` **20/20**, `teste-admin-traducao.mjs` **tudo ok** (ajustados só os seletores; o de tradução já estava desatualizado desde `1fdec62`, que tirou o botão "Traduzir para N"). Revisado pelo **ui-designer** e pelo **code-reviewer**; achados corrigidos. Prints finais: `direcoes-identidade/prints/admin-novo/` (82 arquivos: `celular-*`, `*-inteira`, `computador-*`, `vazio-*`, `celular-claro-folha-mais.png`).

**Não testado:** no iPhone de verdade (só Chrome em 390×844) e contra o banco real.

**Decisões / pendências do dono**
1. Aprovar a direção B pelos prints (ou pedir a A).
2. **"Vendas" em reais não aparecem no painel**: o banco do FC não guarda valor de venda (fica no KawaiPay). O cartão mostra "Novos acessos (30 dias)" e avisa isso. Se quiser vendas no painel, precisa decidir de onde ler (API do KawaiPay ou gravar o valor no webhook).
3. **Assinantes por plano** são contados no navegador lendo a lista pela RPC que já existe (de 1000 em 1000, guardado 5 min). Funciona bem até alguns milhares; acima disso (ou se a lista mudar no meio da leitura) o cartão mostra "≈". O certo, mais adiante, é uma RPC só de contagem (SQL novo, precisa do "confirma").
4. "Custo de IA" exato não existe no banco: o painel mostra a cota da Jornada no dia (o dia vira às 21h de Brasília, porque o servidor conta em UTC) e a economia estimada do cache.
5. Publicar junto com o resto do `admin-push` (merge, push e deploy só com o ok do dono).

---
## 2026-11-21 · Notificação escrita em português e traduzida na hora (painel → Notificações)
Feito por **Noé** (Tecnologia), com revisão do code-reviewer, **em cima** do trabalho de Admin + push abaixo (mesmo branch **`admin-push`**). Commits `de979cc` + `fc86ec3`. **Sem push, sem deploy, sem secret, sem SQL, nenhuma notificação enviada.**

**Como funciona agora**
- O dono escreve **título e texto em português** → marca os **idiomas de saída** (pt-BR, pt-PT, en, es, fr, it, de; pt-BR vem marcado) → **Traduzir** → aparecem as versões de cada idioma em campos **editáveis**, com a prévia iPhone/Android **por idioma** (botões pt-BR / pt-PT / en…).
- No envio, **um envio por idioma** (uma linha por idioma no histórico), cada um só para quem usa o app naquele idioma, com a mesma confirmação "Tem certeza? Vai para N pessoas" (agora com a lista por idioma e o título de cada um) e os mesmos limites do push-send.
- Idioma não marcado **não recebe**, a menos que o dono marque **"Enviar em português para quem usa os outros idiomas"** (desmarcado por padrão).
- **pt-BR sai exatamente como foi escrito** (nunca passa pelo modelo). pt-PT é adaptação leve (tu, ortografia de Portugal).
- Tradução falhou → erro claro, campos vazios para escrever à mão; **não envia** enquanto algum idioma marcado estiver sem título/texto. Mudou o português depois de traduzir → pede para traduzir de novo (ou "As versões continuam certas").
- Teste por e-mail: escolhe qual versão vai no teste.
- Se o envio parar no meio (ex.: público mudou num idioma), confirmar de novo manda **só os idiomas que faltaram** (mesma chave de idempotência; achado da revisão).

**Tradução (servidor):** ação `traduzir` dentro da função `push-send` (mesma checagem de admin; a chave nunca vai ao navegador). Modelo **`claude-haiku-5-5`**, **uma chamada** para todos os idiomas, resposta em JSON Schema `{idioma: {titulo, texto}}`, effort baixo, prompt com nomes bíblicos na forma de cada idioma, emojis/links mantidos, limites 60/180 e um **glossário dos nomes das seções do app** tirado das traduções do próprio app (Jornada → Journey / Voyage / Viaggio / Reise…). **Cache:** mesmo texto + mesmos idiomas sai do `ai_cache` (action `push-traducao`, chave SHA-256, 30 dias) e do cache da tela; não paga de novo. Lógica pura em `supabase/functions/push-send/traducao.ts`; plano de envio em `src/components/admin/notificacoes-idiomas.ts`.

**Custo estimado (medido no teste real, 6 idiomas):** ~1.300–1.500 tokens de entrada e ~520–560 de saída por tradução → **≈ US$ 0,0004 por notificação** (Haiku 5.5: US$ 0,10/M entrada, US$ 0,50/M saída), ou seja ≈ US$ 0,45 a cada 1.000 notificações traduzidas. Repetir o mesmo texto custa zero (cache).

**Qualidade:** `npm test` **319/319** (eram 299: +14 de unidade, sobre parse, limites, glossário, público "outros" e plano por idioma; +6 da tela). `npm run build` ok, `tsc` só com os 10 erros antigos, `deno check` da push-send ok. Chrome (`scripts/teste-admin-traducao.mjs`, Supabase simulado): **12 conferências** em 390×844 e 1440×900 (traduzir, uma chamada só, versões editáveis, prévia por idioma, contagem 41 em 7 idiomas, nenhum texto < 14 px, toques de 48 px, 7 envios um por idioma com pt-BR intacto e a correção do dono no inglês). O teste Chrome do Admin/push continua **20/20** (só o texto esperado da contagem mudou). **Teste real da tradução** com a chave do cofre (lida do Keychain, nunca impressa): 2 rodadas, HTTP 200 em 3–4 s, 6 idiomas válidos ("Já podes seguir… Toca para abrir", "Rut llegó a la Jornada", "Voyage" em francês como no app). Prints: `wt-final/prints/admin-traducao/` (8; a pasta `prints/` está no `.gitignore`).

**Não testado:** a função publicada no Supabase (a ação `traduzir` foi testada pela mesma lógica chamando a API direto, não via Supabase local).

### Passo a passo do dono (junto com os passos do Admin/push abaixo, cada um com "confirma")
1. **Chave da Anthropic na função.** A `ai-assistant` já usa o secret `ANTHROPIC_API_KEY`, e os secrets do Supabase valem para todas as funções do projeto, então ele talvez já exista. Conferir só os nomes: `supabase secrets list --project-ref rwyyggtsjbwnwzsnlkgy`. Se não existir (ou se o dono quiser usar a chave `fc/anthropic/api-key` do cofre), mandar do Keychain sem aparecer na tela (rodar no Terminal):
   ```sh
   supabase secrets set --project-ref rwyyggtsjbwnwzsnlkgy --env-file <(printf 'ANTHROPIC_API_KEY=%s\n' "$(~/.local/share/kawai/bin/kawai-keys get fc/anthropic/api-key)")
   ```
   Atenção: isso troca a chave da `ai-assistant` também (mesmo nome de secret).
2. **Deploy da `push-send`** (o mesmo do passo 5 abaixo; já leva a tradução): `supabase functions deploy push-send --project-ref rwyyggtsjbwnwzsnlkgy`.
3. Merge, push e deploy do app como no passo 6 abaixo.
4. Primeiro teste: público "Só um e-mail (teste)", escrever em português, marcar Inglês, Traduzir, escolher "Versão do teste: Inglês" e enviar para o próprio iPhone.

**Decisão do dono / riscos:**
- Quem tem aparelhos em dois idiomas diferentes recebe uma notificação em cada idioma (e conta duas vezes no total). Isso segue a regra "idioma do app".
- **SQL sugerido (segurança, anterior a este trabalho):** a tabela `ai_cache` tem política de leitura e inserção para o papel público (migração `20260323220810`). As funções usam service role, então dá para fechar: `DROP POLICY "Anyone can read ai_cache" ON public.ai_cache; DROP POLICY "Service role can insert ai_cache" ON public.ai_cache;`. **Conferir antes** se o app lê o `ai_cache` direto do navegador (não achei leitura no `src/`, mas não rodei nada no banco). A tradução já se protege: chave em hash e resposta do cache conferida de novo.
- A regra "não enviar sem tradução" fica na tela; a ação `enviar` aceita qualquer texto vindo de um admin (aceitável).

---

## 2026-11-21 · Botão Admin no app + Central de mensagens (push Firebase)
Feito por **Noé** (Tecnologia), com revisão do code-reviewer. Branch **`admin-push`** (a partir do `app-novo` 0f718e7), commits `fa25aed` + `46c8a9a` (+ este registro). **Sem push, sem deploy, sem SQL remoto, sem secret, nenhuma notificação enviada a cliente.**

**O que ficou pronto**
- **Admin pela sessão:** `session_admin_email()` / `is_session_admin()` — vale quem está logado no Supabase Auth com e-mail **confirmado** (`auth.users.email_confirmed_at`; não o `user_metadata` do JWT, que o próprio usuário edita) **e** ligado a uma linha de `admin_users` pelo `user_id`. `verify_admin` aceita a sessão (e-mail vazio ou o da sessão), então todas as RPCs `admin_*` e a geração da Jornada (`ai-assistant`) funcionam sem senha. O login antigo do painel (e-mail + senha) continua igual. Trocar a senha do painel continua exigindo a senha atual.
- **Botão "Admin"** só para admin: faixa no menu do celular (MenuSheet) e ícone no Dock. Leva direto a `/fc-control-panel` (sem senha na sessão); o painel tem **"Voltar ao app"** no topo, na lateral e no login. Nenhum e-mail fixo no front.
- **Notificações (modelo da Fome Livre):** convite "Ative as notificações" ("Agora não" esconde por 3 aberturas, no máximo 6 vezes), sininho no cabeçalho, passo a passo do iPhone (instalar na Tela de Início antes), aviso de bloqueado, textos nos 7 idiomas. Sair da conta desliga o aparelho.
- **Painel → aba Notificações:** título (60), mensagem (180), link do app, público (só um e-mail de teste / todos com acesso / por plano: Brasil, Internacional, com idiomas, lista antiga, vencidos) + filtro de idioma, prévia iPhone e Android, contagem "vai para N pessoas", confirmação "Tem certeza? Vai para N pessoas", histórico (chegaram, falhas, removidos, toques).
- **Banco** (`supabase/migrations/20261121010000_admin_sessao_e_push.sql`, só aditiva e idempotente): `admin_users.user_id`, `push_inscricoes`, `push_envios` com RLS (só o admin da sessão lê; escrita só por RPC ou service_role), RPCs `push_inscrever`, `push_desligar`, `push_marcar_aberto`.
- **Função `push-send`** (FCM HTTP v1, JWT RS256 com WebCrypto, 25 em paralelo, tokens mortos apagados, confirmação conferida no servidor, chave de idempotência, mesma mensagem para o mesmo público bloqueada por 1 min). `verify_jwt = false` no `config.toml` (a própria função confere o admin).
- **PWA:** o `sw.js` do vite-plugin-pwa só ganhou `importScripts("/push-sw.js")`; cache e atualização automática iguais. O SDK do Firebase vem num pedaço separado (~17 KB gzip), baixado só ao ativar.
- **Config web do Firebase:** o dono deixou `firebase-ferramentas-do-cristao.json` na raiz do `wt-final` (projeto `ferramentas-do-cristao`, com a VAPID pública). É público, mas a trava de segredos não deixou entrar no git: o arquivo está no `.gitignore` e o build lê ele (`import.meta.glob` em `src/lib/firebase-config.ts`). **Atenção:** build feito sem esse arquivo sai sem notificações (convite e sininho escondidos), sem quebrar nada.

**Qualidade:** `npm test` **299/299** (eram 270; +15 do SQL rodado num Postgres em memória/PGlite, +14 da função). `npm run build` ok. `tsc` só com os 10 erros antigos. `deno check` da `push-send` e da `ai-assistant` ok. Chrome (`scripts/teste-admin-push.mjs`, Supabase todo simulado): **20 conferências** em 390×844 (Android e iPhone) e 1440×900 — convite, sininho, Admin no menu/Dock só para admin, painel direto pela sessão, Voltar ao app, prévia, contagem, confirmação, histórico, login antigo, **push entregue ao service worker real vira notificação**. Com `TOKEN_REAL=1`: **token real do Firebase `ferramentas-do-cristao` gerado** (22 conferências; 1 rodada em 6 passou do limite de espera no perfil novo do Chrome, depois a espera foi aumentada). Prints: `direcoes-identidade/prints/admin-push/` (10).

**Não testado:** o trecho Google → aparelho (depende da conta de serviço) e o SQL no banco real.

**Riscos que ficam (decisão do dono):**
- Produção está no login **modo "email"** (sem sessão). Nesse modo: (1) o botão Admin só aparece no aparelho depois de entrar no painel uma vez com e-mail + senha; (2) a inscrição no push confia no e-mail digitado — alguém poderia inscrever um aparelho no e-mail de outra pessoa e receber os testes "só para esse e-mail" (não consegue apagar os aparelhos dela). Conserto definitivo: ligar login por senha ou link mágico (item 6 de 19/11).
- Toques ("aberto") são métrica aproximada: dá para inflar chamando a função.
- Revisão também apontou: se o envio passar do tempo limite da função (público muito grande), o histórico mostra "Interrompido".

### Passo a passo do dono (nesta ordem, cada um com "confirma")
1. **SQL** — Supabase FC-Bilingue (`rwyyggtsjbwnwzsnlkgy`) → SQL Editor → colar `supabase/migrations/20261121010000_admin_sessao_e_push.sql` → Run.
2. **E-mail admin** (pendente: `ferramentasdocristaoo@gmail.com` ou outro). Para acrescentar outro, no SQL Editor:
   ```sql
   INSERT INTO public.admin_users (email, password_hash)
   VALUES ('EMAIL-DO-DONO', extensions.crypt(gen_random_uuid()::text, extensions.gen_salt('bf')))
   ON CONFLICT (email) DO NOTHING;
   ```
3. **Ligar a conta ao admin** — só depois de o dono entrar no app com login por senha/link mágico e confirmar o e-mail (a conta precisa existir em Authentication → Users; confira que é a sua):
   ```sql
   UPDATE public.admin_users
   SET user_id = (SELECT id FROM auth.users WHERE lower(email) = 'EMAIL-DO-DONO' AND email_confirmed_at IS NOT NULL)
   WHERE email = 'EMAIL-DO-DONO';
   ```
   Recomendado: Authentication → Sign In / Providers → desligar **"Allow new users to sign up"** (clientes entram pela compra), a menos que o login dos clientes precise do cadastro aberto.
4. **Conta de serviço (SECRETA)** — Firebase → projeto `ferramentas-do-cristao` → ⚙️ Configurações do projeto → **Contas de serviço** → Firebase Admin SDK → **Gerar nova chave privada** (baixa um `.json`). Guardar no Keychain (serviço "Firebase admin (service account)", conta `ferramentas-do-cristao`, valor em base64, como na Fome Livre: ver `Area-Membros-push/PUBLICAR-PUSH.md`), apagar o arquivo baixado e mandar do Keychain direto para o secret **`FCM_SERVICE_ACCOUNT`** da função (`supabase secrets set --project-ref rwyyggtsjbwnwzsnlkgy FCM_SERVICE_ACCOUNT=…` lendo do Keychain, sem colar na tela). O config web e a VAPID pública **já estão** no JSON da raiz; se mudar, baixar de novo em Configurações → Geral → app da Web e Cloud Messaging → Certificados de push da Web.
5. **Deploy das funções:** `supabase functions deploy push-send --project-ref rwyyggtsjbwnwzsnlkgy` e `supabase functions deploy ai-assistant --project-ref rwyyggtsjbwnwzsnlkgy`.
6. **Merge** `admin-push` → `app-novo` (`git merge --ff-only admin-push`), push e deploy do app (Pages `app-fc-bilingue`), com o build **nesta máquina** (precisa do JSON do Firebase).
7. **Conferir sem incomodar clientes:** painel → Notificações mostra **"Firebase pronto · ferramentas-do-cristao"**; no iPhone do dono, instalar o app na Tela de Início → abrir pelo ícone → Ativar → Permitir; no painel, público **"Só um e-mail (teste)"** → Enviar teste → conferir se chega e se o toque abre o link. **Não usar "Todos" nem plano** até o dono decidir a primeira mensagem.

**Voltar atrás:** tirar o secret `FCM_SERVICE_ACCOUNT` desliga os envios; as tabelas novas podem ficar. Notificação enviada não tem volta.

---

## 2026-11-20 · Jornada: Levítico, Deuteronômio, Juízes e Rute interativos
Feito por **Noé** (Tecnologia), com 4 ajudantes (um por livro) e revisão do code-reviewer. **Sem push, sem deploy, sem SQL.** 7 commits locais no `app-novo` (2a0718b..85a6b9b), em cima de 0d08bb4 (produção).

**Pronto (mesmo padrão de Gênesis/Êxodo/Números/Josué):** mapa com paradas, quiz por movimento, família, linha do tempo, capítulos com título e descrição próprios, 3 princípios com referência, nos 6 idiomas do conteúdo, tudo `pendente-revisao-humana`.
- `2a0718b` **Levítico**: 26 paradas, todas no Sinai ou só de texto (o livro não sai do Sinai), família de Arão (Lv 10), gravura *The Scapegoat* (Holman Hunt, 1854–56, PD).
- `0d1025f` **Deuteronômio**: 28 paradas (Moabe; lembranças de Horebe, Cades, Hesbom, Edrei; Gerizim/Ebal; Nebo), 3 lugares novos, gravura Schnorr 063 (Moisés impõe as mãos sobre Josué).
- `a2e421a` **Juízes**: 30 paradas (Bezeque a Siló), 19 lugares e 22 pessoas novos, gravuras Schnorr 076 (os 300 de Gideão), 078 (filha de Jefté), 082 (Sansão no templo).
- `547b814` **Rute**: 13 paradas (Moabe, Belém, campo, eira, porta), genealogia Rt 4:18-22 (Perez a Davi), gravuras Schnorr 084 e 085.
- `ac84da4` Cabeçalho do movimento: personagens vêm das paradas do próprio movimento (antes Juízes · Sansão listava Débora, Gideão, Jefté). Vale para todos os interativos menos Gênesis.
- `85a6b9b` 10 achados da revisão (referências, Otniel, Dt 27, Jabim de Jz 4 ≠ Js 11, data do fim dos Juízes etc.).
- Gravuras: licença conferida na API do Commons ("Public domain"), nenhuma representa Deus (ficaram de fora a Schnorr 064, Deus abraçando Moisés, e a 075, Anjo do Senhor com Gideão). Aparecem sozinhas na página **Fontes e licenças** (`journeyPublicDomainFigures`).
- Lugares: coordenadas do OpenBible.info (CC BY 4.0), primeira identificação, com `openBibleId` e grau de certeza.
- Teste do pt-BR corrigido: o `\b` do JS não entende acentos ("Moisés" casava com "és").

**Qualidade:** `npm test` **270/270** (eram 238), `npm run build` ok, `tsc` só com os 10 erros antigos. Chrome headless (390 px, pt-BR): os 4 livros abrem sem erro de página, gravuras carregam, Fontes lista as 7 novas.

**Atenção (pt-BR):** a Jornada não tem chave `pt-BR` própria; o pt-BR lê o `pt-PT`. Nos 4 livros novos o texto da chave `pt-PT` foi escrito na **norma brasileira** (e o título virou "Deuteronômio"), então quem usa pt-PT lê português do Brasil nesses livros. Se o dono quiser os dois separados, é preciso criar `pt-BR` em `JourneyLanguage` (refatoração maior).

**Para a revisão humana:** textos e quizzes dos 4 livros; citações são paráfrases próximas da Almeida, não texto literal; a gravura de Hunt é colorida (as outras são xilogravuras P&B); lugares debatidos (Bete-Peor, Bezeque, Boquim, Ofra, Mispa de Gileade, Aroer, Leí); numeração de Dt 29 e Lv 6 muda nas Bíblias alemã/italiana; datas são da cronologia tradicional (aproximadas).

**Falta construir (próximos, mesma ordem):** 1–2 Samuel, 1–2 Reis, 1–2 Crônicas…; **Atos** (prioridade alta) e Evangelhos precisam antes de um **segundo mapa-base** mais largo (Roma/Grécia ficam fora do atual, long. 28,5–49,5) e de o `JourneyMap` escolher o mapa por livro (`scripts/journey-map/build_base_map.py`).

**Depende do dono:** os mesmos itens de 19/11 abaixo (push + deploy, SQL dos planos etc.) — nada novo aqui exige SQL ou segredo.

---

## 2026-11-19 · App funcionando de ponta a ponta (pt-BR) — teste real no navegador e correções
Feito por **Noé** (Tecnologia), com 2 ajudantes na Jornada e revisão do code-reviewer. Pedido do dono: "trabalhe pesado no app do Ferramentas do Cristão e faça ele funcionar". **Sem push, sem deploy, sem SQL, sem secrets.** 15 commits locais no `app-novo` (e99b6aa..c542b84).

**Como testei:** `vite` local na porta 3177 + Chrome headless (Playwright), conta `ferramentasdocristaoo@gmail.com` (a `kawaisolutions@gmail.com` não está aprovada), 390×844 e 1440×900, pt-BR, IA de verdade.

**O que funcionou já no teste:** login (entrar, janela nova mantém, sair), Início, Bíblia pt-BR (16 versões, padrão ARA, livros, capítulos, ouvir em voz pt-BR, próximo capítulo), Oficina (gerou esboço em ~26 s; Copiar, TXT, PDF/impressão, salvar rascunho), Meus Esboços, Raio-X/Devocional/Nomes/Mineração (IA em 6–12 s; 2ª vez sai do cache local pt-BR em ~1,5 s, `cacheHit: true`), Voz de Deus, Púlpito, Mural (lista e formulário; **não publiquei pedido** para não sujar o mural real), Livraria (coleção e leitor com marca d'água), Jornada, Ajustes (idioma, A−/A+, tema escuro), troca de idioma, desktop com Dock.

**O que estava quebrado e foi corrigido (commits):**
- `faa6965` Hambúrguer do topo no celular abria o menu lateral antigo → agora abre a folha **MenuSheet** (mesma da aba Menu).
- `a1491ef` Bíblia: quando o capítulo falhava (ex.: **429 do bolls.life**, visto ao trocar para NVI) a tela continuava com o texto anterior sob o título novo. Agora mostra o aviso; novas tentativas em 429/5xx; cache da sessão; `bible-proxy` com Cache-Control (vale após deploy da função).
- `7c2b683` Legibilidade: 50 regras de CSS + 4 `text-xs` abaixo de 14 px → 14 px. Varredura: 0 textos < 14 px nas 14 telas.
- `81e9602` + `c6e8d2e` Contraste: livro dourado da estante 4,7→7,8:1; tokens `--gold-ink`, `--ink-2`, `--ink-3` ajustados. Varredura: 0 textos < 7:1 nos dois temas.
- `b351f3a` Login: a RPC `app_access_info` ainda não existe no banco (404 a cada abertura) → lembra por 10 min e usa `app_access_status`.
- `a247959` Raio-X pela barra do versículo abria vazio (ignorava `?ref=`) → já analisa.
- `d2ff0a2` Meus Esboços prometia "editar" e não tinha botão → **Continuar na Oficina** (substitui o mesmo item, sem duplicar).
- `a961618` X dos diálogos com 48 px de toque e rótulo traduzido.
- `2122951` "Salvar" versículo gravava mas não aparecia em lugar nenhum → seção **Versículos salvos** na Estante (abrir/remover); estante e "Continuar leitura" viraram botões (teclado/leitor de tela).
- `0ef5993` Achados da revisão: finalizado não vira rascunho ao trocar; edição em andamento não se perde; "Fechar e começar outro" no editor; "Pregar" guarda o trabalho aberto; Raio-X não repete a chamada paga ao voltar/recarregar; pedidos velhos da Bíblia são cancelados; `[]` não vai para cache.
- `891c96f` + `c542b84` **Jornada: Números e Josué interativos** (paradas no mapa, quiz, famílias, linha do tempo, capítulos com título próprio, 6 idiomas) — `pendente-revisao-humana`.

**Qualidade:** `npm test` **238/238**, `npm run build` ok, `tsc` só com os 10 erros que já existiam, varredura final sem erro de página nem requisição falhando (fora o 404 esperado da RPC).

**Levantamento da Jornada (66 livros):** com camada interativa e capítulos próprios: **Gênesis, Êxodo, Números, Josué**. Os outros 62 têm seções, mas capítulos genéricos ("Seção · N", mesma descrição) e nenhuma parada/quiz. **Atos** não cabe no mapa-base atual (long. 28,5–49,5: Roma, Atenas, Corinto, Filipos ficam fora) — precisa gerar um mapa-base mais largo (`scripts/journey-map/build_base_map.py`) antes. Próximos sugeridos no mesmo padrão: Levítico, Deuteronômio, Juízes, Rute, 1–2 Samuel.

**Depende do dono ("confirma"):**
1. **Push do `app-novo` + deploy de produção** (Pages `app-fc-bilingue`, conta FC).
2. **SQL dos planos** no SQL Editor do Supabase FC-Bilingue: `supabase/migrations/20261114010000_sku_plans_e_idiomas.sql` e depois `supabase/sql/2026-11-14-sku-plans-kawaipay.sql` com os **IDs dos 6 produtos KawaiPay** (o 404 de `app_access_info` some com isso).
3. **Deploy das funções** `purchase-webhook` (com `--no-verify-jwt`) e `bible-proxy` (Cache-Control); `ai-assistant` só se mudar algo.
4. **Cache pt-BR "sujo"**: respostas pt-BR geradas antes de 17/11 saíram em português de Portugal (ex.: Raio-X de João 3:16 com "unigénito"). Limpeza sugerida (dono roda no SQL Editor): `DELETE FROM public.ai_cache WHERE cache_key LIKE '%"lang":"pt-BR"%' AND created_at < '2026-11-17';`
5. Secrets `FC_BRASIL_URL`/`FC_BRASIL_SERVICE_KEY` para o cache compartilhado com o FC Brasil (hoje tudo sai do cache local, `cacheSource: "local"`).
6. **Login dos clientes** (hoje modo "email"; senha ou link mágico) e e-mail de teste aprovado para o dono (`kawaisolutions@gmail.com` não entra).
7. Revisão humana dos textos de Números e Josué (e dos de Gênesis/Êxodo).
8. **bolls.life limita pedidos (429)**: a produção usa a `bible-proxy` do Supabase; o Worker `fc-content` (cache na borda) resolveria de vez — decidir se liga `VITE_CONTENT_API_URL`.

**Não confirmado:** qual provedor respondeu (Anthropic ou OpenAI) — a resposta da função não informa; ver nos logs da `ai-assistant`.

---


## 2026-11-14 · Versões brasileiras da Bíblia e cache de IA compartilhado com o FC Brasil (branch local `brasil-cache`, commits 80c10b5 e cccf855)
Feito por Noé (Tecnologia). Decisão do dono por voz (14/11): um app só; o brasileiro volta ao bilíngue. Worktree `wt-brasil` criado a partir do `app-novo` (7272166); o `wt-final` do Jafé não foi tocado. **Merge no `app-novo` fica com o Jarvis.** Sem push, sem deploy, sem `supabase db push`, nenhum segredo em arquivo.

**1 · Bíblia em pt-BR (80c10b5)**
- `src/data/bible-versions.ts`: chave `pt-BR` com as 12 versões do FC Brasil (`fc-sermon/src/pages/BibliaPage.tsx`): ACF11, ARA, ARC09, ALM21, KJA, NAA, NBV07, NTLH, NVIPT, NVT, TB10, VFL. Padrão pt-BR = **ARA**. Mesma fonte bolls.life pelo Worker `fc-bilingue-content` (`/v1/bible`), sem mudança no Worker. As 12 conferidas na bolls.life (Gn 1 → 31 versículos cada). O pedido citava 8; copiei a lista completa de lá (as outras 4 também respondem) — se o dono quiser só as 8, é cortar 4 linhas.
- `normalizeBibleLanguage`: `pt-BR`/`pt-br`/`pt_BR` → `pt-BR`; `pt` sem região e os outros lusófonos continuam em `pt-PT` (OL). Página da Bíblia, Dock e versículo do dia usam esse normalizador.
- `src/lib/daily-verse.ts`: `dailyVerseVersion()` = `DEFAULT_VERSION_BY_LANG[normalizeBibleLanguage(lang)]` (pt-BR → ARA, pt-PT → OL, en → KJV…), fonte única com a página da Bíblia.
- Conferido e **não alterado**: `src/features/bible-journey/editorial-queue.ts` (`BIBLE_SOURCE_BY_LANGUAGE` é por `JourneyLanguage`, que não tem pt-BR — a Jornada em pt-BR continua em reserva no pt-PT, como decidido em 14/11 no pt-BR do Tércio); `library.ts` e `branding.ts` idem.
- Testes: `pt-br-locale.test.ts` (expectativa pt-BR → pt-PT na Bíblia virou pt-BR → pt-BR, com comentário) e novo `bible-versions-pt-br.test.ts` (7).

**2 · Cache de IA compartilhado (cccf855)**
- **Chave de cache (documentada no cabeçalho de `supabase/functions/ai-assistant/shared-cache.ts`):** os dois projetos têm a mesma tabela `ai_cache(action, cache_key, result, expires_at, created_at)`, UNIQUE (action, cache_key), TTL 30 dias (migrations 20260323220810 + 20260409153627, iguais nos dois). FC Brasil: `cache_key = JSON.stringify(payload, Object.keys(payload).sort())`, payload **sem idioma** (ex.: `{"referencia":"João 3:16"}`). Bilíngue: o hook `use-ai.ts` acrescenta `lang`, logo a chave local é `{"lang":"pt-BR","referencia":"João 3:16"}`. **Unificação (só do lado do bilíngue):** em pt-BR, a chave do Brasil = payload **sem `lang`**, idêntica à de lá. Payloads das 5 ações conferidos campo a campo nos dois apps (iguais, inclusive `tempo: "N minutos"` e `tipo` ∈ Expositivo/Temático/Textual em pt-BR).
- Fluxo em pt-BR (ações `gerar-esboco`, `raio-x`, `devocional`, `garimpo`, `nomes`): lê primeiro o `ai_cache` do FC-BRASIL (limite 4 s), depois o local; gera; grava **nos dois** (upsert). Erro/demora no Brasil só vai para o log e cai no local — nunca derruba a resposta. `jornada-capitulo` (só do bilíngue) e os outros 6 idiomas: cache local, como antes. Resposta ganhou `cacheSource` ("fc-brasil" | "local"); o front ignora.
- Conexão: `createClient(FC_BRASIL_URL, FC_BRASIL_SERVICE_KEY)` lidos de `Deno.env` — **secrets da função**, nada no código. Sem os dois secrets a função avisa no log e segue só com o cache local.
- Testes: `ai-cache-shared.test.ts` (17: chave igual à fórmula do FC Brasil para os 5 payloads, ordem das chaves, pt-BR em 3 grafias, reserva em erro/timeout/ausência, gravação parcial). `deno check` da função ok.

**Qualidade:** suíte **175/175** (151 + 7 + 17), `npm run build` ok, ESLint dos arquivos alterados limpo (restam só os preexistentes: 2 na `BibliaPage.tsx` e 4 `any` na `index.ts` da função), `git diff --check` limpo.

**Comandos que o dono roda (depois do merge no `app-novo`, na pasta do projeto, com o token do Supabase do Keychain `supabase-fc-bilingue` no padrão de `Kawai-Jarvis/memoria/deploy-cloudflare.md`):**
```sh
# 1) secrets da função — a service_role do FC-BRASIL está em Supabase → projeto FC-BRASIL → Project Settings → API (colar no terminal, nunca em arquivo)
supabase secrets set --project-ref rwyyggtsjbwnwzsnlkgy \
  FC_BRASIL_URL="https://vnqhgogqoexvfvecnoav.supabase.co" \
  FC_BRASIL_SERVICE_KEY="<COLE_AQUI_A_SERVICE_ROLE_DO_FC_BRASIL>"
# 2) deploy da função (leva junto o pt-BR na IA, pendente desde o pt-BR do Tércio; verify_jwt=false já está no config.toml)
supabase functions deploy ai-assistant --project-ref rwyyggtsjbwnwzsnlkgy
```
Conferência depois do deploy: um Raio-X em pt-BR de uma referência já pesquisada no FC Brasil deve voltar com `cacheHit: true, cacheSource: "fc-brasil"` (nos logs da função: "Cache HIT (fc-brasil)").

**Decisões pendentes do dono**
1. **TTL de 30 dias:** as duas funções só servem linhas com `expires_at` no futuro; das ~27 mil respostas do Brasil, só as geradas nos últimos 30 dias (ou regeneradas) saem do cache. Para a ideia "rodar só do cache sem custo de IA", escolher: (a) tirar o filtro de `expires_at` na leitura do Brasil (1 linha em `index.ts`, `supabaseCacheStore.read`) ou (b) SQL no FC-BRASIL estendendo `expires_at` (ex.: `UPDATE public.ai_cache SET expires_at = now() + interval '10 years';`) — rodado pelo dono no SQL Editor, nunca `db push`.
2. **Chave usada:** `service_role` do FC-BRASIL dentro da função do bilíngue = acesso total ao banco do Brasil a partir do bilíngue. A `anon` não serve sem uma policy de UPDATE em `ai_cache` (o upsert precisa). Mantido como pedido; alternativa é criar um papel só para `ai_cache`.
3. Lista de versões: 12 (completa do FC Brasil) ou só as 8 citadas.
4. **Aviso de merge:** o `wt-final` do Jafé tem `src/pages/BibliaPage.tsx` e `src/test/biblia-estante-leitor.test.tsx` modificados sem commit; minha mudança na `BibliaPage.tsx` é 1 comentário (l. 136) e um `useEffect` de 7 linhas (versão volta ao padrão do idioma se a atual não existir na lista nova, achado da revisão). A `index.ts` da função não foi tocada pelo Jafé (ele mexeu em `purchase-webhook`).

**Ideia futura registrada (não implementar agora):** ligação de bancos mais ampla entre bilíngue e FC Brasil; o FC Brasil continua rodando para os clientes vitalícios e, com o cache grande, pode rodar só do cache sem custo de IA.

---

## 2026-11-14 · Acesso por plano: validade, webhook KawaiPay e trava de idiomas (branch local `app-novo`)
Feito por Jafé (Tecnologia, chefe Noé). Pedido do dono: deixar o FC pronto para vender amanhã pelo checkout KawaiPay. **Sem push, sem deploy, sem SQL aplicado**: tudo em commit local + comandos abaixo para o dono rodar.

**O que ficou pronto no código**
- `supabase/migrations/20261114010000_sku_plans_e_idiomas.sql` (idempotente): garante `sku_plans` (+ coluna nova `unlocks_languages`, `months >= 0`), `approved_emails.idiomas_liberados` e `updated_at`, e cria a RPC `app_access_info(email)` → `{status, plan, expires_at, idiomas_liberados}`. `app_access_status` (usada pelo Worker fc-content) não mudou.
- `supabase/sql/2026-11-14-sku-plans-kawaipay.sql`: as 6 linhas do mapa de planos com placeholders `<ID_PRODUTO_KAWAIPAY_MENSAL|_3M|_6M|_12M|_ADICIONAL_IDIOMAS|_INTERNACIONAL_MENSAL>` → `br_mensal/br_3m/br_6m/br_12m` (1/3/6/12 meses), `adicional_idiomas` (0 meses, `unlocks_languages`), `intl_mensal` (1 mês, `unlocks_languages`). O webhook compara a coluna `sku` com `product_sku` **e** `product_id` do evento: pode colar qualquer um dos dois.
- `supabase/functions/purchase-webhook/` reescrita (`parse.ts` puro + `index.ts`): lê o formato real da KawaiPay (`events[0].event_key/event_name`, `data.customer_email`, `data.product_id/product_sku`, `order_bumps[]` e `upsells[]` no topo). `compra_aprovada` e `assinatura_renovada` liberam; `reembolso`/`chargeback` → `bloqueado = true` (se só o SKU do adicional foi reembolsado, tira só `idiomas_liberados`); o resto (`compra_recusada`, `pix_gerado`, `carrinho_abandonado`, `assinatura_cancelada`…) responde `200 ignored`. **Nunca 404.** Renovação estende a partir do maior entre hoje e a validade atual. Order bump do adicional de idiomas liga `idiomas_liberados` sem mexer na validade; bump sozinho sem plano cria a linha já vencida (não dá acesso). **SKU desconhecido não libera nada** (a mesma loja vende os e-books da Livraria) e responde `200 ignored` com aviso no log. Compra nova desbloqueia quem estava bloqueado por reembolso antigo. Formatos antigos (Hotmart/Kiwify/campo direto) continuam aceitos.
- Login (`src/hooks/use-auth.tsx`): confere pela RPC nova → `app_access_status` → tabela; **vencido ou bloqueado cai na tela `AccessDeniedPage`** (7 idiomas: título simpático, botão "Renovar assinatura"/"Assinar de novo" → `RENEW_URL`, "Entrar com outro e-mail"). No modo e-mail, quem já estava logado é conferido de novo ao abrir o app (antes ficava para sempre). Sem rede, quem já estava dentro continua dentro; quem está entrando vê `login.errorUnavailable`.
- Trava de idiomas (`src/i18n/app-languages.ts`, ponto único `idiomasLiberados()`): plano `br_*` sem adicional → só pt-BR; adicional ou `intl_*` → os 7; **sem plano conhecido (lista antiga de e-mails, `plan` null/"manual") → os 7, como antes**. Plano gravado no aparelho (`fc-sermon-plano`) e reativo (`usePlanoAtual`). Se o idioma em uso ficar fora do plano no login, troca para o primeiro liberado. Bandeiras fora do plano: apagadas com cadeado, ao tocar abre o aviso "Idiomas adicionais · Ative na sua assinatura para usar X" com link "Ativar idiomas" → `UPGRADE_IDIOMAS_URL`. Dock (Ajustes), seletor do login e lista vertical: opção desabilitada com "· Idiomas adicionais". Folha do celular e menu usam o mesmo `LanguageFlags`.
- URLs placeholder em `src/lib/planos.ts`: `https://ferramentasdocristao.com/br` (renovar) e `…/br#idiomas` (adicional). **Confirmar com o dono.**
- Testes: suíte **183/183** (151 + 32 novos: `purchase-webhook-parse.test.ts` com payload KawaiPay de exemplo, bumps, renovação, validade dia 31; `planos-idiomas.test.tsx` com trava, bandeiras com cadeado/aviso, tela de vencido/bloqueado, re-conferência no modo e-mail, sem rede). `npm run build` ok. ESLint dos arquivos alterados: 0 erros (2 avisos preexistentes de fast-refresh em use-auth). `deno check` do webhook ok. `git diff --check` limpo. `tsc`: os 10 erros são todos preexistentes em arquivos não tocados.

**O dono precisa rodar/decidir (nesta ordem)**
1. **IDs dos 6 produtos na KawaiPay** (mensal, 3M, 6M, 12M, adicional de idiomas, internacional mensal) → trocar os placeholders em `supabase/sql/2026-11-14-sku-plans-kawaipay.sql`.
2. **SQL** no SQL Editor do Supabase `rwyyggtsjbwnwzsnlkgy` (não usar `supabase db push`): primeiro `supabase/migrations/20261114010000_sku_plans_e_idiomas.sql`, depois o arquivo do item 1. Conferir: `SELECT sku, plan_name, months, unlocks_languages FROM sku_plans;`
3. **Deploy das 2 funções** (padrão do bloco FC de `memoria/deploy-cloudflare.md`, rodar dentro de `wt-final/`; o token sai do Keychain, não digitar):
   ```sh
   cd "$HOME/Documents/Projetos-Kawai-Solutions/App-Sermon - Bilingue/wt-final"
   SUPABASE_ACCESS_TOKEN="$(security find-generic-password -s supabase-fc-bilingue -a SUPABASE_ACCESS_TOKEN -w)" supabase functions deploy ai-assistant --project-ref rwyyggtsjbwnwzsnlkgy
   SUPABASE_ACCESS_TOKEN="$(security find-generic-password -s supabase-fc-bilingue -a SUPABASE_ACCESS_TOKEN -w)" supabase functions deploy purchase-webhook --project-ref rwyyggtsjbwnwzsnlkgy --no-verify-jwt
   ```
4. **Webhook na KawaiPay** (painel → Webhooks, ou `kawaipay_criar_webhook` com confirmação): URL `https://rwyyggtsjbwnwzsnlkgy.supabase.co/functions/v1/purchase-webhook`, eventos **Compra aprovada, Assinatura renovada, Reembolso, Chargeback** (os outros são ignorados sem erro). Depois de uma compra de teste, conferir em `approved_emails` o `expires_at` e `idiomas_liberados`.
5. **Confirmar as URLs** de renovar/adicional em `src/lib/planos.ts` (hoje `ferramentasdocristao.com/br`, página que o Aoliabe está fazendo).
6. **Publicar o app** ("confirma" → push do `app-novo` + deploy de produção), que leva junto o pt-BR e a correção da Bíblia.
7. Decidir: e-mails antigos sem plano continuam com os 7 idiomas (comportamento atual); se quiser travar também, basta gravar `plan = 'br_mensal'` neles. Conferir se a KawaiPay manda algum cabeçalho secreto no webhook para validar (hoje a função aceita qualquer origem, como antes).

## 2026-11-14 · Português do Brasil (pt-BR) no app (branch local `app-novo`)
Feito por Tércio (Copy e Conteúdo). Pedido do dono por voz (14/11): "colocar agora o português brasileiro". Quem acessa do Brasil caía no português de Portugal.
- **Locale novo** `src/i18n/locales/pt-BR/translation.json`: tradução de verdade a partir do pt-PT (513 chaves, mesmas chaves e placeholders): "você", compartilhar, salvar, excluir, tela, aplicativo, aparelho, e-mail, senha, "Gerando…" em vez de "A gerar…", nomes brasileiros dos 66 livros (Gênesis, Deuteronômio, Jó, Oseias, Obadias, Filemom…). Revisão final pelo `copy-master` (Joanna Wiebe + Evaldo Albuquerque): 5 ajustes de tom.
- **Idioma ligado**: `i18n/index.ts` (resource, `supportedLngs`, `fallbackLng: { 'pt-BR': ['pt-PT','en'] }`), `geo-language.ts` (BR → pt-BR; PT/AO/MZ/CV/GW/ST/TL/MO → pt-PT; `normalize`: pt-BR → pt-BR, pt sem região → pt-PT), `app-languages.ts` (opção `BR · Português (Brasil)`; a de Portugal virou "Português (Portugal)"; `matchAppLanguage('pt')` continua pt-PT; comentário da trava `idiomasLiberados()` atualizado para a decisão de 13/11, ainda sem trava), `Flag.tsx` (bandeira do Brasil em SVG). Seletor do topo, folha do celular (agora 4 colunas: 4 + 3), Dock, Ajustes e menu usam a mesma lista: 7 idiomas.
- **Conteúdo editorial em reserva (fallback) no pt-PT** — nada fica vazio nem em inglês: Jornada (`normalizeJourneyLanguage`), Bíblia (`normalizeBibleLanguage` → versões de pt-PT), Livraria (`libraryLanguage`), logo (`appLogo`), versículo do dia, textos do i18n. Leitura em voz alta da Bíblia usa voz pt-BR. IA: `supabase/functions/ai-assistant` ganhou `"pt-BR": "Brazilian Portuguese (Brazil)"` no código, **mas a função não foi reimplantada**: até lá a IA responde em português de Portugal para quem usa pt-BR (reserva).
- **Versão da Bíblia**: pt-BR usa as mesmas de pt-PT (padrão **OL – O Livro, português europeu**; NVI-PT). Versão brasileira (ex.: Almeida 1911 em domínio público, como no Instagram) é pendência do dono.
- **Bug anterior corrigido (produção!)**: `BibliaPage.tsx` chamava `fetchBibleChapter(bookId, chapter, version)` com argumentos soltos; a função recebe um objeto. Veio no commit 38800f6 (quatro frentes) e está na produção promovida hoje (cfb7810): a leitura da Bíblia dava "Não foi possível carregar o capítulo" em **todos** os idiomas. Corrigido para `fetchBibleChapter({ version, bookId, chapter })`.
- CSS: `:lang(pt-BR)` com hífen automático nos atalhos da Início ("Púlpito Comparti-lhado") e nas capas da estante ("Deuteronô-mio"), em vez de partir a palavra.
- Testes: `src/test/pt-br-locale.test.ts` (6: mesmas chaves do pt-PT, placeholders, varredura de lusitanismos, nomes dos livros, fallback pt-PT antes do inglês, normalizadores); testes de geo, bandeiras, Dock e menu atualizados para 7. Suíte **151/151**, build ok, ESLint dos arquivos alterados só com os 2 avisos preexistentes da BibliaPage (`any` e dependência do useMemo), `git diff --check` limpo.
- Prints em pt-BR (390×844 e 1440×900; Início, seletor aberto, Oficina, Bíblia estante e leitura): `../direcoes-identidade/prints/app-novo-pt-br/`. Prévia local com login em modo e-mail e um proxy local para o Worker de conteúdo (ele só aceita os domínios de produção).
- **Fora do escopo, anotado:** Oficina Trilha, Estante e Jornada Trilha (commit 38800f6) têm textos fixos em português fora do i18n ("Trazer das outras etapas", "Montar o esboço", "Duração (minutos)", "Estante (66 Livros)", "Procurar na estante…", "Continuar Leitura", "N cap", nomes dos grupos) — aparecem em português para quem usa EN/ES/FR/IT/DE. Precisa de chaves nos 7 idiomas.

**Aguarda o dono:** "confirma" para publicar (push + deploy de produção, que também leva a correção da Bíblia); reimplantar a função `ai-assistant` no Supabase; escolher a versão brasileira da Bíblia; decidir se o pt-BR entra na trava de planos. Sem push nem deploy.

## 2026-11-13 · Web em largura total concluída (branch local `app-novo`)
Continuação do pedido do dono após a execução do GM parar por limite de quota: todas as ferramentas e funções devem aproveitar a largura útil da tela no computador.
- Removidos os tetos de largura desktop dos layouts compartilhados, Início, Oficina, Bíblia, Jornada (lista, livro, capítulo e fontes) e painel administrativo.
- Mantida a medida de leitura dos textos corridos; o leitor de livros não foi esticado.
- Corrigidas duas regras que se anulavam pela ordem do CSS (altura do mapa da Jornada e tamanho/entrelinha dos versículos).
- Estante passou a usar colunas automáticas com largura mínima de 140 px e quebra segura para nomes longos.
- Autoverificação: Chrome em 1280, 1440, 1536 e 2560 px; suíte 144/144; build Vite; ESLint dos arquivos TS/JS alterados; `git diff --check`.
- O lint completo ainda acusa 24 erros e 16 avisos preexistentes, fora dos arquivos alterados. Sem commit, push ou deploy.

## 2026-11-13 · Quatro Frentes Concluídas: Oficina, Leitura da Bíblia, Estante 66 Livros e Jornada Trilha (branch local `app-novo`)
Feito por Aoliabe (Criação/UI). Pedido do dono: executar todas as quatro frentes do aplicativo novo.
- **Frente 1 · Oficina Trilha arredondada** (`OficinaPage.tsx` + `OficinaTrilha.css`):
  - Faixa das 3 etapas arredondada (Preparação ativa), bloco "Trazer das outras etapas" com dados reais, segmentos pílula de duração (15/30/45/60 min) e tipo de esboço, botão "Montar o esboço →".
- **Frente 2 · Leitura da Bíblia (Direção A)** (`BibliaPage.tsx` + `BibliaDesign.css`):
  - Título centralizado serifado, versículos com números dourados, toque no versículo abre barra flutuante arredondada (`.biblia-action-bar`) com Raio-X, Pregar (leva para Oficina), Guardar e Partilhar.
  - Pílula flutuante inferior (`‹ Ouvir Aa ›`).
- **Frente 3 · Estante dos 66 Livros (Direção C)** (`BibliaPage.tsx` + `BibliaDesign.css`):
  - Prateleiras por grupos (Pentateuco, Históricos, Poéticos, Profetas, Evangelhos, Cartas...), volumes de capa alternada com busca rápida e cartão "Continuar Leitura".
- **Frente 4 · Jornada pela Bíblia Trilha Arredondada** (`JornadaPage.tsx` + `JornadaTrilha.css`):
  - Faixa das etapas (Estudo e biblioteca ativa), mapa tracejado (Egito → Mar Vermelho → Sinai → Cades → Nebo), abas de categorias em pílula, cartão do livro e botão "Continuar", alternador para lista completa.
- **Testes & Qualidade**:
  - Novos testes: `src/test/oficina-trilha.test.tsx`, `src/test/biblia-estante-leitor.test.tsx`, `src/test/jornada-trilha.test.tsx`.
  - Suíte completa 144/144 passando, build de produção Vite 100% aprovado. Sem push nem deploy.

## 2026-11-13 · Oficina de Sermões no modelo Trilha arredondado (branch local `app-novo`, commit 2693c28)
Feito por Aoliabe (Criação/UI). Pedido do dono: Oficina de Sermões no modelo Trilha com pontas arredondadas.
- `src/pages/OficinaPage.tsx` + `OficinaTrilha.css`:
  - Cabeçalho com link voltar `‹ Oficina de Sermões`.
  - Faixa das 3 etapas arredondada com a etapa 1 (Preparação) ativa.
  - Bloco "Trazer das outras etapas" com dados reais (`fc-sermoes` / passagem da semana) e checkboxes arredondados.
  - Formulário com Tema, Passagem, Duração em segmentos pílula (15/30/45/60 min) e Tipo de esboço em segmentos.
  - Botão principal "Montar o esboço →" arredondado (16px) e com sombra suave.
  - Layout em 2 colunas no desktop (≥ 1280px) com o formulário à esquerda e "Trazer das outras etapas" à direita.
  - Toda a lógica de IA, idiomas, rascunho e exportação (PDF/TXT/Copiar) 100% mantida.
- Testes: `src/test/oficina-trilha.test.tsx` (3). Suíte 140/140 passando, build 100% ok.
- Próximas frentes da sequência: Leitura da Bíblia (direção A), Estante dos 66 livros (direção C) e Jornada Trilha. Sem push nem deploy.

## 2026-11-13 · Web em tela inteira, Início em painel e A−/A+ no topo (branch local `app-novo`, commit 34ba57d)
Feito por Aoliabe (Criação/UI). Pedido do dono: letra à vista no computador; usar a tela toda; Início cabendo numa tela.
- `src/components/FontSizeStepper.tsx` + `.css`, no `DashboardLayout.tsx` ao lado do tema (≥ 768 px): `A−` · sigla atual · `A+`, 44 px, aria-label nos 6 idiomas (`fontSize.decrease/increase/current`). Mesma persistência do "Aa" (celular) e dos Ajustes do Dock; lista única `FONT_SIZE_OPTIONS` em `use-font-size.tsx`.
- Layout: `h-dvh` e o `<main>` (relative) é quem rola: cabeçalho fixo à vista, `sticky` das páginas funciona.
- Desktop ≥ 1280 px (`src/styles/editorial.css`): até 1760 px, margem 48 px. `PageShell width="tool"` = pedido à esquerda (fixo) | resposta à direita (texto ≤ 46 rem): Raio-X, Nomes, Mineração, Devocional, Mural, Bíblia. Esboços, Púlpito e Livraria em 2 colunas. **Jornada, Oficina e Voz de Deus não mudaram.**
- Início (`Index.tsx` + `HomeTrilha.css`): painel de uma tela em 1440×900 e 1920×1080 (faixa das etapas 64 px; semana como faixa; etapa atual à esquerda; outras compactas ao lado; Versículo + Jornada à direita). Corpo 17 px, nada < 14 px.
- Teste `src/test/font-size-stepper.test.tsx` (4). Suíte 137/137, build ok, tipos no baseline. Prints: `../direcoes-identidade/prints/app-novo-desktop/`.

**Aguarda o dono:** aprovar o painel da Início e a regra de largura; decidir Jornada (novo modelo) e se a Oficina vai para duas colunas. Sem push nem deploy.

## 2026-11-13 · Menu do celular em cartõezinhos (branch local `app-novo`, commit 53846c0)
Feito por Aoliabe (Criação/UI). Pedido do dono: ao tocar em Menu na barra de baixo, folha arredondada no modelo do mockup "direção A", com cartões — mas com ícone em vez da letra inicial, e o nome inteiro sem quebrar no meio.
- `src/components/MenuSheet.tsx` + `MenuSheet.css` (novos), ligados em `BottomNav.tsx` (a aba Menu abre a folha em vez do menu lateral). Folha com vaul: arrasta para baixo, X, toque fora e Escape fecham; role=dialog, foco preso, aria-labels.
- Topo: avatar com iniciais (nome derivado do e-mail, ex. joao.pereira → "Joao Pereira"), "Idioma · Aa Tamanho", botão Sair, X.
- Grupos Preparação / Estudo e biblioteca / Vida e comunidade (mesmas etapas da Início), cartões em grade de 3 (cantos 18 px, borda suave): ícone do Dock num quadradinho azul-noite com traço dourado (Oficina com a cruz), nome 15 px semibold, `hyphens: none; overflow-wrap: normal`, até 2 linhas. A folha mede os nomes e passa sozinha para 2 colunas quando algum não cabe: PT e IT ficam em 3; DE, FR, ES e EN vão a 2. Página atual com anel dourado + "Página atual" para leitor de ecrã.
- Ajustes compactos no fim: bandeiras (`LanguageFlags`), tamanho do texto (`FontSizeSelector`), aparência, instalar (`InstallButton`) e e-mail — componentes existentes sem editar.
- Só chaves de tradução já existentes (nada novo nos 6 idiomas). Teste `src/test/menu-sheet.test.tsx` (5). Suíte 137/137, build ok, sem erro de tipo novo (9 pré-existentes).
- Prints 390×844 claro/escuro em PT, DE (e claro em EN/ES/FR/IT) com a medição "nenhum nome estoura": `../direcoes-identidade/prints/app-novo-menu-cards/`.

**Aguarda o dono:** aprovar a folha. **Pendência técnica:** o hambúrguer no canto superior esquerdo do celular (`DashboardLayout.tsx`, arquivo do outro ajudante) ainda abre o menu lateral antigo; quando o dono aprovar a folha, trocar esse botão para abrir o MenuSheet (ou tirá-lo) e retirar o `AppSidebar` do celular. Sem push nem deploy.

## 2026-11-13 · Bandeiras de idioma no topo (branch local `app-novo`, commit 07581f7)
Feito por Aoliabe (Criação/UI). Pedido do dono: no meio do cabeçalho, no alto, as bandeiras dos países para trocar o idioma com um toque.
- `src/components/flags/Flag.tsx`: 6 bandeiras em SVG próprio recortado em círculo (sem emoji: Windows não mostra; sem dependência). Inglês = EUA, Espanhol = Espanha (a confirmar pelo dono).
- `src/components/LanguageFlags.tsx` + `.css`, montado no `DashboardLayout.tsx`: desktop com fileira de pílulas (bandeira 26 px + sigla 14 px, alvo 44 px, ativa com anel dourado, outras apagadas); 768–1279 px bandeira em cima e sigla embaixo; centro exato a partir de 1024 px.
- Celular: só a bandeira atual (44 × 44) no lugar do "PT ▾"; tocar abre folha 3 × 2 com as 6 (Popover). Marca não encolhe, nada estoura 390 px.
- Mesma troca e persistência do seletor dos Ajustes (`setLanguageManually`); `matchAppLanguage()` reaproveitado pelo LanguageSwitcher e pelo Dock.
- Trava futura: `idiomasLiberados()` em `src/i18n/app-languages.ts` (ponto único, comentado; hoje devolve os 6). Sem pagamento nem trava.
- Teste `src/test/language-flags.test.tsx` (4). Suíte 128/128, build ok, sem erro de tipo novo. Prints: `../direcoes-identidade/prints/app-novo-bandeiras/`.

**Aguarda o dono:** aprovar as bandeiras e confirmar EUA/Espanha. Sem push nem deploy.

## 2026-11-13 · Dock estilo Mac na versão web (branch local `app-novo`, commits 692a56f e 13c01f9)
Feito por Aoliabe (Criação/UI). Pedido do dono: na web, os ícones embaixo como o Dock do Mac, crescendo ao passar o mouse; parando em cima abre as informações e as opções.
- `src/components/Dock.tsx` + `Dock.css`; `DashboardLayout.tsx` monta o Dock em ≥ 768 px e deixa o menu lateral só no celular.
- Barra de vidro, 13 ferramentas + Ajustes, Oficina redonda com cruz dourada, separadores por grupo, pontinho na página atual; ampliação 1,6× seguindo o mouse (sem ampliação com reduced-motion/toque).
- Balão ao parar ~300 ms / foco do teclado / 1º toque no tablet: nome, uma linha e atalhos que já existem (Bíblia: testamentos e versões via `?version=`; Jornada: continuar/começar, fontes; Livraria: continuar leitura e coleções; Oficina: passagem em preparação; Esboços: últimos 3).
- Ajustes no fim do Dock: idioma, tamanho do texto, aparência, instalar, conta/sair. Cabeçalho do desktop: só marca + tema.
- Celular: rótulos da barra inferior 15 px (abas de nome comprido mais largas). Início Trilha mais larga a partir de 1280 px.
- Chaves `dock.*` nos 6 idiomas. Teste `src/test/dock.test.tsx`. Suíte 124/124, build ok, sem erro de tipo novo (9 pré-existentes na Jornada).
- Prints: `../direcoes-identidade/prints/app-novo-dock/`.

**Aguarda o dono:** aprovar o Dock. Sem push nem deploy.

## 2026-11-13 · Início no modelo Trilha, arredondada (branch local `app-novo`)
Feito por Aoliabe (Criação/UI). Só a tela de Início (`src/pages/Index.tsx` + `src/pages/HomeTrilha.css`) e textos `home.*` nos 6 idiomas.
- Faixa de etapas fixa no topo (1 Preparação · 2 Estudo e biblioteca · 3 Vida e comunidade), etapa atual destacada.
- "A tua semana": passagem da Oficina/último esboço, próximo domingo, "etapa X de 3" (estado real do aparelho; sem passagem mostra "Ainda sem passagem").
- Etapas com número grande, estado feito/agora/depois, grade de ferramentas e botão principal na etapa atual.
- Bloco de apoio em duas colunas: Versículo do dia (real) + Jornada (onde o leitor parou, ou "Começa por Génesis").
- Tudo arredondado (cartões 18–20 px, botões 12 px, chips 999 px), sombras suaves; claro e escuro.
- Prints: `../direcoes-identidade/prints/app-novo-inicio/` ("exemplo-etapa2-*" usa passagem de exemplo só no navegador de teste).

**Aguarda o dono:** aprovar a Início; depois seguir para a próxima tela. Sem push nem deploy.

## 2026-11-14 · Push e deploy da prévia feitos (Jarvis)
- `app-novo` (cfb7810) enviado para `origin/app-novo`; build do `wt-final` publicado na prévia `reforma` (deploy 92844db3). Produção e `origin/main` intactos. O build no checkout principal falha por falta de `@fontsource/cormorant-garamond` no node_modules de lá (rodar `npm install` ali se for buildar fora do wt-final).
- 2026-11-14 · Produção promovida a pedido do dono: deploy fea8380d em `main` do Pages e `origin/main` = cfb7810. Rollback pelo painel para `1663cbbd…` se precisar.

## 2026-12-02 · Banco pausado + e-mail com maiúscula (Jarvis)
- O Supabase `rwyyggtsjbwnwzsnlkgy` (FC PT e ES) estava PAUSADO por inatividade (plano grátis pausa após 7 dias sem uso): login dava "No pudimos comprobar tu acceso". Dono restaurou em 02/12 ~13h.
- Commit `supabase/migrations/20261202010000_email_sem_maiuscula.sql` (branch publicar-2111): gatilho que guarda o e-mail aprovado em minúsculo + corrige os antigos. Rodar no SQL Editor depois da restauração (copiado para o dono).
- Falta decidir: algo que mantenha o banco acordado (ex.: cron diário que faz uma leitura), para não pausar de novo.
