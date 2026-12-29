import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirBanco } from '../server/db.js';
import { criarApp } from '../server/app.js';
import { ano, basico } from '../server/dados-exemplo.js';
import { hoje } from '../server/calculos.js';

let db, srv, ler;
before(async () => {
  db = await abrirBanco({ url: '', pasta: 'memory://' });
  await basico(db);
  await ano(db); // qualquer passo recusado pelo app derruba o teste
  srv = criarApp(db).app.listen(0);
  const url = `http://localhost:${srv.address().port}/api`;
  ler = async (celular, caminho) => {
    const e = await fetch(`${url}/entrar`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ celular, senha: '123456' }) });
    return fetch(url + caminho, { headers: { cookie: e.headers.get('set-cookie').split(';')[0] } });
  };
});
after(async () => { srv?.closeAllConnections(); srv?.close(); await db.fechar(); });

test('evolução: um ano de movimento bate com os outros relatórios', async () => {
  const gestor = async (c) => (await ler('11900000001', c)).json();
  const e = await gestor('/evolucao');
  assert.equal(e.meses.length, 12);
  assert.equal(e.meses.at(-1).mes, hoje().slice(0, 7));
  for (const m of e.meses) {
    const r = await gestor(`/relatorio?mes=${m.mes}`);
    assert.deepEqual([m.recebido, m.luz], [r.total, r.luz], `recebido em ${m.mes}`);
    assert.ok(m.alugadas <= e.total);
  }
  assert.equal(e.unidades.reduce((t, u) => t + u.recebido, 0), e.meses.reduce((t, m) => t + m.recebido, 0), 'por unidade soma o mesmo que por mês');
  assert.equal(e.devedores.reduce((t, l) => t + l.valor, 0), e.atrasado, 'os nomes atrasados somam o total');
  assert.ok(e.unidades.every((u) => u.meses <= 12));
  const painel = await gestor('/painel');
  assert.deepEqual([e.atrasado, e.meses.at(-1).recebido], [painel.atrasado, painel.recebido], 'igual à tela de início');
  const ativas = (await gestor('/locacoes')).filter((l) => l.situacao === 'ativa');
  assert.deepEqual([e.alugadas, e.meses.at(-1).alugadas, e.por_mes], [ativas.length, ativas.length, ativas.reduce((t, l) => t + l.valor_centavos, 0)]);
  assert.ok(e.atrasado > 0 && e.terminam.length > 0 && e.meses.some((m) => m.luz > 0), 'a simulação tem atraso, contrato no fim e luz');

  const pdf = Buffer.from(await (await ler('11900000001', '/evolucao?formato=pdf')).arrayBuffer());
  assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
  assert.equal((await ler('11900000002', '/evolucao')).status, 403, 'inquilino não vê');
});
