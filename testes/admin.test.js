import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { abrirBanco } from '../server/db.js';
import { criarApp, garantirAdmin, garantirGestor } from '../server/app.js';
import { hoje, somaDias, somaMeses } from '../server/calculos.js';
import { basico } from '../server/dados-exemplo.js';

let db, srv, url;
const pessoa = () => {
  let cookie = '';
  return async (metodo, caminho, corpo) => {
    const r = await fetch(url + caminho, { method: metodo, headers: { cookie, 'content-type': 'application/json' }, body: corpo && JSON.stringify(corpo) });
    if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
    return { status: r.status, j: await r.json() };
  };
};
const CEL = '11955555555', admin = pessoa(), gestor = pessoa(), maria = pessoa(), ninguem = pessoa();
const entrar = (p, celular, senha) => p('POST', '/entrar', { celular, senha });

before(async () => {
  db = await abrirBanco({ url: '', pasta: 'memory://' });
  await basico(db);
  await garantirAdmin(db, { celular: CEL, senha: '9876' });
  srv = criarApp(db).app.listen(0);
  url = `http://localhost:${srv.address().port}/api`;
  assert.equal((await entrar(admin, CEL, '9876')).j.papel, 'admin');
  await entrar(gestor, '11900000001', '123456');
  await entrar(maria, '11900000002', '123456');
});
after(async () => { srv.closeAllConnections(); srv.close(); await db.fechar(); });

test('só o administrador entra no configurador, e nada secreto sai dele', async () => {
  for (const [m, c] of [['GET', '/admin'], ['GET', '/admin/usuarios'], ['GET', '/admin/usuarios/1'], ['PUT', '/admin/usuarios/1']]) {
    for (const p of [gestor, maria]) assert.equal((await p(m, c, m === 'PUT' ? { nome: 'Invasor' } : undefined)).status, 403, `${m} ${c}`);
    assert.equal((await ninguem(m, c, m === 'PUT' ? {} : undefined)).status, 401, `${m} ${c}`);
  }
  for (const t of ['sessoes', 'arquivos', 'documentos', 'constructor', 'usuarios;drop']) assert.equal((await admin('GET', `/admin/${encodeURIComponent(t)}`)).status, 404, t);
  const { linhas } = (await admin('GET', '/admin/usuarios')).j;
  assert.ok(linhas.length >= 2 && !linhas.some((l) => l.titulo === 'Administrador'));
  for (const c of ['/admin/usuarios', `/admin/usuarios/${linhas[0].id}`]) assert.doesNotMatch(JSON.stringify((await admin('GET', c)).j), /senha_hash|:[0-9a-f]{64}/);
  const [eu] = await db.q("select id from usuarios where papel='admin'");
  assert.equal((await admin('PUT', `/admin/usuarios/${eu.id}`, { nome: 'Outro' })).status, 404);
  // todas as tabelas abrem
  for (const t of (await admin('GET', '/admin')).j) {
    const l = (await admin('GET', `/admin/${t.id}`)).j.linhas;
    assert.equal(l.length, t.total);
    if (l[0]) assert.equal((await admin('GET', `/admin/${t.id}/${l[0].id}`)).status, 200, t.id);
  }
  assert.equal((await admin('GET', '/painel')).status, 403, 'o administrador não é gestor');
  assert.equal((await admin('GET', '/evolucao')).status, 200, 'mas acompanha os gráficos');
});

test('usuários: corrige dados, troca a senha e não aceita coluna escondida', async () => {
  const [m] = await db.q("select * from usuarios where celular='11900000002'");
  const mudar = (corpo) => admin('PUT', `/admin/usuarios/${m.id}`, corpo);
  assert.equal((await mudar({ celular: '123' })).j.campo, 'celular');
  assert.equal((await mudar({ cpf: '11111111111' })).j.campo, 'cpf');
  assert.equal((await mudar({ nome: '' })).j.campo, 'nome');
  assert.equal((await mudar({ celular: '11900000001' })).status, 409);
  assert.equal((await mudar({ papel: 'admin', senha_hash: 'x', id: 99 })).status, 400, 'nada disso é editável');
  assert.equal((await mudar({ nome: 'Maria Nova', celular: '(11) 95555-0002', nova_senha: '222222' })).status, 200);
  assert.equal((await maria('GET', '/locacoes')).status, 401, 'senha nova derruba as entradas antigas');
  assert.equal((await entrar(maria, '11955550002', '222222')).status, 200);
  const [g] = await db.q("select id from usuarios where papel='gestor'");
  assert.match((await admin('PUT', `/admin/usuarios/${g.id}`, { celular: '11900000009' })).j.aviso, /GESTOR_CELULAR/);
});

test('aluguéis e cobranças: não deixa o app quebrado nem com conta repetida', async () => {
  const [m] = await db.q("select id from usuarios where papel='inquilino' order by id limit 1");
  const [u] = await db.q("select id from unidades where tipo='kitnet' and id not in (select unidade_id from locacoes) limit 1");
  const [l] = await db.q('insert into locacoes (unidade_id,inquilino_id) values ($1,$2) returning id', [u.id, m.id]);
  const loc = (corpo) => admin('PUT', `/admin/locacoes/${l.id}`, corpo);
  assert.equal((await loc({ situacao: 'ativa' })).j.campo, 'inicio');
  const termos = { inicio: somaMeses(hoje(), -2), meses: '6', valor_centavos: 80000, caucao_centavos: 80000, multa_centavos: 80000 };
  assert.equal((await loc({ situacao: 'ativa', ...termos, caucao_centavos: 240001 })).j.campo, 'caucao_centavos');
  assert.equal((await loc({ situacao: 'ativa', ...termos })).status, 200);
  assert.equal((await gestor('GET', '/painel')).status, 200);
  assert.equal((await loc({ inicio: hoje() })).j.campo, 'inicio', 'já tem aluguel criado');
  assert.equal((await loc({ situacao: 'encerrada' })).j.campo, 'encerrada_em');
  assert.equal((await loc({ valor_centavos: 90000 })).status, 200);

  const contas = () => db.q("select * from cobrancas where locacao_id=$1 and tipo='aluguel' order by id", [l.id]);
  const [c] = await contas(), quantas = (await contas()).length;
  const cob = (corpo) => admin('PUT', `/admin/cobrancas/${c.id}`, corpo);
  assert.equal((await cob({ vencimento: somaDias(c.vencimento, 1) })).j.campo, 'vencimento');
  assert.equal((await cob({ situacao: 'paga' })).j.campo, 'paga_em');
  assert.equal((await cob({ situacao: 'paga', paga_em: hoje() })).j.campo, 'valor_pago_centavos');
  assert.equal((await cob({ valor_centavos: 'errado' })).status, 400);
  assert.equal((await cob({ situacao: 'paga', paga_em: hoje(), valor_pago_centavos: 80000, forma: 'Pix' })).status, 200);
  assert.equal((await gestor('GET', '/evolucao')).status, 200);
  assert.equal((await cob({ situacao: 'cancelada' })).status, 200);
  await gestor('GET', '/painel');
  const depois = await contas();
  assert.deepEqual([depois.length, depois[0].paga_em, depois[0].valor_pago_centavos], [quantas, null, null]);
  await db.q("update cobrancas set asaas_id='pay_x' where id=$1", [c.id]);
  assert.equal((await cob({ valor_centavos: 100 })).status, 409, 'boleto do Asaas');

  const [outra] = await db.q("insert into locacoes (unidade_id,inquilino_id) values ($1,$2) returning id", [u.id, m.id]);
  assert.equal((await admin('PUT', `/admin/locacoes/${outra.id}`, { situacao: 'analise' })).status, 409, 'uma pessoa por unidade');
});

test('unidades e dados do dono: as mesmas telas e regras do gestor', async () => {
  const [u] = (await admin('GET', '/unidades')).j;
  assert.equal((await admin('PUT', `/unidades/${u.id}`, { ...u, nome: 'Nome novo' })).j.nome, 'Nome novo');
  assert.equal((await admin('PUT', '/ajustes', { cidade: 'Campinas' })).j.cidade, 'Campinas');
  assert.equal((await maria('PUT', '/ajustes', { cidade: 'X' })).status, 403);
  assert.ok((await admin('GET', '/locacoes')).j.length > 0);
});

test('guia de primeiro acesso: guarda o passo, e terminado não volta sozinho', async () => {
  const guia = async (p) => (await p('GET', '/eu')).j.eu.guia;
  assert.equal(await guia(gestor), null);
  assert.equal((await gestor('PUT', '/guia', { passo: '3' })).status, 200);
  assert.deepEqual([await guia(gestor), await guia(admin)], ['3', null], 'cada um tem o seu');
  assert.equal((await gestor('PUT', '/guia', { passo: 'x' })).status, 400);
  await gestor('PUT', '/guia', { passo: 'fim' });
  await gestor('PUT', '/guia', { passo: '2' });
  assert.equal(await guia(gestor), 'fim');
  assert.equal((await admin('PUT', '/guia', { passo: 'fim' })).status, 200);
  await entrar(maria, '11955550002', '222222');
  assert.equal((await maria('PUT', '/guia', { passo: '1' })).status, 403);
  assert.equal((await ninguem('PUT', '/guia', { passo: '1' })).status, 401);
  // o nome provisório some quando o gestor escreve o dele
  await db.q("update usuarios set nome='Gestor' where papel='gestor'");
  await gestor('PUT', '/ajustes', { nome: 'Carlos Exemplo' });
  assert.equal((await gestor('GET', '/eu')).j.eu.nome, 'Carlos Exemplo');
});

test('a configuração manda no acesso do administrador', async () => {
  await garantirAdmin(db, { celular: CEL, senha: '9876' });
  assert.equal((await admin('GET', '/admin')).status, 200, 'ligar de novo não derruba ninguém');
  for (const senha of ['123', '1234567', 'abcd', undefined]) await assert.rejects(garantirAdmin(db, { celular: CEL, senha }), /ADMIN_SENHA/);
  await assert.rejects(garantirAdmin(db, { celular: '11900000009', senha: '9876' }), /outra pessoa/);
  await garantirAdmin(db, { celular: CEL, senha: '654321' });
  assert.equal((await admin('GET', '/admin')).status, 401);
  assert.equal((await entrar(admin, CEL, '654321')).status, 200);
  await garantirAdmin(db, { celular: '', senha: '' });
  assert.equal((await admin('GET', '/admin')).status, 401);
  assert.equal((await entrar(admin, CEL, '654321')).status, 401, 'sem as linhas, o acesso fica desligado');
  assert.equal((await db.q("select 1 from usuarios where papel='admin'")).length, 1);
  await garantirGestor(db, { celular: '11900000009', senha: '123456' });
});
