// O que veio depois da primeira entrega: endereço, documentos antigos, saída, recibo, comprovante, respostas e fotos.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirBanco } from '../server/db.js';
import { criarApp } from '../server/app.js';
import { basico } from '../server/dados-exemplo.js';
import { hoje, somaDias, somaMeses } from '../server/calculos.js';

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
