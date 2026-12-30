// O que veio depois da primeira entrega: endereço, documentos antigos, saída, recibo, comprovante, respostas e fotos.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirBanco } from '../server/db.js';
import { criarApp } from '../server/app.js';
import { basico } from '../server/dados-exemplo.js';
import { avisarTrintaDias, hoje, somaDias, somaMeses } from '../server/calculos.js';

let db, srv, url;
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
const PDF = Buffer.from('%PDF-1.4 inventado');
function pessoa() {
  let cookie = '';
  return async (metodo, caminho, corpo) => {
    const bin = Buffer.isBuffer(corpo);
    const r = await fetch(url + caminho, { method: metodo, headers: { cookie, 'content-type': bin ? 'application/octet-stream' : 'application/json' }, body: bin ? corpo : corpo && JSON.stringify(corpo) });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    const t = Buffer.from(await r.arrayBuffer());
    let j; try { j = JSON.parse(t); } catch { /* arquivo */ }
    return { status: r.status, j, t };
  };
}
// Maria já mora na Kitnet 1 (locação 1). Beto está chegando.
const gestor = pessoa(), maria = pessoa(), beto = pessoa(), ninguem = pessoa();
before(async () => {
  db = await abrirBanco({ url: '', pasta: 'memory://' });
  await basico(db);
  srv = criarApp(db).app.listen(0);
  url = `http://localhost:${srv.address().port}/api`;
  await gestor('POST', '/entrar', { celular: '11900000001', senha: '123456' });
  await maria('POST', '/entrar', { celular: '11900000002', senha: '123456' });
  await beto('POST', '/conta', { nome: 'Beto Teste', celular: '11922222222', senha: '222222' });
  await beto('POST', '/locacoes', { unidade_id: 2 });
  await beto('PUT', '/locacoes/2/cpf', { cpf: '52998224725' });
});
after(async () => { srv.closeAllConnections(); srv.close(); await db.fechar(); });

const quantos = async (sql, p) => (await db.q(`select count(*)::int as n from ${sql}`, p))[0].n;
const existe = (id) => quantos('arquivos where id = $1', [id]);
const locacao = async (id, p = gestor) => (await p('GET', `/locacoes/${id}`)).j;
const mandarDocumentos = async (p, id) => { for (const d of (await locacao(id, p)).documentos_pedidos) assert.equal((await p('PUT', `/locacoes/${id}/documentos/${d}`, JPG)).status, 200); };
// Quem não é o gestor não passa: 401 sem entrar, 403 com a conta de inquilino.
const soGestor = async (metodo, caminho, corpo) => {
  assert.equal((await ninguem(metodo, caminho, corpo)).status, 401, `${metodo} ${caminho}`);
  for (const p of [maria, beto]) assert.equal((await p(metodo, caminho, corpo)).status, 403, `${metodo} ${caminho}`);
};

test('endereço: sai no contrato e no termo, não no anúncio', async () => {
  const u = (await gestor('GET', '/unidades')).j.find((x) => x.id === 2);
  assert.match(u.endereco, /Rua Inventada/);
  for (const p of [ninguem, maria, beto]) assert.doesNotMatch((await p('GET', '/unidades')).t.toString(), /endereco|Inventada/);
  assert.equal((await locacao(2)).unidade_endereco, u.endereco);
  for (const c of ['/locacoes', '/locacoes/2']) assert.doesNotMatch((await beto('GET', c)).t.toString(), /endereco|Inventada/, 'quem só pediu ainda não sabe onde fica');

  const salvar = async (endereco) => (await gestor('PUT', '/unidades/2', { ...u, endereco })).j.endereco;
  assert.equal(await salvar(' Rua de Teste, 20,\n casa 3. '), 'Rua de Teste, 20, casa 3');
  await mandarDocumentos(beto, 2);
  await beto('POST', '/locacoes/2/enviar', {});
  const termos = { inicio: hoje(), meses: 6, valor_centavos: 85000, caucao_centavos: 85000, multa_centavos: 85000 };
  const contrato = async () => { assert.equal((await gestor('POST', '/locacoes/2/aprovar', termos)).status, 200); return (await locacao(2, beto)).contrato_texto; };
  assert.match(await contrato(), /a unidade Kitnet 2, em Rua de Teste, 20, casa 3, para moradia\./);
  await salvar('');
  assert.match(await contrato(), /a unidade Kitnet 2, para moradia\./, 'sem endereço o contrato sai mesmo assim');
  await gestor('POST', '/locacoes/1/renovar', { meses: 6, valor_centavos: 80000, multa_centavos: 80000 });
  assert.match((await locacao(1)).renovacao.contrato_texto, /da unidade Kitnet 1, em Rua Inventada, 100, São Paulo, SP, que começou/);
  await gestor('POST', '/locacoes/1/renovacao/cancelar', {});
});

test('documentos antigos: só o gestor apaga, e só de quem já saiu', async () => {
  // pedido pela metade: aparece para o gestor, não segura a unidade, e encerrar apaga o que já veio
  const { id } = (await beto('POST', '/locacoes', { unidade_id: 3 })).j;
  await beto('PUT', `/locacoes/${id}/documentos/frente`, JPG);
  const metade = (await gestor('GET', '/locacoes')).j.find((l) => l.id === id);
  assert.ok(metade.situacao === 'documentos' && metade.criado_em);
  assert.ok((await gestor('GET', '/unidades')).j.find((u) => u.id === 3).livre);
  const [doc] = (await locacao(id)).documentos;
  assert.equal((await gestor('DELETE', `/locacoes/${id}/documentos`)).status, 409, 'pedido em andamento não perde documento');
  assert.equal((await maria('POST', `/locacoes/${id}/cancelar`, {})).status, 404);
  assert.equal((await gestor('POST', `/locacoes/${id}/cancelar`, {})).status, 200);
  assert.equal(await existe(doc.arquivo_id), 0);
  assert.match((await locacao(id, beto)).motivo, /pela metade/);

  // aluguel encerrado (locação 2): apaga os documentos e mantém o resto
  await gestor('PUT', '/locacoes/2/assinado', PDF);
  await gestor('POST', '/locacoes/2/ativar', {});
  await soGestor('DELETE', '/locacoes/2/documentos');
  assert.equal((await gestor('DELETE', '/locacoes/2/documentos')).status, 409, 'quem ainda mora continua com os documentos');
  await gestor('POST', `/cobrancas/${(await locacao(2)).cobrancas[0].id}/receber`, {});
  await gestor('POST', '/locacoes/2/encerrar', {});
  const antes = await locacao(2);
  assert.equal(antes.documentos.length, 3);
  assert.equal((await gestor('DELETE', '/locacoes/2/documentos')).status, 200);
  for (const d of antes.documentos) assert.equal(await existe(d.arquivo_id), 0);
  const depois = await locacao(2);
  assert.deepEqual([depois.documentos.length, depois.assinado_id, depois.cobrancas.length], [0, antes.assinado_id, antes.cobrancas.length]);
  assert.equal(await existe(depois.assinado_id), 1, 'o contrato continua');
});

test('foto da unidade: trocar apaga a anterior', async () => {
  const trocar = async () => (await gestor('PUT', '/unidades/3/foto', JPG)).j.foto_id;
  const antiga = await trocar(), nova = await trocar();
  assert.deepEqual([await existe(antiga), await existe(nova)], [0, 1]);
  const total = await quantos('arquivos');
  assert.equal((await gestor('PUT', '/unidades/999/foto', JPG)).status, 404);
  assert.equal((await gestor('PUT', '/unidades/3/foto', PDF)).status, 400);
  assert.equal(await quantos('arquivos'), total, 'erro não deixa arquivo solto');
  await soGestor('PUT', '/unidades/3/foto', JPG);
});

test('sair depois do prazo: a kitnet precisa avisar 30 dias antes, o box não', async () => {
  const l = { tipo: 'kitnet', inicio: '2026-01-10', meses: 6 };
  assert.deepEqual(['2026-07-09', '2026-07-10', '2026-07-11'].map((d) => avisarTrintaDias(l, d)), [false, false, true]);
  assert.equal(avisarTrintaDias({ ...l, tipo: 'box' }, '2026-12-01'), false);
  const ver = async () => { const x = await locacao(1, maria); return [x.avisar_30, x.saida_hoje]; };
  assert.equal((await ver())[0], false, 'dentro do prazo vale a multa');
  await db.q('update locacoes set meses = 2 where id = 1');
  assert.deepEqual(await ver(), [true, 0]);
  const conta = (await gestor('GET', '/locacoes/1/saida')).j;
  assert.ok(!conta.debitos.some((d) => /multa|aviso/i.test(d.texto)), 'o app não cobra o aviso sozinho');
  await db.q("update unidades set tipo = 'box' where id = 1");
  assert.equal((await ver())[0], false);
  await db.q("update unidades set tipo = 'kitnet' where id = 1");
  await db.q('update locacoes set meses = 6 where id = 1');
});
