// Cópia de segurança: baixar, trazer de volta em um banco vazio e comparar tudo.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { abrirBanco } from '../server/db.js';
import { criarApp, garantirAdmin } from '../server/app.js';
import { restaurar } from '../server/copia.js';
import { ano, basico } from '../server/dados-exemplo.js';
import { hoje, somaDias } from '../server/calculos.js';

const FORA = ['sessoes', 'push_chaves', 'push_inscricoes'];
const pasta = mkdtempSync(join(tmpdir(), 'kitnet-copia-')), arquivo = join(pasta, 'copia.gz');
let db, srv, url, quebrar = null, copia;
const ligar = (banco) => { const s = criarApp(banco).app.listen(0); return [s, `http://localhost:${s.address().port}/api`]; };
const entrar = async (celular, senha = '123456', base = url) => (await fetch(`${base}/entrar`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ celular, senha }) })).headers.get('set-cookie')?.split(';')[0];
const pedir = (cookie, caminho = '/copia') => fetch(url + caminho, { headers: { cookie: cookie ?? '' } });
const marcada = async () => (await db.q("select valor from ajustes where chave='copia_em'"))[0]?.valor;
const tabelas = async (b) => (await b.q("select table_name::text as t from information_schema.tables where table_schema='public' and table_type='BASE TABLE' order by 1")).map((x) => x.t);
// Tudo o que há no banco, lido por outro caminho: jsonb do próprio Postgres, com datas, bytes e números.
async function retrato(b) {
  const r = {};
  for (const t of await tabelas(b)) if (!FORA.includes(t)) r[t] = (await b.q(`select to_jsonb(x)::text as l from ${t} x`)).map((x) => x.l).sort();
  return r;
}
const ligacoes = (b) => b.q("select conrelid::regclass::text as t, conname::text as n, pg_get_constraintdef(oid) as d, convalidated as ok from pg_constraint where connamespace='public'::regnamespace order by 1, 2");

before(async () => {
  const real = await abrirBanco(process.env.TESTE_DATABASE_URL ? { url: process.env.TESTE_DATABASE_URL } : { url: '', pasta: 'memory://' });
  // "quebrar" faz o banco falhar no meio da leitura, quando o teste pede.
  db = { ...real, tx: (f) => real.tx((fn) => f(async (sql, p) => { if (/^fetch/.test(sql)) quebrar?.(); return fn(sql, p); })) };
  await basico(db);
  await ano(db);
  await garantirAdmin(db, { celular: '11955555555', senha: '9876' });
  // O que costuma dar problema: texto estranho, todos os bytes, conta ligada a outra, número apagado no fim, data com frações.
  await db.q("update unidades set descricao=$1 where id=1", ['Aspas " \' \\ barra, quebra\nde linha\r\n, tab\t, \u2028 emoji 🏠 e {"json":[1]}']);
  await db.q("insert into arquivos (id, dono_id, mime, nome, dados) values ('bytes',1,'image/jpeg','todos',$1), ('vazio',null,'image/jpeg','vazio','')", [Buffer.from(Array.from({ length: 256 }, (_, i) => i))]);
  await db.q("insert into gastos (unidade_id,data,tipo,valor_centavos,criado_em) values (1,'2026-02-28','conserto',100,'2026-03-01 02:59:59.123456+00')");
  await db.q("insert into cobrancas (id,locacao_id,tipo,descricao,vencimento,valor_centavos) values (9000,1,'acerto','Mãe','2020-01-01',100)");
  await db.q("insert into cobrancas (id,locacao_id,tipo,descricao,vencimento,valor_centavos,origem_id) values (8000,1,'acerto','Filha antes da mãe','2020-01-02',100,9000)");
  await db.q("select setval('cobrancas_id_seq', 9500)");
  await db.q("insert into avisos (chave,valores) values ('recebido-9400','[\"a\",{\"b\":null}]')");
  for (let i = 0; i < 3; i++) await db.q("insert into arquivos (id, dono_id, mime, nome, dados) values ($1,2,'image/jpeg','grande',$2)", [`grande${i}`, randomBytes(4_000_000)]);
  await db.q("insert into push_chaves (publica, privada) values ('PUBLICA-TESTE','SEGREDO-DO-PUSH')");
  [srv, url] = ligar(db);
});
after(async () => { srv.closeAllConnections(); srv.close(); await db.fechar(); rmSync(pasta, { recursive: true, force: true }); });

test('só o gestor baixa, e o painel lembra de quem nunca baixou', async () => {
  assert.equal((await pedir()).status, 401);
  for (const [c, s] of [['11900000002'], ['11955555555', '9876']]) for (const x of ['/copia']) assert.equal((await pedir(await entrar(c, s), x)).status, 403, 'inquilino e administrador não baixam');
  const g = await entrar('11900000001'), painel = async () => (await (await pedir(g, '/painel')).json()).copia;
  assert.deepEqual(await painel(), { ultima: null, lembrar: true });
  for (const [d, lembrar] of [[29, false], [30, true]]) {
    await db.q("insert into ajustes values ('copia_em',$1) on conflict (chave) do update set valor=excluded.valor", [somaDias(hoje(), -d)]);
    assert.equal((await painel()).lembrar, lembrar, `${d} dias`);
  }
  await db.q("delete from ajustes where chave='copia_em'");
});

test('erro ou internet caindo no meio: o download falha e a data não é marcada', async () => {
  const g = await entrar('11900000001');
  let n = 0;
  quebrar = () => { if (++n > 3) throw new Error('banco caiu (teste)'); };
  try { await assert.rejects(async () => (await pedir(g)).arrayBuffer(), 'não pode parecer completo'); } finally { quebrar = null; }
  assert.equal(await marcada(), undefined);

  const parar = new AbortController();
  const r = await fetch(`${url}/copia`, { headers: { cookie: g }, signal: parar.signal });
  await r.body.getReader().read();
  parar.abort();
  await new Promise((ok) => setTimeout(ok, 500));
  assert.equal(await marcada(), undefined, 'a que foi interrompida não conta');
  const depois = await pedir(g); // e não atrapalha a próxima
  assert.equal(depois.status, 200);
  copia = Buffer.from(await depois.arrayBuffer());
  for (let i = 0; i < 20 && !(await marcada()); i++) await new Promise((ok) => setTimeout(ok, 50));
  assert.equal(await marcada(), hoje(), 'a que terminou conta');
  await db.q("delete from ajustes where chave='copia_em'"); // a marca entra depois da cópia; sem ela, os dois lados ficam iguais
  writeFileSync(arquivo, copia);
});

test('a cópia tem todas as tabelas, menos as entradas abertas', async () => {
  const linhas = gunzipSync(copia).toString().trimEnd().split('\n').map((l) => JSON.parse(l));
  assert.deepEqual(Object.keys(linhas[0].tabelas).sort(), (await tabelas(db)).filter((t) => !FORA.includes(t)).sort());
  assert.equal(linhas.at(-1).fim, true);
  assert.doesNotMatch(JSON.stringify(linhas), /SEGREDO-DO-PUSH|PUBLICA-TESTE|push_chaves|push_inscricoes/);
  assert.ok((await db.q('select 1 from sessoes')).length > 0 && !copia.includes('token_hash') && !JSON.stringify(linhas).includes('token_hash'));
});

test('ida e volta: tudo igual, e o app funciona no banco novo', async () => {
  const novo = await abrirBanco(process.env.TESTE_DATABASE_URL_2 ? { url: process.env.TESTE_DATABASE_URL_2 } : { url: '', pasta: 'memory://' });
  const recusa = async (dados, motivo) => {
    const f = join(pasta, 'ruim.gz');
    writeFileSync(f, dados);
    await assert.rejects(restaurar(novo, f), motivo);
    for (const [t, l] of Object.entries(await retrato(novo))) assert.equal(l.length, 0, `${t} ficou com dados`);
  };
  try {
    const regras = await ligacoes(novo);
    const texto = gunzipSync(readFileSync(arquivo)), semFim = texto.subarray(0, texto.lastIndexOf('\n', texto.length - 2) + 1);
    await recusa(gzipSync(semFim), /pela metade/);
    await recusa(copia.subarray(0, copia.length - 1000), /pela metade/);
    await recusa(gzipSync(texto.subarray(0, texto.length - 1)), /pela metade/);
    const partes = semFim.toString().split('\n');
    await recusa(gzipSync(Buffer.concat([Buffer.from(`${partes[0]}\n`), texto.subarray(texto.lastIndexOf('\n', texto.length - 2) + 1)])), /pela metade/); // tem o fim, mas faltam registros
    await recusa(Buffer.from('uma foto qualquer'), /não é uma cópia/);
    await recusa(gzipSync('{"a":1}\n'), /não é uma cópia/);
    await recusa(gzipSync(''), /não é uma cópia/);
    await recusa(gzipSync(`${JSON.stringify({ copia: 'kitnet', versao: 1, tabelas: { sessoes: ['token_hash'] } })}\n`), /versão diferente/);
    await recusa(gzipSync(`${JSON.stringify({ copia: 'kitnet', versao: 1, tabelas: { usuarios: ['id) values (1); drop table usuarios; --'] } })}\n`), /versão diferente/);
    // ligação para um registro que não existe: o banco recusa no fim, e nada fica
    const solta = partes.map((l) => (l.startsWith('["documentos",') ? l.replace(/"[0-9a-f]{32}"/, '"nao-existe"') : l)).join('\n') + texto.subarray(texto.lastIndexOf('\n', texto.length - 2) + 1);
    await recusa(gzipSync(solta), /foreign key/);
    assert.deepEqual(await ligacoes(novo), regras);

    const antes = await retrato(db);
    assert.ok(await restaurar(novo, arquivo) > 100);
    const depois = await retrato(novo);
    assert.deepEqual(Object.keys(depois), Object.keys(antes));
    for (const t of Object.keys(antes)) assert.ok(antes[t].length === depois[t].length && antes[t].every((l, i) => l === depois[t][i]), `${t} mudou`);
    assert.deepEqual(await ligacoes(novo), regras, 'as travas do banco voltam todas');
    assert.equal(Buffer.compare(Buffer.from((await novo.q("select dados from arquivos where id='bytes'"))[0].dados), Buffer.from(Array.from({ length: 256 }, (_, i) => i))), 0);
    await assert.rejects(restaurar(novo, arquivo), /não está vazio/);

    // o app liga no banco novo, com as mesmas senhas, e os números continuam de onde pararam
    const [s, base] = ligar(novo);
    try {
      const cookie = await entrar('11900000001', '123456', base);
      assert.equal((await fetch(`${base}/painel`, { headers: { cookie } })).status, 200);
      assert.equal((await fetch(`${base}/arquivos/bytes`, { headers: { cookie } })).status, 200);
    } finally { s.closeAllConnections(); s.close(); }
    for (const t of ['usuarios', 'unidades', 'locacoes', 'reclamacoes', 'respostas', 'leituras', 'gastos']) {
      const proximo = async (b) => Number((await b.q(`select nextval('${t}_id_seq') as n`))[0].n);
      if (t !== 'gastos') assert.equal(await proximo(novo), await proximo(db), t);
      else assert.equal(await proximo(novo), 2);
    }
    assert.ok(Number((await novo.q("select nextval('cobrancas_id_seq') as n"))[0].n) > 9500, 'número apagado não é usado de novo');
  } finally { await novo.fechar(); }
});
