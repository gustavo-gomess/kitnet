# Kitnets e Boxes

App para alugar e administrar 4 a 5 kitnets e alguns boxes. Funciona no celular, pelo navegador, e pode ser instalado como aplicativo (PWA).

**Situação:** há uma versão de teste publicada no Render e no Neon, nos planos grátis e só com dados inventados. Ainda não é usada por inquilinos de verdade. O Asaas, o Gov.br e o envio automático pelo WhatsApp foram testados só com simulação.

## O que faz

**Inquilino**
- Escolhe kitnet ou box e vê as fotos, o preço e o que está livre
- Faz o cadastro e envia fotos dos documentos, um por tela
- Lê o contrato, assina no site do Gov.br e envia de volta
- Paga com Pix copia e cola ou QR Code, vê o que já pagou e baixa o recibo em PDF
- Se quiser, manda o comprovante depois de avisar que pagou, ou quando o dono não achou o dinheiro
- Vê por que a luz veio a mais: quanto usou, quanto está incluído e a conta
- Vê as fotos que o dono tirou da unidade na entrada e na saída
- Avisa um problema com foto e acompanha todas as respostas, com o dia de cada uma
- Escolhe o dia em que vai sair, vê a multa daquele dia e avisa o dono. Pode mudar o dia ou desistir
- Liga os avisos no celular, de graça: conta para vencer, resposta do dono, contrato para assinar
- Troca a própria senha, no fim da tela de início

**Gestor**
- Tela inicial com o que resolver hoje: pedidos, pagamentos e problemas
- Se a pessoa avisou que pagou e o dinheiro não chegou, toca em "Não caiu na conta", e o app pede para ela conferir e mandar o comprovante
- Desfaz um recebido marcado por engano e baixa o recibo de cada pagamento
- Cadastra unidades, aprova pedidos, escolhe o dia do vencimento e gera o contrato em PDF, com o endereço completo da unidade. O endereço não aparece no anúncio
- Coloca até 6 fotos em cada unidade. A primeira é a principal, e dá para escolher outra
- Lembra o inquilino pelo WhatsApp 5 dias antes do vencimento, com a mensagem pronta
- Confere o valor recebido com o cobrado no dia do pagamento. Se veio a menos, o app pode cobrar só a diferença
- Anota o medidor de luz uma vez por mês, e o app cobra só o que passou da cota
- Faz a conta da saída: multa proporcional, dias usados, consertos e saldo do caução. Se a pessoa avisou o dia, a conta já abre com ele. Dá para simular uma data futura, e o valor a devolver fica guardado depois de encerrar
- Guarda fotos de como a unidade estava na entrada e na saída, com observação. A pessoa vê, mas não muda
- Renova o contrato pelo app: 60 dias antes do fim, a pessoa diz se quer continuar. O gestor escolhe prazo e valor, ela assina como no primeiro contrato, e o valor novo vale a partir do novo prazo
- Marca que já devolveu o caução de quem saiu
- Baixa o relatório do mês para a contadora em PDF ou planilha
- Acompanha tudo no menu **Gestão**, com filtro de kitnets e boxes: recebido por mês, quem paga em dia, quem está atrasado, o que está vazio, recebido por unidade e aluguéis dos próximos 6 meses. Também em PDF
- Anota gastos (de uma unidade ou gerais) e vê quanto recebeu, gastou e sobrou, por mês e por unidade
- No primeiro acesso, segue um guia passo a passo: preenche os dados, cadastra unidades e treina um pedido e um pagamento de exemplo. Dá para parar, continuar e rever em Mais > Aprender a usar o app
- Traz para o app quem já mora lá: cadastra a pessoa com nome, celular e CPF, sem documentos, e manda a senha que o app sorteia. Ao começar o aluguel, diz se os aluguéis antigos e o caução já foram pagos. Se sim, eles entram nos meses passados do relatório da contadora, como "pago antes do app"
- Vê em Gestão o que já funciona e o que pode vir em uma próxima etapa
- Liga os avisos no celular em Mais e sabe na hora de pedido novo, "já paguei", problema e aviso de saída
- Baixa uma cópia de segurança de tudo em Mais > Cópia de segurança. O Início lembra a cada 30 dias
- Troca a própria senha em Mais > Trocar minha senha

**Administrador** (quem cuida do app, separado do gestor)
- Entra pela mesma tela e vê o configurador, com um guia curto no primeiro acesso
- Acompanha os mesmos gráficos do gestor, só para olhar
- Corrige os registros do banco: usuários, aluguéis e pedidos, cobranças, leituras de luz, renovações e problemas
- Muda unidades, dados do dono, Pix e texto dos contratos, com as mesmas telas do gestor
- Cria uma senha nova para gestor ou inquilino
- Não vê os documentos das pessoas e não apaga registros

## Rodar no computador

Precisa só do [Node.js](https://nodejs.org) 20.12 ou mais novo.

```
npm install
npm run exemplo   # cria dados inventados (apaga o banco local)
                  # para um ano inteiro de movimento: npm run exemplo -- ano
npm run dev       # monta as telas e liga em http://localhost:3000
```

| Quem | Celular | Senha |
| --- | --- | --- |
| Gestor | 11 90000-0001 | 123456 |
| Inquilina | 11 90000-0002 | 123456 |

Para abrir no celular, use o endereço de Wi-Fi que aparece ao ligar. Para instalar como aplicativo é preciso HTTPS, então isso só funciona depois de publicar.

O banco local é um Postgres embutido, gravado em `dados/`. Não precisa instalar banco. Só um programa pode usá-lo por vez: desligue o app antes de rodar `npm run exemplo`.

## Como é por dentro

```
web/       telas (React). publico, inquilino, gestor, gestao (gráficos), guia e admin ficam em web/src
server/    app.js (rotas), admin.js (configurador), calculos.js (contas, usadas também na tela do gestor), contrato.js (PDFs), pix.js, asaas.js, whatsapp.js, push.js (avisos no celular), copia.js (cópia de segurança), schema.sql
testes/    npm test, e o "celular" usado pelo agente de teste
.claude/agents/   os dois agentes
```

Um servidor e um banco, só isso. Fotos e contratos ficam no próprio banco, porque são poucos. Cada foto é reduzida no celular antes de subir.

### Etapas de uma locação

`documentos → analise → assinar → conferir → ativa → encerrada` (ou `recusada`)

### Regras que o app segue

- O aluguel vence depois de cada mês usado, no mesmo dia do início ou no dia de 1 a 28 que o gestor escolher no contrato. O dia escolhido só muda o vencimento: cada aluguel continua sendo do mês contado a partir do início. Exemplo: começou dia 10 e vence dia 5, então o mês de 10/01 a 10/02 vence em 05/03. Contratos já feitos não mudam.
- Atraso no aluguel: 2% de multa e 1% de juros ao mês, por dia.
- Sair antes: multa cheia × dias que faltam ÷ dias do contrato. Pode ser descontada do caução.
- Renovação: o novo prazo começa quando o atual termina. Se ele já terminou, começa quando o mês em uso terminar. A multa por sair antes passa a contar só o novo prazo e nunca passa da cheia.
- Na kitnet, o caução é de no máximo 3 aluguéis.
- Luz: cada unidade pode ter uma cota de kWh por mês incluída. Vale a cota que estava na unidade quando o contrato foi criado; mudar a unidade depois não altera contratos já feitos. O que passar é cobrado à parte, no vencimento do próximo aluguel que ainda não tem conta de luz e que esteja a 5 dias ou mais. Cota não usada não acumula.
- Gráfico de pagamentos em dia: aluguel e luz, pelo mês em que a conta venceu. O gráfico de recebido usa o dia em que o dinheiro entrou, como o relatório da contadora.
- Próximos 6 meses: o que vence dentro do prazo do contrato aparece separado do que depende de a pessoa continuar. Quem disse que vai sair não entra na segunda parte, e quem avisou o dia só entra até ele.
- O aviso de saída não termina o aluguel: as contas continuam até o gestor encerrar. Mudar o dia conta como um aviso novo, com a data em que foi mudado.
- Caução não entra como receita. O que for descontado dele na saída entra.
- Gastos: a sobra é o recebido, sem caução, menos o que o gestor anotou. O gasto geral aparece separado e não é dividido entre as unidades. O relatório da contadora continua só com o que foi recebido.
- Se o pedido não é aprovado, os documentos são apagados. Trocar ou apagar uma foto da unidade apaga o arquivo.
- Quem já saiu: os documentos só são apagados quando o gestor manda, no aluguel encerrado. O contrato, os pagamentos e as fotos da entrada e da saída ficam.
- Pedido que a pessoa não terminou de enviar não segura a unidade. O gestor vê em Aluguéis, em "Pedidos pela metade", e pode encerrar.

## Próxima etapa

Ficou fora da primeira entrega, e o app mostra isso ao gestor em Gestão > O que já funciona e o que pode vir depois:

- **Já preparado no código, falta contratar e ligar:** pagamento confirmado sozinho (Asaas) e avisos automáticos (WhatsApp).
- **A desenvolver:** assinatura dentro do app, reajuste por índice e acessos separados para zelador e contadora.

## Suposições a confirmar com o cliente

- Prazo sugerido de 6 meses e multa cheia igual ao caução. O gestor pode mudar em cada contrato.
- O gestor aprova todo pedido, inclusive de box.
- Kitnet com o prazo vencido: o app avisa a pessoa que ela precisa avisar o dono por escrito 30 dias antes de sair, ou ele pode cobrar um mês de aluguel (Lei 8.245, art. 6º). O app só informa, não cobra. O advogado precisa conferir esse texto e dizer se uma mensagem de WhatsApp ou o aviso de saída feito no app vale como aviso por escrito. No box, a pessoa combina o dia com o dono.
- Kitnet pede RG ou CNH e comprovante de renda. Box pede só RG ou CNH.
- Cada kitnet com cota de luz tem um medidor próprio. Sem ele não dá para saber quem usou o quê.
- Água não é cobrada à parte.
- Por quanto tempo guardar os documentos de quem já saiu. O advogado precisa dizer. Por isso o app não apaga nada sozinho.
- Na renovação, o app aceita qualquer valor de aluguel. O advogado precisa dizer de quanto em quanto tempo ele pode mudar e conferir o texto do termo de renovação.
- Se a pessoa sai e recebe de volta parte de um aluguel já pago, o relatório do mês em que ela pagou continua com o valor cheio. Pergunte à contadora como registrar essa devolução.
- A cláusula de luz separa essa despesa do aluguel. Peça para o advogado conferir junto com as regras de energia solar (Lei 14.300).
- Os textos dos contratos são **modelos**. Um advogado precisa revisar antes do uso. Dá para mudar em Mais > Texto dos contratos. Um campo salvo vazio volta ao modelo.

## Pagamentos

**Sem Asaas (padrão):** o Pix sai da chave do dono, sem taxa de provedor. O app não sabe quando o dinheiro caiu: o inquilino avisa e o gestor confirma, ou diz que não caiu.

**Com Asaas:** preencha as três linhas `ASAAS_` do `.env`. O app passa a gerar boleto com Pix, a pedir ao Asaas o aviso de 5 dias e a dar baixa sozinho. No Asaas, crie um webhook de cobranças para `https://SEU-APP.onrender.com/api/webhook/asaas` com o mesmo token. Teste primeiro na conta de teste deles (sandbox).

## Avisos no celular

Grátis e sem conta em outro serviço (Web Push). Cada pessoa toca em "Receber avisos neste celular": o inquilino no início, o gestor em Mais. Saem nos mesmos momentos dos avisos do WhatsApp, mesmo com ele desligado, e uma vez só cada. O texto não tem nome, valor nem atraso, porque aparece com a tela bloqueada.

- Precisa de HTTPS. No iPhone, só funciona com o app na Tela de Início e iOS 16.4 ou mais novo. O app explica como fazer.
- As chaves são criadas sozinhas e ficam no banco, em `push_chaves`. A privada não sai em rota nenhuma, nem no configurador, nem na cópia de segurança. Depois de restaurar uma cópia, cada pessoa liga os avisos de novo.
- Sair do app, ou a entrada vencer (90 dias), desliga os avisos daquele aparelho.
- Os avisos de conta vencendo, atraso, fim do contrato e resumo do dia saem entre 9h e 20h e dependem do app ligado. No plano grátis do Render, que dorme, eles podem atrasar ou não sair.
- O app não sabe se o aviso chegou ao aparelho.

## Avisos pelo WhatsApp

**Sem configurar (padrão):** o gestor toca em um botão e a mensagem pronta abre no WhatsApp dele.

**Automático:** usa a API oficial da Meta, com um chip só para isso. Entre 9h e 20h, o app manda um aviso até 5 dias antes de vencer, outro se atrasar, a pergunta sobre a renovação até 30 dias antes do fim do contrato e um resumo do dia para o gestor. Cada um sai uma vez. Aprovação, contrato, pagamento recebido e resposta a problema são avisados na hora. Se a Meta recusar uma mensagem, o app tenta de novo, e o motivo aparece em Mais > Avisos pelo WhatsApp. O servidor precisa ficar ligado, então não use o plano grátis do Render.

1. No painel da Meta, crie um app com WhatsApp, cadastre o número do chip e uma forma de pagamento.
2. Crie estes modelos em português (BR), categoria **utilidade**, com estes nomes e estas variáveis, nesta ordem:

| Nome | Texto sugerido |
| --- | --- |
| `conta_vencendo` | Oi, {{1}}! Sua conta "{{2}}", de {{3}}, vence em {{4}}. Para pagar, abra o app do aluguel. |
| `conta_atrasada` | Oi, {{1}}! A conta "{{2}}" está em {{3}} e venceu em {{4}}. Se já pagou, avise pelo app do aluguel. |
| `pagamento_recebido` | Oi, {{1}}! Recebemos seu pagamento: "{{2}}", {{3}}. Obrigado! O registro fica no app do aluguel. |
| `pagamento_nao_achado` | Oi, {{1}}! Ainda não achamos o pagamento da conta "{{2}}", de {{3}}. Confira no app do aluguel. |
| `pedido_aprovado` | Oi, {{1}}! Seu pedido para {{2}} foi aprovado. Abra o app do aluguel para assinar o contrato. |
| `pedido_encerrado` | Oi, {{1}}! Seu pedido para {{2}} não foi aprovado. O motivo está no app do aluguel. |
| `assinar_de_novo` | Oi, {{1}}! O contrato de {{2}} precisa ser assinado de novo. Abra o app do aluguel para ver. |
| `contrato_confirmado` | Oi, {{1}}! O contrato de {{2}} está confirmado e vale até {{3}}. Ele fica guardado no app do aluguel. |
| `contrato_terminando` | Oi, {{1}}! O contrato de {{2}} termina em {{3}}. Abra o app do aluguel para ver o que fazer. |
| `renovacao_pronta` | Oi, {{1}}! A renovação de {{2}} está pronta, por {{3}} por mês. Abra o app do aluguel para ler e assinar. |
| `problema_respondido` | Oi, {{1}}! O dono respondeu seu aviso sobre "{{2}}". Abra o app do aluguel para ler. |
| `resumo_do_dia` | Oi, {{1}}! Para resolver hoje no app do aluguel: {{2}}. Abra o app para ver. |

   A Meta pede um exemplo para cada variável. Se ela classificar algum como marketing, a mensagem pode custar mais. Por isso os textos só informam, e a pergunta sobre renovar fica dentro do app.

3. Preencha `WHATSAPP_TOKEN` (permanente) e `WHATSAPP_NUMERO_ID`.
4. No app, abra Mais > Avisos pelo WhatsApp e toque em "Mandar um teste para mim". O celular do gestor precisa ser outro número, diferente do chip de serviço.

"Aceita" quer dizer que a Meta recebeu a mensagem. O app não sabe se ela chegou ao celular.

A API tem custo por mensagem entregue. Confira o preço atual no site da Meta. Bibliotecas não oficiais ficaram de fora porque o número pode ser bloqueado. O app não lê as respostas que chegarem nesse número.

## Publicar

**Jeito mais barato:** só Neon (grátis) e Render (US$ 7 por mês). Nesse caso, pule o passo 3. O trabalho do gestor substitui serviços pagos: ele confere o Pix no banco, manda o lembrete pronto pelo WhatsApp e anota o medidor.

1. **Neon:** crie o projeto e copie o endereço de conexão. As tabelas são criadas sozinhas quando o app liga.
2. **Render:** crie um Blueprint com este repositório (usa `render.yaml`) e preencha `DATABASE_URL`, `GESTOR_CELULAR` e `GESTOR_SENHA` (exatamente 6 números). Aqui o app já funciona inteiro, com telas e tudo.
3. **Vercel (opcional):** troque o endereço em `vercel.json` pelo do Render e importe o repositório.

O plano grátis do Render dorme depois de 15 minutos parado, e o da Vercel é só para uso não comercial. Servem para testar. Com inquilinos de verdade, use o plano pago do Render.

### Cópia de segurança

O Neon grátis só volta até 6 horas no tempo. Por isso, uma vez por mês o gestor baixa um arquivo `.gz` em Mais > Cópia de segurança e guarda fora do app. Ele tem todas as tabelas e arquivos, com os documentos e as senhas embaralhadas das pessoas: nunca coloque no repositório. Só ficam de fora as entradas abertas (`sessoes`) e as chaves e aparelhos dos avisos no celular (`push_chaves` e `push_inscricoes`). O app não guarda cópia sozinho, porque não há onde guardar sem contratar outro serviço.

O app marca a data quando termina de enviar. Ele não sabe se o arquivo foi salvo, então confira se o download terminou.

Para trazer de volta:

1. Crie um banco novo e vazio no Neon. **Não ligue o app nele ainda.**
2. No computador, com o código do app na mesma versão ou mais novo, coloque o endereço do banco novo em `DATABASE_URL` no `.env` e rode `npm run restaurar -- copia-kitnet-2026-01-31.gz`.
3. Troque `DATABASE_URL` no Render e ligue o app. Todos entram de novo, com a mesma senha.

O comando só aceita banco vazio, recusa arquivo pela metade e grava tudo ou nada. Faça um teste em um banco separado antes de precisar.

### Acesso do administrador

Preencha `ADMIN_CELULAR` e `ADMIN_SENHA` (de 4 a 6 números; prefira 6) no Render, em Environment, ou no `.env`. Sem as duas, o configurador fica desligado. Para trocar a senha, mude ali e ligue o app de novo: quem estava dentro precisa entrar outra vez.

O configurador muda o banco direto. Ele não avisa ninguém, não refaz o contrato em PDF e não refaz contas já criadas. Para o dia a dia, use as telas do gestor.

### O gestor esqueceu a senha

1. No Render, em Environment (ou no `.env`, no computador), confira `GESTOR_CELULAR`, coloque a senha nova em `GESTOR_SENHA` e crie `GESTOR_TROCAR_SENHA` com o valor `sim`.
2. Ligue o app de novo. A senha nova passa a valer, o bloqueio por tentativas acaba e os aparelhos que estavam dentro precisam entrar de novo.
3. Apague `GESTOR_TROCAR_SENHA`. Se ela ficar, a senha volta para a de `GESTOR_SENHA` toda vez que o app ligar.

Mudar só `GESTOR_SENHA` não troca a senha de quem já existe.

## Agentes

- **construtor:** faz mudanças no app sem deixar ele crescer.
- **inquilino-leigo:** faz o papel de uma pessoa que não entende de tecnologia e usa o app em um celular de teste.

No Claude Code, dentro desta pasta: *"Use o construtor para fazer X e depois o inquilino-leigo para testar"*. Para o segundo, deixe ligados o app (`npm run dev`) e o celular (`node testes/celular.js ligar`, precisa do Google Chrome).

## Testes

`npm test` confere as contas, o caminho completo de uma locação, quem pode ver o quê e o Asaas simulado. Para rodar em um Postgres de verdade e **vazio**: `TESTE_DATABASE_URL=... node --test testes/fluxo.test.js`. A cópia usa dois bancos vazios: `TESTE_DATABASE_URL=... TESTE_DATABASE_URL_2=... node --test testes/copia.test.js`.

## Segurança

Este repositório é público. Senhas, chaves, documentos e dados de pessoas ficam fora dele (`.env` e `dados/` são ignorados pelo Git).

O app conta para a pessoa o que faz com os dados dela, na tela "O que fazemos com seus dados". Se isso mudar no servidor, mude o texto em `web/src/publico.jsx`. Um advogado deve conferir esse texto junto com os contratos.
