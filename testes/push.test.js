// Avisos no celular (Web Push), com o envio trocado por um falso: nada sai para a internet.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import * as webpush from 'web-push';
import { abrirBanco } from '../server/db.js';
import { criarApp, garantirAdmin } from '../server/app.js';
import { TEXTOS_PUSH, lerInscricao } from '../server/push.js';
import { MODELOS_ZAP } from '../server/whatsapp.js';
import { basico } from '../server/dados-exemplo.js';
import { hoje, somaDias } from '../server/calculos.js';

let db, srv, url, app, falha = null;
const enviados = [];
const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
const pessoa = () => {
  let cookie = '';
  return async (metodo, caminho, corpo) => {
    const bin = Buffer.isBuffer(corpo);
    const r = await fetch(url + caminho, { method: metodo, headers: { cookie, 'content-type': bin ? 'application/octet-stream' : 'application/json' }, body: bin ? corpo : corpo && JSON.stringify(corpo) });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    const t = await r.text();
    let j; try { j = JSON.parse(t); } catch { /* arquivo */ }
    return { status: r.status, j, t };
  };
};
const gestor = pessoa(), maria = pessoa(), beto = pessoa(), admin = pessoa(), ninguem = pessoa();
const aparelho = (nome) => { const e = createECDH('prime256v1'); e.generateKeys(); return { endpoint: `https://fcm.googleapis.com/fcm/send/${nome}`, keys: { p256dh: e.getPublicKey('base64url'), auth: randomBytes(16).toString('base64url') } }; };
const inscritos = async () => (await db.q('select endpoint from push_inscricoes order by 1')).map((x) => x.endpoint.split('/').at(-1));
// O envio não segura a resposta, então o teste espera um pouco por ele.
async function saiu(...esperados) {
  for (let i = 0; i < 40 && enviados.length < esperados.length; i++) await new Promise((ok) => setTimeout(ok, 25));
  await new Promise((ok) => setTimeout(ok, 60));
  assert.deepEqual(enviados.splice(0).map((x) => `${x.para}: ${x.titulo}`).sort(), esperados.map(([para, m]) => `${para}: ${TEXTOS_PUSH[m][0]}`).sort());
}

before(async () => {
  db = await abrirBanco({ url: '', pasta: 'memory://' });
  await basico(db);
  await garantirAdmin(db, { celular: '11955555555', senha: '9876' });
  app = criarApp(db, { mandarPush: async (i, m, chaves) => {
    if (falha) throw falha;
    webpush.generateRequestDetails({ endpoint: i.endpoint, keys: i }, JSON.stringify(m), { vapidDetails: { subject: 'https://example.com', publicKey: chaves.publica, privateKey: chaves.privada } }); // as chaves servem de verdade
    enviados.push({ para: i.endpoint.split('/').at(-1), ...m });
  } });
  srv = app.app.listen(0);
  url = `http://localhost:${srv.address().port}/api`;
  await gestor('POST', '/entrar', { celular: '11900000001', senha: '123456' });
  await maria('POST', '/entrar', { celular: '11900000002', senha: '123456' });
  await admin('POST', '/entrar', { celular: '11955555555', senha: '9876' });
  await beto('POST', '/conta', { nome: 'Beto Teste', celular: '11922222222', senha: '222222' });
});
after(async () => { srv.closeAllConnections(); srv.close(); await db.fechar(); });

test('só aceita endereço dos serviços dos navegadores', () => {
  const a = aparelho('x'), vale = (endpoint, keys = a.keys) => Boolean(lerInscricao({ endpoint, keys }));
  for (const e of [a.endpoint, 'https://web.push.apple.com/abc', 'https://updates.push.services.mozilla.com/wpush/v2/x', 'https://wns2-bl2p.notify.windows.com/w/?token=x']) assert.ok(vale(e), e);
  for (const e of ['http://fcm.googleapis.com/x', 'https://localhost/x', 'https://127.0.0.1/', 'https://169.254.169.254/latest', 'https://fcm.googleapis.com.mau.com/x', 'https://maufcm.googleapis.com/', 'https://push.apple.com.mau.com', 'https://maupush.apple.com/', 'https://fcm.googleapis.com:8443/x', 'https://a@fcm.googleapis.com/x', 'https://mau.com/https://fcm.googleapis.com/', 'https://mau.com#.push.apple.com', '', null, 5, ['https://fcm.googleapis.com/x'], `https://fcm.googleapis.com/${'x'.repeat(1000)}`]) assert.ok(!vale(e), String(e));
  for (const k of [undefined, {}, { ...a.keys, auth: 'curta' }, { ...a.keys, p256dh: 'x' }, { ...a.keys, auth: 5 }]) assert.ok(!lerInscricao({ endpoint: a.endpoint, keys: k }));
  assert.deepEqual(Object.keys(MODELOS_ZAP).filter((m) => !TEXTOS_PUSH[m]), [], 'todo aviso do WhatsApp tem o seu aqui');
  for (const [t, x] of Object.values(TEXTOS_PUSH)) assert.doesNotMatch(t + x, /R\$|\d|\{|atras|deve/i, 'a tela bloqueada não mostra valor nem dívida');
});

test('quem pode ligar, e sair do app desliga aquele aparelho', async () => {
  for (const [m, c] of [['GET'], ['PUT', aparelho('x')], ['DELETE']]) assert.deepEqual([(await ninguem(m, '/push', c)).status, (await admin(m, '/push', c)).status], [401, 403], m);
  assert.equal((await maria('PUT', '/push', { ...aparelho('x'), endpoint: 'https://localhost/x' })).status, 400);
  const chaves = await Promise.all([maria('GET', '/push'), beto('GET', '/push'), gestor('GET', '/push')]);
  assert.equal(new Set(chaves.map((r) => r.j.chave)).size, 1, 'uma chave só, mesmo com pedidos juntos');
  assert.deepEqual(Object.keys(chaves[0].j), ['chave', 'ligado']);

  await maria('PUT', '/push', aparelho('maria-velho'));
  await maria('PUT', '/push', aparelho('maria'));
  assert.deepEqual([await inscritos(), (await maria('GET', '/push')).j.ligado, (await beto('GET', '/push')).j.ligado], [['maria'], true, false], 'um por aparelho');
  const maria2 = pessoa(), dois = aparelho('maria-2');
  await maria2('POST', '/entrar', { celular: '11900000002', senha: '123456' });
  await maria2('PUT', '/push', dois);
  assert.deepEqual(await inscritos(), ['maria', 'maria-2']);
  await maria2('POST', '/sair', {});
  assert.deepEqual(await inscritos(), ['maria']);
  // o mesmo aparelho, agora com outra pessoa
  await beto('PUT', '/push', dois);
  await gestor('PUT', '/push', dois);
  assert.equal((await db.q("select u.papel from push_inscricoes i join usuarios u on u.id=i.usuario_id where endpoint like '%maria-2'"))[0].papel, 'gestor');
  await gestor('DELETE', '/push');
  assert.deepEqual([await inscritos(), (await gestor('GET', '/push')).j.ligado], [['maria'], false]);
  await gestor('PUT', '/push', aparelho('dono'));
  await beto('PUT', '/push', aparelho('beto'));
});

test('a chave privada não sai em rota nenhuma, nem no configurador', async () => {
  const [{ privada }] = await db.q('select privada from push_chaves');
  assert.ok(privada.length > 40);
  for (const t of ['push_chaves', 'push_inscricoes']) for (const c of [`/admin/${t}`, `/admin/${t}/1`]) assert.equal((await admin('GET', c)).status, 404);
  // toda rota de leitura que o app tem, com um número no lugar de cada parte variável
  const rotas = app.app.router.stack.filter((c) => c.route?.methods.get).map((c) => c.route.path.replace('/api', '').replace(':tabela', 'usuarios').replace(/:\w+/g, '1'));
  assert.ok(rotas.length > 20 && rotas.includes('/ajustes') && rotas.includes('/push') && rotas.includes('/avisos'));
  for (const r of rotas) for (const p of [gestor, admin, maria, ninguem]) assert.ok(!(await p('GET', r)).t.includes(privada), r);
});

test('avisa o dono na hora e a pessoa nos mesmos momentos do WhatsApp, uma vez só, com ele desligado', async () => {
  const { id } = (await beto('POST', '/locacoes', { unidade_id: 6 })).j;
  await beto('PUT', `/locacoes/${id}/cpf`, { cpf: '52998224725' });
  for (const d of ['frente', 'verso']) await beto('PUT', `/locacoes/${id}/documentos/${d}`, JPG);
  await beto('POST', `/locacoes/${id}/enviar`, {});
  await saiu(['dono', 'pedido_novo']);
  await gestor('POST', `/locacoes/${id}/aprovar`, { inicio: hoje(), meses: 6, valor_centavos: 18000, caucao_centavos: 0, multa_centavos: 0 });
  await saiu(['beto', 'pedido_aprovado']);
  await gestor('POST', `/locacoes/${id}/cancelar`, {});
  await saiu(['beto', 'pedido_encerrado']);

  await app.avisosDoDia(8);
  await saiu();
  await app.avisosDoDia(10);
  await saiu(['maria', 'conta_vencendo']);
  await app.avisosDoDia(11);
  await saiu();
  assert.equal((await db.q('select 1 from cobrancas where avisada_em is not null')).length, 0, 'a marca do WhatsApp não muda');
  assert.equal((await gestor('GET', '/avisos')).j.lista.length, 0);

  const c = (await maria('GET', '/locacoes/1')).j.cobrancas.find((x) => x.situacao === 'aberta');
  await Promise.all([maria('POST', `/cobrancas/${c.id}/informar`, {}), maria('POST', `/cobrancas/${c.id}/informar`, {})]);
  await saiu(['dono', 'disse_que_pagou']);
  await maria('PUT', `/cobrancas/${c.id}/comprovante`, JPG);
  await saiu();
  await gestor('POST', `/cobrancas/${c.id}/nao-caiu`, {});
  await saiu(['maria', 'pagamento_nao_achado']);
  await db.q("delete from avisos where chave like 'push-pagou-%'"); // como se tivesse passado mais de um minuto
  await maria('PUT', `/cobrancas/${c.id}/comprovante`, JPG);
  await saiu(['dono', 'disse_que_pagou']);
  await gestor('POST', `/cobrancas/${c.id}/receber`, {});
  await saiu(['maria', 'pagamento_recebido']);

  const r = (await maria('POST', '/locacoes/1/reclamacoes', { assunto: 'Água', descricao: 'A pia pinga' })).j;
  await saiu(['dono', 'problema_novo']);
  await gestor('PUT', `/reclamacoes/${r.id}`, { situacao: 'andamento', resposta: 'Vou amanhã' });
  await saiu(['maria', 'problema_respondido']);
  await maria('PUT', '/locacoes/1/aviso-saida', { data: somaDias(hoje(), 20) });
  await saiu(['dono', 'vai_sair']);
  await maria('PUT', '/locacoes/1/aviso-saida', { data: null });
  await saiu();
  await maria('POST', '/locacoes/1/reclamacoes', { assunto: 'Luz', descricao: 'A lâmpada queimou' });
  await saiu(['dono', 'problema_novo']);
  await app.avisosDoDia(12);
  await saiu(['dono', 'resumo_do_dia']);
});

test('falha no envio não derruba a ação, e aparelho que não existe mais é apagado', async () => {
  const avisar = () => maria('POST', '/locacoes/1/reclamacoes', { assunto: 'Água', descricao: 'Pinga de novo' });
  for (const [f, ficam] of [[new Error('sem internet'), ['beto', 'dono', 'maria']], [Object.assign(new Error('erro'), { statusCode: 500 }), ['beto', 'dono', 'maria']], [Object.assign(new Error('sumiu'), { statusCode: 410 }), ['beto', 'maria']]]) {
    falha = f;
    assert.equal((await avisar()).status, 200);
    await new Promise((ok) => setTimeout(ok, 150));
    assert.deepEqual(await inscritos(), ficam);
  }
  falha = null;
  await avisar();
  await saiu();
  // entrada vencida não recebe mais nada
  await db.q("update sessoes set expira_em = now() - interval '1 minute' where usuario_id = (select id from usuarios where celular='11900000002')");
  const { reclamacoes } = (await gestor('GET', '/locacoes/1')).j;
  await gestor('PUT', `/reclamacoes/${reclamacoes[0].id}`, { situacao: 'andamento', resposta: 'Já vou' });
  await saiu();
});
