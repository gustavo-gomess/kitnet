import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { abrirBanco } from '../server/db.js';
import { criarApp, garantirGestor } from '../server/app.js';
import { hoje, somaDias, somaMeses } from '../server/calculos.js';

let db, srv, url, falso;
const pedidosAsaas = [];
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
const PDF = Buffer.from('%PDF-1.4 sem nada');
const PDF_ASSINADO = Buffer.from('%PDF-1.4 /ByteRange [0 1 2 3] /Contents <00>');

function pessoa() {
  let cookie = '';
  return async (metodo, caminho, corpo, cab = {}) => {
    const bin = Buffer.isBuffer(corpo);
    const r = await fetch(url + caminho, { method: metodo, headers: { cookie, 'content-type': bin ? 'application/octet-stream' : 'application/json', ...cab }, body: bin ? corpo : corpo && JSON.stringify(corpo) });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    const t = Buffer.from(await r.arrayBuffer());
    let j; try { j = JSON.parse(t); } catch { /* arquivo */ }
    return { status: r.status, j, t, h: r.headers };
  };
}
const gestor = pessoa(), ana = pessoa(), beto = pessoa(), ninguem = pessoa();

before(async () => {
  db = await abrirBanco(process.env.TESTE_DATABASE_URL ? { url: process.env.TESTE_DATABASE_URL } : { url: '', pasta: 'memory://' });
  await garantirGestor(db, { celular: '11900000001', senha: '123456' });
  srv = criarApp(db).app.listen(0);
  url = `http://localhost:${srv.address().port}/api`;
  // Asaas de mentira, no formato da documentação
  falso = http.createServer((req, res) => {
    let b = ''; req.on('data', (x) => { b += x; }).on('end', () => {
      const corpo = b ? JSON.parse(b) : null;
      pedidosAsaas.push({ m: req.method, u: req.url, corpo, chave: req.headers.access_token });
      const r = req.url.includes('/notifications') && req.method === 'GET' ? { data: [{ id: 'not_1', event: 'PAYMENT_DUEDATE_WARNING', scheduleOffset: 10 }, { id: 'not_0', event: 'PAYMENT_DUEDATE_WARNING', scheduleOffset: 0 }] }
        : req.url.includes('pixQrCode') ? { payload: 'PIXASAAS', encodedImage: 'AAAA' }
        : req.method === 'GET' ? { data: [] }
        : req.url === '/customers' ? { id: 'cus_1' } : req.url === '/payments' ? { id: `pay_${corpo.externalReference}`, bankSlipUrl: 'https://boleto' } : {};
      res.setHeader('content-type', 'application/json').end(JSON.stringify(r));
    });
  }).listen(0);
});
after(async () => { srv.closeAllConnections(); srv.close(); falso.closeAllConnections(); falso.close(); await db.fechar(); });

test('do anúncio ao fim do aluguel', async () => {
  assert.equal((await gestor('POST', '/entrar', { celular: '(11) 90000-0001', senha: '123456' })).j.papel, 'gestor');
  const k = (await gestor('POST', '/unidades', { tipo: 'kitnet', nome: 'K1', valor_centavos: 80000, caucao_centavos: 80000 })).j;
  assert.equal((await gestor('POST', '/unidades', { tipo: 'kitnet', nome: 'K2', valor_centavos: 80000, caucao_centavos: 240001 })).status, 400, 'caução acima de 3 aluguéis');

  await ana('POST', '/conta', { nome: 'Ana Teste', celular: '11911111111', senha: '111111' });
  await beto('POST', '/conta', { nome: 'Beto Teste', celular: '11922222222', senha: '222222' });
  const l = (await ana('POST', '/locacoes', { unidade_id: k.id })).j;
  const lb = (await beto('POST', '/locacoes', { unidade_id: k.id })).j;
  assert.equal((await ana('PUT', `/locacoes/${l.id}/cpf`, { cpf: '123' })).status, 400);
  assert.equal((await ana('POST', `/locacoes/${l.id}/enviar`, {})).status, 400, 'sem documentos não envia');
  for (const [p, id, cpf] of [[ana, l.id, '52998224725'], [beto, lb.id, '11144477735']]) {
    await p('PUT', `/locacoes/${id}/cpf`, { cpf });
    for (const d of ['frente', 'verso', 'renda']) assert.equal((await p('PUT', `/locacoes/${id}/documentos/${d}`, JPG)).status, 200);
  }
  assert.equal((await ana('PUT', `/locacoes/${l.id}/documentos/frente`, Buffer.from('<script>alert(1)</script>'))).status, 400, 'só foto ou PDF');
  assert.equal((await ana('POST', `/locacoes/${l.id}/enviar`, {})).status, 200);
  assert.equal((await beto('POST', `/locacoes/${lb.id}/enviar`, {})).status, 409, 'a unidade não pode ir para duas pessoas');

  // ninguém vê o que é dos outros
  const doc = (await gestor('GET', `/locacoes/${l.id}`)).j.documentos[0].arquivo_id;
  assert.equal((await gestor('GET', `/arquivos/${doc}`)).status, 200);
  for (const p of [beto, ninguem]) assert.equal((await p('GET', `/arquivos/${doc}`)).status, 404);
  assert.equal((await beto('GET', `/locacoes/${l.id}`)).status, 404);
  for (const [m, c] of [['GET', '/painel'], ['GET', '/ajustes'], ['PUT', '/ajustes'], ['GET', '/relatorio?mes=2027-01'], ['POST', '/unidades'], ['POST', `/locacoes/${l.id}/aprovar`], ['POST', `/locacoes/${l.id}/senha`], ['POST', `/locacoes/${l.id}/encerrar`], ['POST', `/locacoes/${l.id}/ativar`]]) {
    assert.equal((await ana(m, c, m === 'GET' ? undefined : {})).status, 403, `${m} ${c}`);
    assert.equal((await ninguem(m, c, m === 'GET' ? undefined : {})).status, 401, `${m} ${c}`);
  }

  const inicio = somaMeses(somaDias(hoje(), -3), -1); // um aluguel vencido há 3 dias
  const termos = { inicio, meses: 6, valor_centavos: 80000, caucao_centavos: 80000, multa_centavos: 80000 };
  assert.equal((await gestor('POST', `/locacoes/${l.id}/aprovar`, termos)).status, 400, 'precisa dos dados do dono');
  await gestor('PUT', '/ajustes', { nome: 'João Ação', documento: '529.982.247-25', whatsapp: '11900000001', pix_chave: 'a@b.c', cidade: 'São Paulo' });
  assert.equal((await gestor('POST', `/locacoes/${l.id}/aprovar`, termos)).status, 200);
  const contrato = (await ana('GET', `/locacoes/${l.id}`)).j.contrato_id;
  assert.equal((await ana('GET', `/arquivos/${contrato}`)).t.subarray(0, 5).toString(), '%PDF-');
  assert.equal((await ana('PUT', `/locacoes/${l.id}/assinado`, PDF)).status, 400, 'PDF sem assinatura');
  assert.equal((await ana('PUT', `/locacoes/${l.id}/assinado`, PDF_ASSINADO)).status, 200);
  assert.equal((await gestor('POST', `/locacoes/${l.id}/ativar`, {})).status, 200);
  assert.equal((await gestor('POST', `/locacoes/${l.id}/ativar`, {})).status, 409, 'dois toques não duplicam');

  // muitas telas abertas ao mesmo tempo não duplicam cobrança
  await Promise.all(Array.from({ length: 8 }, () => ana('GET', '/locacoes')));
  let v = (await ana('GET', `/locacoes/${l.id}`)).j;
  const caucao = v.cobrancas.find((c) => c.tipo === 'caucao');
  const alugueis = v.cobrancas.filter((c) => c.tipo === 'aluguel');
  assert.equal(alugueis.length, 2);
  assert.equal(alugueis[0].valor_hoje, Math.round(80000 * 1.021));
  assert.match((await ana('GET', `/cobrancas/${alugueis[0].id}/pagar`)).j.pix, /5406816\.80/);
  assert.equal((await beto('GET', `/cobrancas/${caucao.id}/pagar`)).status, 404);
  assert.equal((await ana('POST', `/cobrancas/${caucao.id}/receber`, {})).status, 403);
  await ana('POST', `/cobrancas/${caucao.id}/informar`, {});
  await gestor('POST', `/cobrancas/${caucao.id}/receber`, {});
  await gestor('POST', `/cobrancas/${alugueis[0].id}/receber`, {});
  assert.equal((await gestor('POST', `/cobrancas/${alugueis[0].id}/receber`, {})).status, 409);

  const rec = (await ana('POST', `/locacoes/${l.id}/reclamacoes`, { assunto: 'Água', descricao: 'pinga' })).j;
  assert.equal((await beto('PUT', `/reclamacoes/${rec.id}/foto`, JPG)).status, 404);
  assert.equal((await ana('PUT', `/reclamacoes/${rec.id}/foto`, JPG)).status, 200);
  await gestor('PUT', `/reclamacoes/${rec.id}`, { situacao: 'resolvida', resposta: 'feito' });

  const mes = hoje().slice(0, 7);
  const rel = (await gestor('GET', `/relatorio?mes=${mes}`)).j;
  assert.equal(rel.total, 81680, 'caução não é receita');
  assert.equal(rel.caucoes.length, 1);
  assert.match((await gestor('GET', `/relatorio?mes=${mes}&formato=csv`)).t.toString(), /816,80/);
  assert.equal((await gestor('GET', `/relatorio?mes=${mes}&formato=pdf`)).t.subarray(0, 5).toString(), '%PDF-');

  const conta = (await gestor('GET', `/locacoes/${l.id}/saida`)).j;
  assert.ok(conta.saldo > 0 && conta.saldo < 80000);
  assert.equal((await gestor('POST', `/locacoes/${l.id}/encerrar`, { data: somaDias(hoje(), 3) })).status, 400, 'não encerra no futuro');
  assert.equal((await gestor('POST', `/locacoes/${l.id}/encerrar`, {})).j.saldo, conta.saldo);
  assert.equal((await gestor('GET', `/relatorio?mes=${mes}`)).j.total, 81680 + conta.totalDebitos);
  assert.ok((await ninguem('GET', '/unidades')).j[0].livre, 'a kitnet volta a ficar livre');
  v = (await ana('GET', `/locacoes/${l.id}`)).j;
  assert.equal(v.cobrancas.filter((c) => c.situacao === 'aberta').length, 0);

  // agora o Beto consegue, e o gestor recusa: documentos somem
  assert.equal((await beto('POST', `/locacoes/${lb.id}/enviar`, {})).status, 200);
  const docB = (await gestor('GET', `/locacoes/${lb.id}`)).j.documentos[0].arquivo_id;
  await gestor('POST', `/locacoes/${lb.id}/cancelar`, { motivo: 'x' });
  assert.equal((await gestor('GET', `/arquivos/${docB}`)).status, 404);
});

test('senha: bloqueia depois de 5 erros e o gestor cria outra', async () => {
  const p = pessoa();
  for (let i = 0; i < 5; i++) assert.equal((await p('POST', '/entrar', { celular: '11922222222', senha: '000000' })).status, 401);
  assert.equal((await p('POST', '/entrar', { celular: '11922222222', senha: '222222' })).status, 429);
  const lista = (await gestor('GET', '/locacoes')).j;
  const { senha } = (await gestor('POST', `/locacoes/${lista.find((l) => l.inquilino === 'Beto Teste').id}/senha`, {})).j;
  assert.equal((await beto('GET', '/locacoes')).status, 401, 'as entradas antigas caem');
  assert.equal((await beto('POST', '/entrar', { celular: '11922222222', senha })).status, 200);
});

test('cadastros do gestor: confere antes de gravar', async () => {
  const salvar = (x) => gestor('PUT', '/ajustes', x);
  const antes = (await gestor('GET', '/ajustes')).j;
  for (const [campo, ruins] of Object.entries({
    nome: ['', '  '], documento: ['', '123', 'abc', '52998224724'], whatsapp: ['abc', '123', '+1 11 90000-0001 22'],
    pix_chave: ['abc', '1133334444', '12345678901', 'a@b', '+55 11 3333-4444', 'CPF 52998224725'], luz_preco: ['95', '10', '0', 'R$'],
  })) for (const v of ruins) {
    const r = await salvar({ cidade: 'Não Grava', [campo]: v });
    assert.deepEqual([r.status, r.j.campo], [400, campo], `${campo}: "${v}"`);
  }
  // o nome vem antes do erro e mesmo assim não é gravado
  assert.equal((await salvar({ nome: 'Pela Metade', luz_preco: 'abc' })).status, 400);
  assert.deepEqual((await gestor('GET', '/ajustes')).j, antes);

  for (const [campo, v, certo] of [
    ['documento', '11144477735', '111.444.777-35'], ['documento', '11222333000181', '11.222.333/0001-81'],
    ['whatsapp', '+55 11 90000-0001', '11900000001'], ['whatsapp', '(55) 90000-0001', '55900000001'],
    ['pix_chave', '529.982.247-25', '52998224725'], ['pix_chave', '11.222.333/0001-81', '11222333000181'],
    ['pix_chave', '(11) 90000-0001', '+5511900000001'], ['pix_chave', '+5511900000001', '+5511900000001'],
    ['pix_chave', '123E4567-e89b-12d3-a456-426614174000', '123e4567-e89b-12d3-a456-426614174000'], ['pix_chave', 'Dono@Exemplo.com.br', 'dono@exemplo.com.br'],
    ['luz_preco', 'R$ 0,95', '0.95'], ['luz_preco', '9,99', '9.99'], ['luz_preco', '', ''],
    ['modelo_box', 'Outro texto', 'Outro texto'], ['modelo_box', ' ', antes.modelo_box],
  ]) assert.equal((await salvar({ [campo]: v })).j[campo], certo, `${campo}: "${v}"`);
  await salvar(antes);

  const box = { tipo: 'box', nome: 'Box Único', valor_centavos: 30000, caucao_centavos: 0 };
  for (const cota_kwh of ['120 kWh', '100,5', 100.5, 'NaN', -1]) assert.equal((await gestor('POST', '/unidades', { ...box, cota_kwh })).status, 400, `cota ${cota_kwh}`);
  const u = (await gestor('POST', '/unidades', { ...box, cota_kwh: '120' })).j;
  assert.equal(u.cota_kwh, 120);
  assert.equal((await gestor('POST', '/unidades', { ...box, nome: 'BOX ÚNICO' })).status, 409, 'nome repetido');
  const mudar = (x) => gestor('PUT', `/unidades/${u.id}`, { ...box, cota_kwh: '', ...x });
  assert.equal((await mudar({ nome: 'k1' })).status, 409, 'nome repetido ao editar');
  assert.equal((await mudar({})).j.cota_kwh, null, 'vazio não cobra luz');

  const l = (await beto('POST', '/locacoes', { unidade_id: u.id })).j;
  for (const d of ['frente', 'verso']) await beto('PUT', `/locacoes/${l.id}/documentos/${d}`, JPG);
  assert.equal((await beto('POST', `/locacoes/${l.id}/enviar`, {})).status, 200);
  assert.equal((await mudar({ tipo: 'kitnet' })).status, 409, 'não troca o tipo com pedido aberto');
  assert.equal((await mudar({ descricao: 'Pintado' })).status, 200, 'o resto pode mudar');
  await gestor('POST', `/locacoes/${l.id}/cancelar`, {});
  assert.equal((await mudar({ tipo: 'kitnet' })).status, 200);
});

test('Asaas: cria boleto uma vez, avisa 5 dias antes e dá baixa sozinho', async () => {
  Object.assign(process.env, { ASAAS_API_KEY: 'chave', ASAAS_URL: `http://localhost:${falso.address().port}`, ASAAS_WEBHOOK_TOKEN: 'segredo' });
  const b = (await gestor('POST', '/unidades', { tipo: 'box', nome: 'B1', valor_centavos: 30000, caucao_centavos: 0 })).j;
  const l = (await ana('POST', '/locacoes', { unidade_id: b.id })).j;
  for (const d of ['frente', 'verso']) await ana('PUT', `/locacoes/${l.id}/documentos/${d}`, JPG);
  await ana('POST', `/locacoes/${l.id}/enviar`, {});
  await gestor('POST', `/locacoes/${l.id}/aprovar`, { inicio: hoje(), meses: 3, valor_centavos: 30000, caucao_centavos: 0, multa_centavos: 30000 });
  await gestor('PUT', `/locacoes/${l.id}/assinado`, JPG); // assinado no papel
  await gestor('POST', `/locacoes/${l.id}/ativar`, {});
  await ana('GET', '/locacoes');
  const criados = pedidosAsaas.filter((p) => p.m === 'POST' && p.u === '/payments');
  assert.equal(criados.length, 1);
  assert.equal(criados[0].chave, 'chave');
  assert.equal(criados[0].corpo.value, 300);
  assert.equal(pedidosAsaas.find((p) => p.m === 'PUT' && p.u === '/notifications/not_1').corpo.scheduleOffset, 5);
  const c = (await ana('GET', `/locacoes/${l.id}`)).j.cobrancas[0];
  const pagar = (await ana('GET', `/cobrancas/${c.id}/pagar`)).j;
  assert.equal(pagar.pix, 'PIXASAAS');
  assert.equal(pagar.boleto_url, 'https://boleto');
  const aviso = { event: 'PAYMENT_RECEIVED', payment: { id: c.asaas_id, value: 300, billingType: 'PIX', paymentDate: hoje() } };
  assert.equal((await ninguem('POST', '/webhook/asaas', aviso)).status, 401);
  for (let i = 0; i < 2; i++) assert.equal((await ninguem('POST', '/webhook/asaas', aviso, { 'asaas-access-token': 'segredo' })).status, 200);
  assert.equal((await ana('GET', `/locacoes/${l.id}`)).j.cobrancas[0].situacao, 'paga');
});

test('luz: leitura, cobrança, engano e saída', async () => {
  for (const k of ['ASAAS_API_KEY', 'ASAAS_URL', 'ASAAS_WEBHOOK_TOKEN']) delete process.env[k];
  const k = (await gestor('POST', '/unidades', { tipo: 'kitnet', nome: 'K9', valor_centavos: 80000, caucao_centavos: 80000, cota_kwh: 100 })).j;
  assert.equal(k.cota_kwh, 100);
  const l = (await ana('POST', '/locacoes', { unidade_id: k.id })).j;
  for (const d of ['frente', 'verso', 'renda']) await ana('PUT', `/locacoes/${l.id}/documentos/${d}`, JPG);
  await ana('POST', `/locacoes/${l.id}/enviar`, {});
  const inicio = somaDias(hoje(), -62);
  const termos = { inicio, meses: 6, valor_centavos: 80000, caucao_centavos: 80000, multa_centavos: 80000 };
  assert.equal((await gestor('POST', `/locacoes/${l.id}/aprovar`, termos)).status, 400, 'precisa do preço do kWh');
  assert.equal((await gestor('PUT', '/ajustes', { luz_preco: 'abc' })).status, 400);
  assert.equal((await gestor('PUT', '/ajustes', { luz_preco: '0,95' })).j.luz_preco, '0.95');
  await gestor('POST', `/locacoes/${l.id}/aprovar`, termos);
  assert.match((await ana('GET', `/locacoes/${l.id}`)).j.contrato_texto, /até 100 kWh por mês.*R\$ 0,95 por kWh/);
  await gestor('PUT', `/locacoes/${l.id}/assinado`, JPG);
  await gestor('POST', `/locacoes/${l.id}/ativar`, {});
  const ler = (medidor, x = {}) => gestor('POST', `/locacoes/${l.id}/leitura`, { medidor, ...x });
  assert.equal((await ana('POST', `/locacoes/${l.id}/leitura`, { medidor: 1 })).status, 403);
  assert.equal((await ana('GET', '/luz')).status, 403);
  assert.equal((await gestor('GET', '/painel')).j.luz, 1);
  assert.equal((await ler(500, { data: somaDias(hoje(), -30) })).j.inicial, true);
  assert.equal((await ler(499)).status, 400, 'medidor não anda para trás');
  assert.equal((await ler(null)).status, 400);
  assert.equal((await ler(660, { simular: true })).j.valor, 5700);
  assert.equal((await gestor('GET', `/locacoes/${l.id}`)).j.leituras.length, 1, 'simular não grava');
  const [a1, a2] = await Promise.all([ler(660), ler(660)]);
  assert.deepEqual([a1.status, a2.status].sort(), [200, 400], 'dois toques, uma conta');
  assert.equal((await gestor('GET', '/painel')).j.luz, 0);
  const luz = (await ana('GET', `/locacoes/${l.id}`)).j.cobrancas.filter((c) => c.tipo === 'luz');
  assert.equal(luz.length, 1);
  assert.ok(luz[0].faltam >= 5);
  const pagar = (await ana('GET', `/cobrancas/${luz[0].id}/pagar`)).j;
  assert.deepEqual([pagar.luz.usado, pagar.luz.cota, pagar.luz.preco], [160, 100, 0.95]);
  assert.match(pagar.pix, /540557\.00/);
  const saida = (await gestor('GET', `/locacoes/${l.id}/saida`)).j;
  assert.ok(saida.debitos.some((d) => d.valor === 5700), 'luz entra no acerto');
  await gestor('POST', `/locacoes/${l.id}/leitura/desfazer`, {});
  assert.equal((await ana('GET', `/locacoes/${l.id}`)).j.cobrancas.filter((c) => c.tipo === 'luz').length, 0);
  await ler(660);
  const c = (await ana('GET', `/locacoes/${l.id}`)).j.cobrancas.find((x) => x.tipo === 'luz');
  await gestor('POST', `/cobrancas/${c.id}/receber`, {});
  assert.equal((await gestor('POST', `/locacoes/${l.id}/leitura/desfazer`, {})).status, 400, 'paga não se desfaz');
  assert.equal((await gestor('GET', `/relatorio?mes=${hoje().slice(0, 7)}`)).j.luz, 5700);
});

test('recebeu diferente do cobrado, e avisos pelo WhatsApp uma vez só', async () => {
  const [l] = (await gestor('GET', '/locacoes')).j.filter((x) => x.unidade === 'K9');
  const ver = async () => (await gestor('GET', `/locacoes/${l.id}`)).j.cobrancas;
  const caucao = (await ver()).find((c) => c.tipo === 'caucao');
  await gestor('POST', `/cobrancas/${caucao.id}/receber`, { valor_centavos: 50000, cobrar_falta: true });
  let filha = (await ver()).find((c) => c.origem_id === caucao.id);
  assert.deepEqual([filha.tipo, filha.valor_centavos], ['caucao', 30000], 'a falta do caução continua caução');
  await gestor('POST', `/cobrancas/${caucao.id}/desfazer`, {});
  assert.ok(!(await ver()).some((c) => c.origem_id === caucao.id), 'desfazer apaga a diferença');
  await gestor('POST', `/cobrancas/${caucao.id}/receber`, { valor_centavos: 50000, cobrar_falta: true });
  filha = (await ver()).find((c) => c.origem_id === caucao.id);
  assert.equal((await gestor('GET', `/locacoes/${l.id}/saida`)).j.creditos.find((x) => x.texto.startsWith('Caução')).valor, 50000, 'só devolve o que entrou');
  const aluguel = (await ver()).find((c) => c.tipo === 'aluguel' && c.situacao === 'aberta');
  await gestor('POST', `/cobrancas/${aluguel.id}/receber`, { valor_centavos: aluguel.valor_hoje - 1000, cobrar_falta: true });
  assert.ok((await gestor('GET', `/locacoes/${l.id}/saida`)).j.debitos.some((d) => d.valor === 1000), 'a falta entra no acerto');

  const enviados = [];
  let recusar = true;
  const meta = http.createServer((req, res) => { let b = ''; req.on('data', (x) => { b += x; }).on('end', () => { if (recusar) { res.statusCode = 400; return res.end('{}'); } enviados.push({ url: req.url, aut: req.headers.authorization, ...JSON.parse(b) }); res.end('{}'); }); }).listen(0);
  Object.assign(process.env, { WHATSAPP_TOKEN: 't', WHATSAPP_NUMERO_ID: '99', WHATSAPP_URL: `http://localhost:${meta.address().port}` });
  try {
    const { avisosDoDia } = criarApp(db);
    await avisosDoDia(22);
    await avisosDoDia(10); // a Meta recusou: nada marcado
    assert.equal((await ver()).find((c) => c.id === filha.id).avisada_em, null);
    recusar = false;
    await avisosDoDia(10);
    const n = enviados.length;
    await avisosDoDia(11);
    assert.equal(enviados.length, n, 'não repete');
    const m = enviados.find((x) => x.template.components[0].parameters[1].text === 'Falta de: Caução');
    assert.deepEqual([m.to, m.template.name, m.aut, m.template.components[0].parameters[2].text], ['5511911111111', 'conta_vencendo', 'Bearer t', 'R$ 300,00']);
    assert.ok((await ver()).find((c) => c.id === filha.id).avisada_em);
  } finally {
    for (const k of ['WHATSAPP_TOKEN', 'WHATSAPP_NUMERO_ID', 'WHATSAPP_URL']) delete process.env[k];
    meta.closeAllConnections(); meta.close();
  }
});
