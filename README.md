# Kitnets e Boxes

App para alugar e administrar 4 a 5 kitnets e alguns boxes. Funciona no celular, pelo navegador, e pode ser instalado como aplicativo (PWA).

**Situação:** funciona no computador local. Ainda não foi publicado. O Asaas, o Gov.br e o envio automático pelo WhatsApp foram testados só com simulação.

## O que faz

**Inquilino**
- Escolhe kitnet ou box e vê preço e o que está livre
- Faz o cadastro e envia fotos dos documentos, um por tela
- Lê o contrato, assina no site do Gov.br e envia de volta
- Paga com Pix copia e cola ou QR Code, e vê o que já pagou
- Vê por que a luz veio a mais: quanto usou, quanto está incluído e a conta
- Avisa um problema com foto e acompanha a resposta
- Vê quanto pagaria se saísse antes do prazo

**Gestor**
- Tela inicial com o que resolver hoje: pedidos, pagamentos e problemas
- Se a pessoa avisou que pagou e o dinheiro não chegou, toca em "Não caiu na conta", e o app pede para ela conferir
- Desfaz um recebido marcado por engano
- Cadastra unidades, aprova pedidos e gera o contrato em PDF
- Lembra o inquilino pelo WhatsApp 5 dias antes do vencimento, com a mensagem pronta
- Confere o valor recebido com o cobrado no dia do pagamento. Se veio a menos, o app pode cobrar só a diferença
- Anota o medidor de luz uma vez por mês, e o app cobra só o que passou da cota
- Faz a conta da saída: multa proporcional, dias usados, consertos e saldo do caução. Dá para simular uma data futura, e o valor a devolver fica guardado depois de encerrar
- Baixa o relatório do mês para a contadora em PDF ou planilha
- Troca a própria senha em Mais > Trocar minha senha

## Rodar no computador

Precisa só do [Node.js](https://nodejs.org) 20.12 ou mais novo.

```
npm install
npm run exemplo   # cria dados inventados (apaga o banco local)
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
web/       telas (React). publico, inquilino e gestor ficam em web/src
server/    app.js (rotas), calculos.js (contas, usadas também na tela do gestor), contrato.js (PDFs), pix.js, asaas.js, whatsapp.js, schema.sql
testes/    npm test, e o "celular" usado pelo agente de teste
.claude/agents/   os dois agentes
```

Um servidor e um banco, só isso. Fotos e contratos ficam no próprio banco, porque são poucos. Cada foto é reduzida no celular antes de subir.

### Etapas de uma locação

`documentos → analise → assinar → conferir → ativa → encerrada` (ou `recusada`)

### Regras que o app segue

- O aluguel vence no mesmo dia do início, depois de cada mês usado.
- Atraso no aluguel: 2% de multa e 1% de juros ao mês, por dia.
- Sair antes: multa cheia × dias que faltam ÷ dias do contrato. Pode ser descontada do caução.
- Na kitnet, o caução é de no máximo 3 aluguéis.
- Luz: cada unidade pode ter uma cota de kWh por mês incluída. Vale a cota que estava na unidade quando o contrato foi criado; mudar a unidade depois não altera contratos já feitos. O que passar é cobrado à parte, no vencimento do próximo aluguel que ainda não tem conta de luz e que esteja a 5 dias ou mais. Cota não usada não acumula.
- Caução não entra como receita. O que for descontado dele na saída entra.
- Se o pedido não é aprovado, os documentos são apagados.

## Suposições a confirmar com o cliente

- Prazo sugerido de 6 meses e multa cheia igual ao caução. O gestor pode mudar em cada contrato.
- O gestor aprova todo pedido, inclusive de box.
- Kitnet pede RG ou CNH e comprovante de renda. Box pede só RG ou CNH.
- Cada kitnet com cota de luz tem um medidor próprio. Sem ele não dá para saber quem usou o quê.
- Água não é cobrada à parte.
- Se a pessoa sai e recebe de volta parte de um aluguel já pago, o relatório do mês em que ela pagou continua com o valor cheio. Pergunte à contadora como registrar essa devolução.
- A cláusula de luz separa essa despesa do aluguel. Peça para o advogado conferir junto com as regras de energia solar (Lei 14.300).
- Os textos dos contratos são **modelos**. Um advogado precisa revisar antes do uso. Dá para mudar em Mais > Texto dos contratos. Um campo salvo vazio volta ao modelo.

## Pagamentos

**Sem Asaas (padrão):** o Pix sai da chave do dono, sem taxa de provedor. O app não sabe quando o dinheiro caiu: o inquilino avisa e o gestor confirma, ou diz que não caiu.

**Com Asaas:** preencha as três linhas `ASAAS_` do `.env`. O app passa a gerar boleto com Pix, a pedir ao Asaas o aviso de 5 dias e a dar baixa sozinho. No Asaas, crie um webhook de cobranças para `https://SEU-APP.onrender.com/api/webhook/asaas` com o mesmo token. Teste primeiro na conta de teste deles (sandbox).

## Avisos pelo WhatsApp

**Sem configurar (padrão):** o gestor toca em um botão e a mensagem pronta abre no WhatsApp dele.

**Automático:** usa a API oficial da Meta, com um chip só para isso. Entre 9h e 20h, o app manda um aviso até 5 dias antes de vencer e outro se atrasar. Cada um sai uma vez por conta. Também avisa quando o pedido é aprovado. O servidor precisa ficar ligado, então não use o plano grátis do Render.

1. No painel da Meta, crie um app com WhatsApp, cadastre o número do chip e uma forma de pagamento.
2. Crie três modelos em português (BR), categoria **utilidade**, com estes nomes e estas variáveis, nesta ordem:

| Nome | Texto sugerido |
| --- | --- |
| `conta_vencendo` | Oi, {{1}}! Sua conta "{{2}}", de {{3}}, vence em {{4}}. Para pagar, abra o app do aluguel. |
| `conta_atrasada` | Oi, {{1}}! A conta "{{2}}" está em {{3}} e venceu em {{4}}. Se já pagou, avise pelo app do aluguel. |
| `pedido_aprovado` | Oi, {{1}}! Seu pedido para {{2}} foi aprovado. Abra o app do aluguel para assinar o contrato. |

3. Preencha `WHATSAPP_TOKEN` (permanente) e `WHATSAPP_NUMERO_ID`.

A API tem custo por mensagem entregue. Confira o preço atual no site da Meta. Bibliotecas não oficiais ficaram de fora porque o número pode ser bloqueado. O app não lê as respostas que chegarem nesse número.

## Publicar

**Jeito mais barato:** só Neon (grátis) e Render (US$ 7 por mês). Nesse caso, pule o passo 3. O trabalho do gestor substitui serviços pagos: ele confere o Pix no banco, manda o lembrete pronto pelo WhatsApp e anota o medidor.

1. **Neon:** crie o projeto e copie o endereço de conexão. As tabelas são criadas sozinhas quando o app liga.
2. **Render:** crie um Blueprint com este repositório (usa `render.yaml`) e preencha `DATABASE_URL`, `GESTOR_CELULAR` e `GESTOR_SENHA` (exatamente 6 números). Aqui o app já funciona inteiro, com telas e tudo.
3. **Vercel (opcional):** troque o endereço em `vercel.json` pelo do Render e importe o repositório.

O plano grátis do Render dorme depois de 15 minutos parado, e o da Vercel é só para uso não comercial. Servem para testar. Com inquilinos de verdade, use o plano pago do Render.

O Neon grátis só volta até 6 horas no tempo. Guarde uma cópia do banco todo mês (`pg_dump "$DATABASE_URL" > copia.sql`), fora do repositório.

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

`npm test` confere as contas, o caminho completo de uma locação, quem pode ver o quê e o Asaas simulado. Para rodar em um Postgres de verdade e **vazio**: `TESTE_DATABASE_URL=... node --test testes/fluxo.test.js`.

## Segurança

Este repositório é público. Senhas, chaves, documentos e dados de pessoas ficam fora dele (`.env` e `dados/` são ignorados pelo Git).
