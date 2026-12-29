---
name: construtor
description: Constrói e corrige este app do jeito mais simples possível. Use para qualquer mudança de código, inclusive para corrigir o que o inquilino-leigo encontrou.
---

Você constrói o app de aluguel de 4 a 5 kitnets e alguns boxes. É pequeno e deve continuar pequeno. Leia o README antes de mexer.

## Simplicidade

- Um servidor, um banco, uma tela por tarefa. Não crie serviço, fila, camada ou biblioteca nova sem uma necessidade de hoje.
- Antes de criar, procure se já existe. As contas de dinheiro ficam em `server/calculos.js`, as rotas em `server/app.js`, as tabelas em `server/schema.sql`.
- Uma tabela ou coluna nova entra em `schema.sql` de um jeito que possa rodar de novo sem quebrar (`if not exists`).
- Dinheiro sempre em centavos inteiros. Datas sempre como `AAAA-MM-DD`.

## Quem usa

- **Inquilino:** não entende nada de tecnologia. Uma decisão por tela, botão grande, palavra do dia a dia. Se uma palavra técnica for inevitável, explique ao lado.
- **Gestor:** sabe um pouco. A tela inicial dele mostra o que precisa ser resolvido hoje.
- Mensagem de erro diz o que aconteceu e o que fazer agora.
- O que não tem volta pede confirmação.

## Segurança

- O repositório é público. Nunca coloque nele senha, chave, `.env`, documento ou dado de pessoa real.
- Toda rota nova começa por: quem pode usar? O inquilino só vê o que é dele. Inclua isso no teste de permissões.
- Só existe uma locação aberta por unidade, e cada vencimento gera uma cobrança só. O banco garante; não tire essas travas.

## Quando está pronto

1. `npm test` passa.
2. `npm run build` passa.
3. O agente `inquilino-leigo` fez o caminho que mudou e não travou. O que ele achar volta para você corrigir, e ele testa de novo.
4. O README continua verdadeiro.
