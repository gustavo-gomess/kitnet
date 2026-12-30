// O que veio depois da primeira entrega: endereço, documentos antigos, saída, recibo, comprovante, respostas e fotos.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { abrirBanco } from '../server/db.js';
import { criarApp, garantirAdmin } from '../server/app.js';
import { textoRecibo } from '../server/contrato.js';
import { basico } from '../server/dados-exemplo.js';
import { avisarTrintaDias, avisoCurto, hoje, somaDias, somaMeses } from '../server/calculos.js';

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
  assert.equal((await locacao(id)).pela_metade, true, 'encerrar pela metade não é o mesmo que não aprovar');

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

test('recibo: só de conta paga, com multa, diferença e caução explicados', async () => {
  const { cobrancas } = await locacao(1);
  const paga = cobrancas.find((c) => c.tipo === 'aluguel' && c.situacao === 'paga'), aberta = cobrancas.find((c) => c.situacao === 'aberta');
  for (const p of [gestor, maria]) {
    const r = await p('GET', `/cobrancas/${paga.id}/recibo`);
    assert.deepEqual([r.status, r.t.subarray(0, 5).toString()], [200, '%PDF-']);
  }
  assert.equal((await ninguem('GET', `/cobrancas/${paga.id}/recibo`)).status, 401);
  assert.equal((await beto('GET', `/cobrancas/${paga.id}/recibo`)).status, 404, 'recibo dos outros');
  assert.equal((await maria('GET', `/cobrancas/${aberta.id}/recibo`)).status, 409, 'ainda não foi paga');

  const c = { id: 7, tipo: 'aluguel', descricao: 'Aluguel de 10/01 a 10/02', periodo_inicio: '2026-01-10', periodo_fim: '2026-02-10', vencimento: '2026-02-10', valor_centavos: 80000, situacao: 'paga', paga_em: '2026-02-13', valor_pago_centavos: 81680, forma: 'Pix' };
  const texto = (x = {}, falta) => { const r = textoRecibo({ c: { ...c, ...x }, falta, ajustes: { nome: 'Carlos Exemplo', documento: '123.456.789-09' }, inquilino: 'Maria Exemplo', cpf: '11144477735', unidade: 'Kitnet 1', endereco: 'Rua Inventada, 100' }); return [r.titulo, ...r.linhas.map((l) => l.join(': ')), `Total: ${r.total}`, ...r.notas].join('\n'); };
  const t = texto();
  for (const x of ['Carlos Exemplo, CPF/CNPJ 123.456.789-09', 'Maria Exemplo, CPF 111.444.777-35', 'Kitnet 1, em Rua Inventada, 100', '10/01/2026 a 10/02/2026', 'Valor da conta: R$ 800,00', 'pagamento: R$ 16,80', 'Total cobrado: R$ 816,80', 'Dia do pagamento: 13/02/2026', 'Forma: Pix', 'Total: R$ 816,80']) assert.ok(t.includes(x), x);
  assert.doesNotMatch(t, /parcial|a mais|caução/);
  assert.doesNotMatch(texto({ paga_em: '2026-02-10', valor_pago_centavos: 80000 }), /Multa/, 'pago em dia');
  assert.match(texto({ valor_pago_centavos: 80000 }, { descricao: 'Falta de: Aluguel', vencimento: '2026-02-18' }), /faltaram R\$ 16,80\. .*18\/02\/2026/);
  assert.match(texto({ valor_pago_centavos: 82000 }), /R\$ 3,20 a mais/);
  assert.match(texto({ tipo: 'caucao', descricao: 'Caução' }), /^Recibo de caução[^]*não é aluguel/);
  assert.match(texto({ forma: 'pago antes do app' }), /antes do uso do app/);
});

test('senha: o inquilino troca a própria', async () => {
  const outro = pessoa(), celular = '11922222222';
  await outro('POST', '/entrar', { celular, senha: '222222' });
  assert.deepEqual((await beto('PUT', '/senha', { atual: '000000', nova: '444444' })).j.campo, 'atual');
  assert.equal((await beto('PUT', '/senha', { atual: '222222', nova: '444444' })).status, 200);
  assert.equal((await beto('GET', '/locacoes')).status, 200, 'quem trocou continua dentro');
  assert.equal((await outro('GET', '/locacoes')).status, 401, 'o outro aparelho cai');
  assert.equal((await ninguem('POST', '/entrar', { celular, senha: '222222' })).status, 401);
  assert.equal((await maria('GET', '/locacoes')).status, 200, 'a senha dos outros não muda');
});

test('comprovante: opcional, trocar apaga o anterior, e serve quando o dinheiro não caiu', async () => {
  const conta = async () => (await locacao(1, maria)).cobrancas.find((c) => c.tipo === 'aluguel' && c.situacao === 'aberta');
  const { id } = await conta();
  const mandar = (p, arq = JPG) => p('PUT', `/cobrancas/${id}/comprovante`, arq);
  assert.equal((await mandar(maria)).status, 409, 'antes de avisar que pagou');
  await maria('POST', `/cobrancas/${id}/informar`, {});
  assert.deepEqual([(await mandar(ninguem)).status, (await mandar(beto)).status, (await mandar(gestor)).status], [401, 404, 403]);
  assert.equal((await mandar(maria, Buffer.from('<script>alert(1)</script>'))).status, 400);
  assert.equal((await gestor('GET', '/painel')).j.cobrancas.find((c) => c.id === id).comprovante_id, null, 'sem comprovante, tudo como antes');

  assert.equal((await mandar(maria)).status, 200);
  const um = (await conta()).comprovante_id;
  assert.equal((await mandar(maria, PDF)).status, 200);
  const dois = (await gestor('GET', '/painel')).j.cobrancas.find((c) => c.id === id).comprovante_id;
  assert.deepEqual([await existe(um), await existe(dois)], [0, 1]);
  assert.equal((await gestor('GET', `/arquivos/${dois}`)).status, 200);
  for (const p of [beto, ninguem]) assert.equal((await p('GET', `/arquivos/${dois}`)).status, 404);
  const deQuem = (await gestor('GET', `/cobrancas/${id}`)).j;
  assert.deepEqual([deQuem.nome, deQuem.unidade, deQuem.comprovante_id], ['Maria Exemplo', 'Kitnet 1', dois]);
  assert.deepEqual([(await ninguem('GET', `/cobrancas/${id}`)).status, (await beto('GET', `/cobrancas/${id}`)).status], [401, 404]);

  await gestor('POST', `/cobrancas/${id}/nao-caiu`, {});
  assert.ok(!(await conta()).informada_em);
  assert.equal((await mandar(maria)).status, 200);
  const c = await conta();
  assert.ok(c.informada_em && !c.nao_caiu_em, 'volta para o gestor conferir');
  await gestor('POST', `/cobrancas/${id}/receber`, {});
  assert.equal((await mandar(maria)).status, 409, 'conta paga');
  assert.equal(await existe(c.comprovante_id), 1);
  await gestor('POST', `/cobrancas/${id}/desfazer`, {});

  // conta que some leva o comprovante junto
  await gestor('POST', '/locacoes/1/leitura', { medidor: 1500 });
  const luz = (await locacao(1)).cobrancas.find((x) => x.tipo === 'luz');
  await maria('POST', `/cobrancas/${luz.id}/informar`, {});
  await maria('PUT', `/cobrancas/${luz.id}/comprovante`, JPG);
  const daLuz = (await locacao(1)).cobrancas.find((x) => x.id === luz.id).comprovante_id;
  assert.equal(await existe(daLuz), 1);
  assert.equal((await gestor('POST', '/locacoes/1/leitura/desfazer', {})).status, 200);
  assert.equal(await existe(daLuz), 0);
});

test('problemas: cada resposta fica guardada, e mudar a situação não repete', async () => {
  const { id } = (await maria('POST', '/locacoes/1/reclamacoes', { assunto: 'Água', descricao: 'A pia pinga' })).j;
  const mudar = (situacao, resposta) => gestor('PUT', `/reclamacoes/${id}`, { situacao, resposta });
  const ver = async () => (await locacao(1, maria)).reclamacoes.find((r) => r.id === id);
  const textos = async () => (await ver()).respostas.map((x) => x.texto);
  assert.equal((await mudar('andamento', '')).status, 400);
  await mudar('andamento', 'Vou amanhã');
  await mudar('andamento', 'Só consigo na sexta');
  await mudar('andamento', 'Só consigo na sexta');
  assert.equal((await mudar('resolvida', '')).status, 200);
  assert.deepEqual(await textos(), ['Vou amanhã', 'Só consigo na sexta']);
  assert.ok((await ver()).respostas.every((x) => x.criado_em));
  assert.deepEqual([(await ver()).situacao, (await ver()).resposta], ['resolvida', 'Só consigo na sexta'], 'resolver sem texto mantém a última');
  assert.equal((await mudar('andamento', '')).status, 200, 'abrir de novo não pede outra resposta');
  assert.equal((await mudar('andamento', '')).status, 400, 'responder em branco pede o texto');
  assert.deepEqual((await gestor('GET', '/painel')).j.reclamacoes.find((r) => r.id === id).respostas.map((x) => x.texto), await textos());
  await Promise.all([mudar('andamento', 'Troquei'), mudar('andamento', 'Troquei')]);
  assert.equal((await textos()).length, 3, 'dois toques, uma resposta');

  // o administrador corrige a última nos dois lugares
  const admin = pessoa();
  await garantirAdmin(db, { celular: '11955555555', senha: '9876' });
  await admin('POST', '/entrar', { celular: '11955555555', senha: '9876' });
  await admin('PUT', `/admin/reclamacoes/${id}`, { resposta: 'Troquei a torneira' });
  assert.deepEqual([(await textos()).at(-1), (await ver()).resposta], ['Troquei a torneira', 'Troquei a torneira']);
  await admin('PUT', `/admin/reclamacoes/${id}`, { resposta: '' });
  assert.deepEqual([(await textos()).length, (await ver()).resposta], [2, 'Só consigo na sexta']);
});

test('problemas respondidos antes do histórico entram uma vez só', async () => {
  const pasta = mkdtempSync(join(tmpdir(), 'kitnet-'));
  try {
    let b = await abrirBanco({ url: '', pasta });
    await basico(b);
    await b.q('drop table respostas'); // o banco como era
    await b.q("insert into reclamacoes (locacao_id, assunto, situacao, resposta) values (1,'Luz','resolvida','Troquei a lâmpada'), (1,'Água','aberta',null)");
    for (let i = 0; i < 2; i++) { // liga o app duas vezes
      await b.fechar();
      b = await abrirBanco({ url: '', pasta });
      assert.deepEqual(await b.q('select reclamacao_id, texto, criado_em from respostas'), [{ reclamacao_id: 1, texto: 'Troquei a lâmpada', criado_em: null }]);
    }
    await b.fechar();
  } finally { rmSync(pasta, { recursive: true, force: true }); }
});

test('fotos da unidade: até 6, a principal primeiro, e apagar remove o arquivo', async () => {
  const fotos = async (p = ninguem) => { const u = (await p('GET', '/unidades')).j.find((x) => x.id === 4); return [u.foto_id, u.fotos]; };
  const por = () => gestor('PUT', '/unidades/4/fotos', JPG);
  assert.deepEqual(await fotos(), [null, []]);
  await soGestor('PUT', '/unidades/4/fotos', JPG);
  assert.equal((await gestor('PUT', '/unidades/4/fotos', PDF)).status, 400);
  assert.equal((await gestor('PUT', '/unidades/999/fotos', JPG)).status, 404);
  const ids = [];
  for (let i = 0; i < 4; i++) ids.push((await por()).j.id);
  assert.deepEqual(await fotos(), [ids[0], ids]);
  const juntas = await Promise.all([por(), por(), por()]);
  assert.deepEqual(juntas.map((r) => r.status).sort(), [200, 200, 409], 'nem com toques juntos passa de 6');
  const [, seis] = await fotos();
  assert.equal(seis.length, 6);
  assert.equal((await ninguem('GET', `/arquivos/${seis[5]}`)).status, 200, 'quem está escolhendo vê todas');

  await soGestor('DELETE', `/unidades/4/fotos/${seis[1]}`);
  const apagar = (f, u = 4) => gestor('DELETE', `/unidades/${u}/fotos/${f}`);
  assert.equal((await apagar(seis[1], 5)).status, 404, 'foto de outra unidade');
  const [doc] = (await locacao(1)).cobrancas.filter((c) => c.comprovante_id);
  assert.equal((await apagar(doc.comprovante_id)).status, 404, 'por aqui não se apaga outro arquivo');
  assert.equal((await apagar(seis[1])).status, 200);
  assert.equal((await apagar(seis[1])).status, 404);
  assert.equal((await apagar(seis[0])).status, 200);
  assert.deepEqual(await fotos(), [seis[2], seis.slice(2)], 'a próxima vira a principal');
  // "Usar como principal" troca as duas de lugar, sem apagar nada
  const principal = (f, p = gestor, u = 4) => p('PUT', `/unidades/${u}/fotos/${f}/principal`);
  await soGestor('PUT', `/unidades/4/fotos/${seis[4]}/principal`);
  assert.deepEqual([(await principal(seis[4], gestor, 5)).status, (await principal(doc.comprovante_id)).status, (await principal(seis[1])).status], [404, 404, 404]);
  for (let i = 0; i < 2; i++) assert.equal((await principal(seis[4])).status, 200);
  assert.deepEqual(await fotos(), [seis[4], [seis[4], seis[3], seis[2], seis[5]]]);
  assert.equal((await principal(seis[2])).status, 200);
  assert.deepEqual(await fotos(), [seis[2], [seis[2], seis[3], seis[4], seis[5]]]);
  const nova = (await gestor('PUT', '/unidades/4/foto', JPG)).j.foto_id;
  assert.deepEqual(await fotos(), [nova, [nova, ...seis.slice(3)]], 'trocar a principal mantém as outras');
  for (const f of (await fotos())[1]) assert.equal((await apagar(f)).status, 200);
  assert.deepEqual(await fotos(), [null, []]);
  for (const f of [...seis, nova]) assert.equal(await existe(f), 0);
});

test('avisar a saída: o inquilino escolhe o dia, pode desistir, e nada termina sozinho', async () => {
  const avisar = (data, p = maria) => p('PUT', '/locacoes/1/aviso-saida', { data });
  const ver = async () => { const l = await locacao(1, maria); return [l.situacao, l.aviso_saida_em, l.saida_em, l.quer_renovar]; };
  const dia = somaDias(hoje(), 20);
  assert.deepEqual([(await avisar(dia, ninguem)).status, (await avisar(dia, beto)).status, (await avisar(dia, gestor)).status], [401, 404, 403]);
  for (const d of [somaDias(hoje(), -1), somaDias(hoje(), 400), '2027-02-30', '', undefined, 5]) assert.equal((await avisar(d)).status, 400, String(d));
  assert.deepEqual(await ver(), ['ativa', null, null, null]);

  await gestor('POST', '/locacoes/1/renovar', { meses: 6, valor_centavos: 80000, multa_centavos: 80000 });
  const proximos = async () => (await gestor('GET', '/evolucao')).j.proximos.reduce((t, m) => t + m.contrato + m.se_renovar, 0);
  const antes = await proximos();
  assert.equal((await avisar(dia)).status, 200);
  assert.deepEqual(await ver(), ['ativa', hoje(), dia, 'nao']);
  assert.equal((await locacao(1)).renovacao, null, 'a renovação aberta é cancelada');
  assert.ok(await proximos() < antes, 'os meses depois da saída não são esperados');
  const painel = (await gestor('GET', '/painel')).j;
  assert.deepEqual(painel.saidas, [{ id: 1, inquilino: 'Maria Exemplo', unidade: 'Kitnet 1', saida_em: dia, aviso_saida_em: hoje() }]);
  assert.ok(!painel.renovar.some((l) => l.id === 1));
  const conta = (await maria('GET', `/locacoes/1/saida?data=${dia}`)).j;
  assert.ok(conta.multa > 0 && conta.multa === conta.debitos.find((d) => /Multa/.test(d.texto)).valor);

  assert.equal((await avisar(hoje())).status, 200, 'pode mudar, até para hoje');
  assert.equal((await avisar(null)).status, 200);
  assert.deepEqual(await ver(), ['ativa', null, null, null]);
  await avisar(dia);
  await maria('PUT', '/locacoes/1/quer-renovar', { quer: true });
  assert.deepEqual(await ver(), ['ativa', null, null, 'sim'], 'quem quer continuar não vai mais sair');
  await db.q('update locacoes set quer_renovar = null where id = 1');

  const l = { tipo: 'kitnet', inicio: '2026-01-10', meses: 6 };
  assert.equal(avisoCurto(l, '2026-07-10', '2026-07-01'), false, 'até o fim do prazo');
  assert.deepEqual(['2026-07-11', '2026-07-10'].map((a) => avisoCurto(l, '2026-08-09', a)), [true, false], '29 e 30 dias');
  assert.equal(avisoCurto({ ...l, tipo: 'box' }, '2026-08-09', '2026-08-01'), false);
});

test('vistoria: o gestor coloca e apaga, a pessoa só vê as dela', async () => {
  const por = (momento, id = 1, arq = JPG) => gestor('PUT', `/locacoes/${id}/vistoria/${momento}`, arq);
  await soGestor('PUT', '/locacoes/1/vistoria/entrada', JPG);
  assert.deepEqual([(await por('meio')).status, (await por('entrada', 1, PDF)).status, (await por('entrada', 999)).status], [400, 400, 404]);
  const a = (await por('entrada')).j.id, b = (await por('saida')).j.id;
  await soGestor('PUT', `/vistoria/${a}`, { observacao: 'x' });
  await soGestor('DELETE', `/vistoria/${a}`);
  assert.equal((await gestor('PUT', `/vistoria/${a}`, { observacao: ' Risco na porta ' })).status, 200);
  const fotos = (await locacao(1, maria)).vistoria;
  assert.deepEqual(fotos.map((f) => [f.id, f.momento, f.observacao]), [[a, 'entrada', 'Risco na porta'], [b, 'saida', '']]);
  const arquivo = (p) => p('GET', `/arquivos/${fotos[0].arquivo_id}`);
  assert.deepEqual([(await arquivo(maria)).status, (await arquivo(gestor)).status, (await arquivo(beto)).status, (await arquivo(ninguem)).status], [200, 200, 404, 404]);
  assert.equal((await gestor('DELETE', `/vistoria/${b}`)).status, 200);
  assert.equal((await gestor('DELETE', `/vistoria/${b}`)).status, 404);
  assert.deepEqual([await existe(fotos[1].arquivo_id), (await locacao(1)).vistoria.length], [0, 1]);
  assert.equal((await por('saida', 2)).status, 200, 'aluguel encerrado ainda recebe fotos');

  // antes de assinar não dá; se o pedido é encerrado, as fotos vão embora
  const { id } = (await beto('POST', '/locacoes', { unidade_id: 6 })).j;
  assert.equal((await por('entrada', id)).status, 409);
  await db.q("update locacoes set situacao = 'conferir' where id = $1", [id]);
  assert.equal((await por('entrada', id)).status, 200);
  const [f] = (await locacao(id, beto)).vistoria;
  assert.equal((await gestor('POST', `/locacoes/${id}/cancelar`, {})).status, 200);
  assert.deepEqual([await existe(f.arquivo_id), await quantos('fotos_vistoria where locacao_id = $1', [id])], [0, 0]);
});

test('dia do vencimento: contrato, cobranças, luz, renovação e próximos meses usam o dia escolhido', async () => {
  // Começou há 2 meses e 10 dias. O dia escolhido é um dia antes do dia do início, então cada mês vence quase um mês depois.
  const inicio = `${somaMeses(somaDias(hoje(), -10), -2).slice(0, 8)}20`, dia = 19;
  const { id } = (await beto('POST', '/locacoes', { unidade_id: 7 })).j;
  await mandarDocumentos(beto, id);
  await beto('POST', `/locacoes/${id}/enviar`, {});
  await db.q('update unidades set cota_kwh = 10 where id = 7');
  const termos = { inicio, meses: 12, valor_centavos: 30000, caucao_centavos: 30000, multa_centavos: 30000 };
  const aprovar = (dia_vencimento) => gestor('POST', `/locacoes/${id}/aprovar`, { ...termos, dia_vencimento });
  for (const d of [0, 29, 5.5, '5']) assert.equal((await aprovar(d)).status, 400, String(d));
  const br = (d) => d.split('-').reverse().join('/');
  assert.equal((await aprovar(undefined)).status, 200);
  assert.ok((await locacao(id)).contrato_texto.includes(`todo dia 20. O primeiro vencimento é em ${br(somaMeses(inicio, 1))}`), 'sem escolher, como antes');
  assert.equal((await aprovar(dia)).status, 200);
  const venc = (i) => `${somaMeses(inicio, i + 1).slice(0, 8)}19`;
  assert.ok((await locacao(id)).contrato_texto.includes(`todo dia 19. O primeiro vencimento é em ${br(venc(1))}`));

  await gestor('PUT', `/locacoes/${id}/assinado`, JPG);
  assert.equal((await gestor('POST', `/locacoes/${id}/ativar`, { ja_pagos: true })).status, 200);
  const alugueis = async () => (await locacao(id)).cobrancas.filter((c) => c.tipo === 'aluguel');
  const lista = await alugueis();
  assert.ok(lista.length >= 1);
  for (const [i, c] of lista.entries()) {
    assert.deepEqual([c.periodo_inicio, c.periodo_fim, c.vencimento], [somaMeses(inicio, i), somaMeses(inicio, i + 1), venc(i + 1)]);
    assert.equal(c.situacao, c.vencimento < hoje() ? 'paga' : 'aberta', 'só o que venceu entra como já pago');
  }
  await gestor('GET', '/painel');
  assert.equal((await alugueis()).length, lista.length, 'abrir de novo não repete');

  await gestor('POST', `/locacoes/${id}/leitura`, { medidor: 100, data: inicio });
  const luz = await gestor('POST', `/locacoes/${id}/leitura`, { medidor: 900 });
  assert.ok(luz.j.valor > 0);
  const contaLuz = (await locacao(id)).cobrancas.find((c) => c.tipo === 'luz').vencimento;
  assert.equal(contaLuz, [1, 2, 3, 4].map(venc).find((v) => v >= somaDias(hoje(), 5)), 'a luz vence junto com o aluguel');

  // Próximos meses: um aluguel por mês. O último do contrato vence depois do fim do prazo, mas é do contrato.
  await db.q('update locacoes set meses = 4 where id = $1', [id]);
  const { proximos } = (await gestor('GET', '/evolucao?tipo=box')).j;
  const doPrazo = [1, 2, 3, 4].map((i) => venc(i).slice(0, 7));
  for (const m of proximos) assert.deepEqual([m.contrato, m.se_renovar], doPrazo.includes(m.mes) ? [30000, 0] : [0, 30000], m.mes);

  assert.equal((await gestor('POST', `/locacoes/${id}/renovar`, { meses: 6, valor_centavos: 33000, multa_centavos: 30000 })).status, 200);
  const termo = (await locacao(id)).renovacao;
  assert.deepEqual([termo.inicio, termo.fim], [somaMeses(inicio, 4), somaMeses(inicio, 10)]);
  assert.ok(termo.contrato_texto.includes(`todo dia 19. O primeiro vencimento com este valor é em ${br(venc(5))}`));
});

test('quem já mora: o gestor cadastra, a pessoa entra com a senha sorteada, e o caminho segue normal', async () => {
  const dados = { unidade_id: 5, nome: 'Rosa Inventada', celular: '(11) 93333-3333', cpf: '390.533.447-05' };
  const cadastrar = (x = {}) => gestor('POST', '/moradores', { ...dados, ...x });
  await soGestor('POST', '/moradores', dados);
  for (const [x, campo] of [[{ nome: 'R' }, 'nome'], [{ celular: '123' }, 'celular'], [{ cpf: '111' }, 'cpf'], [{ unidade_id: 999 }, 'unidade_id']]) assert.deepEqual([(await cadastrar(x)).status, (await cadastrar(x)).j.campo], [400, campo]);
  assert.deepEqual([(await cadastrar({ unidade_id: 1 })).status, await quantos("usuarios where celular = '11933333333'")], [409, 0], 'unidade ocupada');

  // celular de outra pessoa, ou do gestor: a conta que existe não muda
  const conta = async (c) => (await db.q('select * from usuarios where celular = $1', [c]))[0];
  for (const c of ['11900000002', '11900000001']) {
    const antes = await conta(c), n = await quantos('locacoes');
    const r = await cadastrar({ celular: c });
    assert.deepEqual([r.status, r.j.campo], [409, 'celular']);
    assert.deepEqual([await conta(c), await quantos('locacoes')], [antes, n]);
  }
  // dois toques juntos: um cadastro só
  const dois = await Promise.all([cadastrar(), cadastrar({ celular: '11933333334' })]);
  assert.deepEqual(dois.map((r) => r.status).sort(), [200, 409]);
  assert.equal(await quantos("usuarios where nome = 'Rosa Inventada'"), 1, 'quem perdeu não deixa conta solta');
  const { id, senha } = dois.find((r) => r.status === 200).j;
  assert.match(senha, /^\d{6}$/);

  const rosa = pessoa(), celular = (await locacao(id)).celular;
  assert.equal((await rosa('POST', '/entrar', { celular, senha })).status, 200);
  const l = await locacao(id, rosa);
  assert.deepEqual([l.situacao, l.tem_documentos, l.documentos.length], ['analise', false, 0]);
  const inicio = somaMeses(somaDias(hoje(), -5), -3);
  assert.equal((await gestor('POST', `/locacoes/${id}/aprovar`, { inicio, meses: 12, valor_centavos: 72000, caucao_centavos: 72000, multa_centavos: 72000 })).status, 200);
  assert.match((await locacao(id, rosa)).contrato_texto, /Rosa Inventada, CPF 390\.533\.447-05/);
  await gestor('PUT', `/locacoes/${id}/assinado`, JPG);
  assert.equal((await gestor('POST', `/locacoes/${id}/ativar`, { ja_pagos: true })).status, 200);
  const { cobrancas } = await locacao(id, rosa);
  assert.equal(cobrancas.filter((c) => c.situacao === 'paga').length, 4, 'caução e 3 aluguéis');
  assert.ok(cobrancas.every((c) => c.situacao === 'paga' || c.vencimento >= hoje()));
  const { linhas } = (await gestor('GET', `/relatorio?mes=${somaMeses(inicio, 1).slice(0, 7)}`)).j;
  assert.equal(linhas.find((x) => x.nome === 'Rosa Inventada').forma, 'pago antes do app', 'o relatório do mês passado muda e diz por quê');
});

test('gastos: só o gestor anota, corrige e apaga, e o caução e a contadora ficam de fora', async () => {
  const dados = { unidade_id: 1, data: hoje(), tipo: 'conserto', descricao: 'Torneira', valor_centavos: 15000 };
  for (const [m, c, b] of [['GET', '/gastos'], ['POST', '/gastos', dados], ['PUT', '/gastos/1', dados], ['DELETE', '/gastos/1']]) await soGestor(m, c, b);
  const mes = hoje().slice(0, 7), ver = async () => (await gestor('GET', '/gastos')).j;
  const relatorio = async () => (await gestor('GET', `/relatorio?mes=${mes}`)).j;
  const [antes, rel] = [await ver(), await relatorio()];
  assert.equal(antes.meses.at(-1).recebido, rel.total, 'o mesmo recebido do relatório, sem caução');
  for (const x of [{ valor_centavos: 0 }, { valor_centavos: null }, { data: somaDias(hoje(), 1) }, { data: '' }, { tipo: 'x' }, { tipo: 'toString' }, { unidade_id: 999 }, { unidade_id: '1' }]) assert.equal((await gestor('POST', '/gastos', { ...dados, ...x })).status, 400, JSON.stringify(x));
  const erro = async (x) => { const { j } = await gestor('POST', '/gastos', { ...dados, ...x }); return [j.campo, j.erro]; };
  for (const v of [null, 0, 'x']) assert.deepEqual(await erro({ valor_centavos: v }), ['valor', 'Confira o valor do gasto. Escreva quanto foi, como 150,00.']);
  assert.match((await erro({ data: somaDias(hoje(), 1) })).join(), /^data,Esse dia ainda não chegou/);
  assert.match((await erro({ data: '' })).join(), /^data,Confira o dia/);

  const { id } = (await gestor('POST', '/gastos', dados)).j;
  const geral = (await gestor('POST', '/gastos', { ...dados, unidade_id: null, tipo: 'imposto', descricao: '', valor_centavos: 9000 })).j.id;
  let d = await ver();
  const k1 = (x) => x.meses.at(-1).unidades.find((u) => u.id === 1);
  assert.deepEqual([d.meses.at(-1).gasto, d.meses.at(-1).geral, k1(d).gasto, k1(antes).sobra - k1(d).sobra], [24000, 9000, 15000, 15000]);
  assert.equal(d.meses.at(-1).sobra, rel.total - 24000);
  assert.deepEqual(await relatorio(), rel);

  assert.equal((await gestor('PUT', `/gastos/${id}`, { ...dados, valor_centavos: 20000 })).status, 200);
  assert.equal(k1(await ver()).gasto, 20000);
  assert.deepEqual([(await gestor('PUT', '/gastos/999', dados)).status, (await gestor('DELETE', '/gastos/999')).status], [404, 404]);
  for (const g of [id, geral]) assert.equal((await gestor('DELETE', `/gastos/${g}`)).status, 200);
  d = await ver();
  assert.deepEqual([d.lista, d.meses, d.total], [[], antes.meses, antes.total]);
});
