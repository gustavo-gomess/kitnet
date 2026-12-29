import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { abrirBanco } from '../server/db.js';
import { criarApp } from '../server/app.js';
import { basico } from '../server/dados-exemplo.js';
import { hoje, mesesAteRenovar, multaSaida, somaDias, somaMeses, valorNoMes } from '../server/calculos.js';

let db, app, srv, gestor, maria;
const PDF = Buffer.from('%PDF-1.4 /ByteRange [0 1 2 3] /Contents <00> /adbe.pkcs7.detached');
before(async () => {
  db = await abrirBanco({ url: '', pasta: 'memory://' });
  await basico(db);
  app = criarApp(db);
  srv = app.app.listen(0);
  const entrar = async (celular) => {
    let cookie = '';
    const chamar = async (metodo, caminho, corpo) => {
      const bin = Buffer.isBuffer(corpo);
      const r = await fetch(`http://localhost:${srv.address().port}/api${caminho}`, { method: metodo, headers: { cookie, 'content-type': bin ? 'application/octet-stream' : 'application/json' }, body: bin ? corpo : corpo && JSON.stringify(corpo) });
      if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
      return { status: r.status, j: await r.json() };
    };
    await chamar('POST', '/entrar', { celular, senha: '123456' });
    return chamar;
  };
  [gestor, maria] = [await entrar('11900000001'), await entrar('11900000002')];
});
after(async () => { srv?.closeAllConnections(); srv?.close(); await db.fechar(); });

test('contas da renovação', () => {
  const l = { inicio: '2026-01-31', meses: 18, meses_antes: 6, valor_antes: 80000, valor_centavos: 90000, multa_centavos: 90000 };
  assert.deepEqual([valorNoMes(l, '2026-06-30'), valorNoMes(l, '2026-07-31')], [80000, 90000]);
  assert.equal(multaSaida(l, '2026-07-31').valor, 90000, 'no começo do novo prazo, multa cheia');
  assert.equal(multaSaida(l, '2026-07-01').valor, 90000, 'nunca passa da cheia');
  assert.equal(multaSaida(l, '2027-07-31').valor, 0);
  assert.equal(mesesAteRenovar({ inicio: '2026-01-10', meses: 6 }, '2026-06-01'), 6);
  assert.equal(mesesAteRenovar({ inicio: '2026-01-10', meses: 6 }, '2026-09-11'), 9, 'já vencido: próximo vencimento');
});

test('renovar pelo app, com os avisos pelo WhatsApp', async () => {
  const enviados = [];
  let recusar = false;
  const meta = http.createServer((req, res) => { let b = ''; req.on('data', (x) => { b += x; }).on('end', () => {
    if (recusar) { res.statusCode = 400; return res.end('{"error":{"message":"modelo não aprovado"}}'); }
    const m = JSON.parse(b); enviados.push([m.template.name, ...m.template.components[0].parameters.map((p) => p.text)]); res.end('{}');
  }); }).listen(0);
  Object.assign(process.env, { WHATSAPP_TOKEN: 't', WHATSAPP_NUMERO_ID: '99', WHATSAPP_URL: `http://localhost:${meta.address().port}` });
  const nomes = () => enviados.map((x) => x[0]);
  const ver = async () => (await maria('GET', '/locacoes/1')).j;
  const post = (p, etapa, corpo = {}) => p('POST', `/locacoes/1/renovacao/${etapa}`, corpo);
  try {
    // Faltam 4 dias para o fim do contrato de 3 meses, e o próximo aluguel vence no fim dele.
    await db.q('update locacoes set meses = 3 where id = 1');
    const fim = somaDias(hoje(), 4);
    let l = await ver();
    assert.deepEqual([l.fim, l.terminando, l.quer_renovar], [fim, true, null]);
    await app.avisosDoDia(10);
    assert.deepEqual(enviados.find((x) => x[0] === 'contrato_terminando').slice(1, 3), ['Maria', 'Kitnet 1']);
    const n = enviados.length;
    await app.avisosDoDia(11);
    assert.equal(enviados.length, n, 'não repete');

    assert.equal((await gestor('PUT', '/locacoes/1/quer-renovar', { quer: true })).status, 403);
    assert.equal((await maria('PUT', '/locacoes/1/quer-renovar', { quer: true })).status, 200);
    assert.equal((await gestor('GET', '/painel')).j.renovar[0].quer_renovar, 'sim');
    await app.avisosDoDia(11);
    assert.deepEqual(enviados.at(-1).slice(0, 2), ['resumo_do_dia', 'Carlos']);
    assert.match(enviados.at(-1)[2], /1 renovação/);
    const termos = { meses: 12, valor_centavos: 90000, multa_centavos: 90000 };
    assert.equal((await maria('POST', '/locacoes/1/renovar', termos)).status, 403);
    assert.equal((await gestor('POST', '/locacoes/1/renovar', { ...termos, meses: 0 })).status, 400);
    assert.equal((await gestor('POST', '/locacoes/1/renovar', { ...termos, valor_centavos: 20000 })).status, 400, 'caução passa de 3 aluguéis');
    assert.deepEqual((await gestor('POST', '/locacoes/1/renovar', { ...termos, so_conferir: true })).j, { inicio: fim, fim: somaMeses(l.inicio, 15) });
    assert.equal((await ver()).renovacao, null, 'só conferir não cria');

    recusar = true; // a mensagem não sai, mas a renovação é criada
    assert.equal((await gestor('POST', '/locacoes/1/renovar', termos)).status, 200);
    assert.match((await gestor('GET', '/avisos')).j.lista.find((x) => x.modelo === 'renovacao_pronta').erro, /modelo não aprovado/);
    assert.equal((await gestor('POST', '/avisos/teste', {})).status, 502);
    recusar = false;
    await app.avisosDoDia(12);
    assert.deepEqual(enviados.at(-1).slice(0, 3), ['renovacao_pronta', 'Maria', 'Kitnet 1'], 'tenta de novo sozinho');

    l = await ver();
    assert.match(l.renovacao.contrato_texto, /900,00 por mês/);
    assert.ok(!/\{\{/.test(l.renovacao.contrato_texto));
    assert.equal(l.valor_atual, 80000, 'nada muda antes de confirmar');
    assert.equal((await maria('PUT', '/locacoes/1/renovacao/assinado', Buffer.from('%PDF-1.4 sem nada'))).status, 400);
    assert.equal((await maria('PUT', '/locacoes/1/renovacao/assinado', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9]))).status, 400, 'foto não vale');
    assert.equal((await post(gestor, 'concluir')).status, 409, 'ainda não assinou');
    assert.equal((await maria('PUT', '/locacoes/1/renovacao/assinado', PDF)).status, 200);
    assert.equal((await post(gestor, 'devolver', { motivo: 'Faltou a última página' })).status, 200);
    assert.equal((await ver()).renovacao.motivo, 'Faltou a última página');
    await maria('PUT', '/locacoes/1/renovacao/assinado', PDF);
    assert.equal((await post(maria, 'concluir')).status, 403);
    // um aluguel do novo prazo que já tinha sido criado com o valor antigo
    await db.q("insert into cobrancas (locacao_id,tipo,descricao,periodo_inicio,periodo_fim,vencimento,valor_centavos) values (1,'aluguel','Adiantado',$1,$2,$2,80000) on conflict (locacao_id,tipo,vencimento) do nothing", [fim, somaMeses(l.inicio, 4)]);
    assert.equal((await post(gestor, 'concluir')).status, 200);
    assert.equal((await post(gestor, 'concluir')).status, 409, 'dois toques não renovam duas vezes');

    l = await ver();
    assert.deepEqual([l.fim, l.valor_atual, l.valor_centavos, l.renovado_de, l.terminando, l.quer_renovar], [somaMeses(l.inicio, 15), 80000, 90000, fim, false, null]);
    const aluguel = (v) => l.cobrancas.find((c) => c.tipo === 'aluguel' && c.vencimento === v).valor_centavos;
    assert.deepEqual([aluguel(fim), aluguel(somaMeses(l.inicio, 4))], [80000, 90000], 'o mês do prazo antigo fica com o valor antigo');
    assert.equal(l.renovacoes.length, 1);
    assert.equal((await gestor('GET', '/evolucao')).j.por_mes, 80000);
    assert.equal((await gestor('POST', '/locacoes/1/renovar', termos)).status, 409, 'já renovado');
    assert.ok(['assinar_de_novo', 'contrato_confirmado', 'resumo_do_dia'].every((m) => nomes().includes(m)));

    const c = l.cobrancas.find((x) => x.vencimento === fim);
    await maria('POST', `/cobrancas/${c.id}/informar`, {});
    await gestor('POST', `/cobrancas/${c.id}/nao-caiu`, {});
    await gestor('POST', `/cobrancas/${c.id}/receber`, {});
    assert.deepEqual(nomes().slice(-2), ['pagamento_nao_achado', 'pagamento_recebido']);
    const { id } = (await maria('POST', '/locacoes/1/reclamacoes', { assunto: 'Água', descricao: 'pinga' })).j;
    await gestor('PUT', `/reclamacoes/${id}`, { situacao: 'andamento', resposta: 'Vou amanhã' });
    await gestor('PUT', `/reclamacoes/${id}`, { situacao: 'resolvida', resposta: 'Vou amanhã' });
    assert.equal(nomes().filter((x) => x === 'problema_respondido').length, 1, 'mesma resposta não avisa duas vezes');

    // o novo prazo começou: dá para renovar de novo, e quem desiste cancela o contrato novo
    await db.q('update locacoes set meses = 3, meses_antes = 0 where id = 1');
    await gestor('POST', '/locacoes/1/renovar', termos);
    await maria('PUT', '/locacoes/1/quer-renovar', { quer: false });
    l = await ver();
    assert.deepEqual([l.renovacao, l.quer_renovar], [null, 'nao']);
    await gestor('POST', '/locacoes/1/renovar', termos);
    const s = (await gestor('POST', '/locacoes/1/encerrar', {})).j;
    assert.ok(s.saldo > 0);
    assert.equal((await ver()).renovacao, null, 'encerrar cancela a renovação');
    assert.equal((await gestor('GET', '/painel')).j.devolver.length, 1);
    assert.equal((await maria('POST', '/locacoes/1/devolvi', {})).status, 403);
    await gestor('POST', '/locacoes/1/devolvi', {});
    assert.equal((await ver()).devolvido_em, hoje());
    assert.equal((await gestor('GET', '/painel')).j.devolver.length, 0);
  } finally {
    for (const k of ['WHATSAPP_TOKEN', 'WHATSAPP_NUMERO_ID', 'WHATSAPP_URL']) delete process.env[k];
    meta.closeAllConnections(); meta.close();
  }
});
