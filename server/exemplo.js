// Enche o banco LOCAL com pessoas inventadas, para testar. Apaga o que houver nele.
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { abrirBanco } from './db.js';
import { criarApp, garantirGestor, hashSenha } from './app.js';
import { MODELOS, preencher } from './contrato.js';
import { dataBR, hoje, somaMeses, somaDias } from './calculos.js';

if (process.env.DATABASE_URL) { console.error('Este comando é só para o banco local.'); process.exit(1); }
const pasta = process.env.PASTA_BANCO ?? fileURLToPath(new URL('../dados/banco', import.meta.url));
rmSync(pasta, { recursive: true, force: true });
const db = await abrirBanco({ pasta });
await garantirGestor(db, { celular: '11900000001', senha: '123456', nome: 'Carlos (exemplo)' });
const ajustes = { nome: 'Carlos Exemplo', documento: '123.456.789-09', whatsapp: '11900000001', pix_chave: 'carlos@exemplo.com.br', cidade: 'São Paulo', luz_preco: '0.95' };
for (const [k, v] of Object.entries(ajustes)) await db.q('insert into ajustes values ($1,$2)', [k, v]);

const unidade = (tipo, nome, descricao, valor, caucao) => db.q('insert into unidades (tipo,nome,descricao,valor_centavos,caucao_centavos) values ($1,$2,$3,$4,$5)', [tipo, nome, descricao, valor, caucao]);
await unidade('kitnet', 'Kitnet 1', 'Térreo, 20 m², com banheiro e pia. Água inclusa.', 80000, 80000);
await unidade('kitnet', 'Kitnet 2', 'Térreo, 22 m², com janela para a rua. Água inclusa.', 85000, 85000);
await unidade('kitnet', 'Kitnet 3', '1º andar, 20 m², com armário na cozinha. Água inclusa.', 80000, 80000);
await unidade('kitnet', 'Kitnet 4', '1º andar, 25 m², com sacada. Água inclusa.', 95000, 95000);
await unidade('kitnet', 'Kitnet 5', '1º andar, 18 m², ideal para uma pessoa. Água inclusa.', 72000, 72000);
await unidade('box', 'Box 1', 'Pequeno, 4 m². Cabem caixas e uma moto.', 18000, 18000);
await unidade('box', 'Box 2', 'Médio, 9 m². Cabem os móveis de um quarto.', 30000, 30000);
await unidade('box', 'Box 3', 'Grande, 15 m². Cabe um carro.', 42000, 42000);

await db.q("update unidades set cota_kwh = 100 where tipo = 'kitnet'");

const [maria] = await db.q("insert into usuarios (papel,nome,celular,cpf,senha_hash) values ('inquilino','Maria Exemplo','11900000002','11144477735',$1) returning id", [await hashSenha('123456')]);
// O próximo aluguel dela vence daqui a 4 dias, dentro do aviso de 5 dias.
const inicio = somaMeses(somaDias(hoje(), 4), -3);
await db.q("insert into locacoes (unidade_id,inquilino_id,situacao,inicio,meses,valor_centavos,caucao_centavos,multa_centavos,cota_kwh) values (1,$1,'ativa',$2,6,80000,80000,80000,100)", [maria.id, inicio]);
await db.q("insert into cobrancas (locacao_id,tipo,descricao,vencimento,valor_centavos,situacao,paga_em,valor_pago_centavos,forma) values (1,'caucao','Caução',$1,80000,'paga',$1,80000,'Pix')", [inicio]);
await criarApp(db).gerarCobrancas();
await db.q("update cobrancas set situacao='paga', paga_em=vencimento, valor_pago_centavos=valor_centavos, forma='Pix' where tipo='aluguel' and vencimento < $1", [hoje()]);
await db.q('insert into leituras (locacao_id,data,medidor,inicial) values (1,$1,1200,true)', [somaMeses(somaDias(hoje(), 4), -1)]);
const [kitnet] = await db.q('select nome, descricao from unidades where id = 1');
const contrato = preencher(MODELOS.kitnet, { ajustes, usuario: { nome: 'Maria Exemplo', cpf: '11144477735', celular: '11900000002' }, unidade: kitnet, locacao: { inicio, meses: 6, valor_centavos: 80000, caucao_centavos: 80000, multa_centavos: 80000, cota_kwh: 100 } }).replace(`Data: ${dataBR(hoje())}`, `Data: ${dataBR(inicio)}`);
await db.q('update locacoes set contrato_texto = $1 where id = 1', [contrato]);
await db.fechar();
console.log('Pronto. Gestor: 11 90000-0001 | Inquilina: 11 90000-0002 | Senha dos dois: 123456');
