// Cópia de segurança: um arquivo .gz com uma linha por registro, e o caminho de volta.
// As tabelas vêm do próprio banco: uma tabela nova entra na cópia sem mexer aqui.
import { createReadStream } from 'node:fs';
import { createGunzip } from 'node:zlib';

const FORA = ['sessoes', 'push_chaves', 'push_inscricoes']; // quem está dentro do app, e a chave secreta e os aparelhos dos avisos
const nome = (s) => `"${s.replace(/"/g, '""')}"`;
export const DIAS_ENTRE_COPIAS = 30;

// { tabela: { coluna: tipo } }, em ordem.
async function tabelasDoBanco(fn) {
  const t = {};
  for (const c of await fn(`select c.relname::text as tabela, a.attname::text as coluna, format_type(a.atttypid, a.atttypmod) as tipo from pg_class c join pg_attribute a on a.attrelid = c.oid
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p') and a.attnum > 0 and not a.attisdropped and a.attgenerated = '' order by c.relname, a.attnum`)) (t[c.tabela] ??= {})[c.coluna] = c.tipo;
  return t;
}
const numeradores = (fn) => fn(`select c.relname::text as tabela, a.attname::text as coluna, pg_get_serial_sequence(quote_ident(c.relname), a.attname) as nome from pg_class c join pg_attribute a on a.attrelid = c.oid
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p') and a.attnum > 0 and not a.attisdropped and pg_get_serial_sequence(quote_ident(c.relname), a.attname) is not null order by 1, 2`);

// Roda dentro de uma transação. Lê aos poucos, porque o servidor tem pouca memória. Cada valor vai como o texto que o banco usa.
export async function lerCopia(fn) {
  await fn('set transaction isolation level repeatable read, read only'); // tudo do mesmo instante, mesmo com gente usando o app
  await fn("select set_config('TimeZone','UTC',true), set_config('DateStyle','ISO, YMD',true), set_config('bytea_output','hex',true)");
  const tabelas = await tabelasDoBanco(fn);
  for (const t of FORA) delete tabelas[t];
  return (async function* () {
    const linha = (x) => `${JSON.stringify(x)}\n`;
    yield linha({ copia: 'kitnet', versao: 1, criada_em: new Date().toISOString(), tabelas: Object.fromEntries(Object.entries(tabelas).map(([t, c]) => [t, Object.keys(c)])) });
    const total = {};
    for (const [t, colunas] of Object.entries(tabelas)) {
      total[t] = 0;
      await fn(`declare copia no scroll cursor for select ${Object.keys(colunas).map((c, i) => `${nome(c)}::text as c${i}`).join(', ')} from ${nome(t)}`);
      const porVez = Object.values(colunas).includes('bytea') ? 1 : 200; // arquivo pode ter 10 MB: um de cada vez
      for (;;) {
        const linhas = await fn(`fetch ${porVez} from copia`);
        for (const l of linhas) { total[t] += 1; yield linha([t, ...Object.keys(colunas).map((_, i) => l[`c${i}`])]); }
        if (linhas.length < porVez) break;
      }
      await fn('close copia');
    }
    const numeros = [];
    for (const s of await numeradores(fn)) if (total[s.tabela] !== undefined) numeros.push([s.tabela, s.coluna, String((await fn(`select last_value + is_called::int as n from ${s.nome}`))[0].n)]);
    yield linha({ fim: true, total, numeros }); // sem esta linha, o arquivo está pela metade
  })();
}

async function* separarLinhas(fluxo) {
  let partes = [];
  for await (const p of fluxo) {
    let de = 0;
    for (let i; (i = p.indexOf(10, de)) >= 0; de = i + 1) { yield Buffer.concat([...partes, p.subarray(de, i)]).toString(); partes = []; }
    partes.push(p.subarray(de));
  }
  if (Buffer.concat(partes).length) throw new Error(PELA_METADE);
}
const PELA_METADE = 'Este arquivo está pela metade: falta o fim da cópia. Baixe outra cópia ou use uma mais antiga.';
const NAO_E = 'Este arquivo não é uma cópia de segurança deste app.';
const recusar = (cond, texto) => { if (cond) throw new Error(texto); };

// Só em banco vazio, e tudo ou nada: qualquer erro deixa o banco como estava. Devolve quantos registros voltaram.
export async function restaurar(db, arquivo) {
  return db.tx(async (fn) => {
    const banco = await tabelasDoBanco(fn);
    for (const t of Object.keys(banco)) recusar((await fn(`select 1 from ${nome(t)} limit 1`)).length, `O banco não está vazio (tabela ${t}). Use um banco novo, antes de ligar o app nele pela primeira vez.`);
    // As ligações entre tabelas saem agora e voltam no fim, conferidas pelo banco. Assim a ordem dos registros não importa.
    const ligacoes = await fn("select conrelid::regclass::text as tabela, conname::text as nome, pg_get_constraintdef(oid) as regra from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace order by 1, 2");
    for (const l of ligacoes) await fn(`alter table ${l.tabela} drop constraint ${nome(l.nome)}`);

    let inicio, fim, espera = [], peso = 0;
    const total = {};
    const gravar = async () => {
      if (!espera.length) return;
      const t = espera[0][0], colunas = inicio.tabelas[t], n = colunas.length;
      await fn(`insert into ${nome(t)} (${colunas.map(nome).join(', ')}) values ${espera.map((_, l) => `(${colunas.map((c, i) => `$${l * n + i + 1}::text::${banco[t][c]}`).join(', ')})`).join(', ')}`, espera.flatMap((l) => l.slice(1)));
      espera = []; peso = 0;
    };
    const receber = async (texto) => {
      let x; try { x = JSON.parse(texto); } catch { throw new Error(NAO_E); }
      if (!inicio) {
        recusar(x?.copia !== 'kitnet' || !x.tabelas, NAO_E);
        for (const [t, colunas] of Object.entries(x.tabelas)) recusar(x.versao !== 1 || FORA.includes(t) || !Object.hasOwn(banco, t) || !colunas.every((c) => Object.hasOwn(banco[t], c)), 'Esta cópia é de uma versão diferente do app. Atualize o app e tente de novo.');
        for (const t of Object.keys(x.tabelas)) total[t] = 0;
        inicio = x;
        return;
      }
      recusar(fim, NAO_E);
      if (x?.fim === true) { fim = x; return; }
      recusar(!Array.isArray(x) || !Object.hasOwn(total, x[0]) || x.length !== inicio.tabelas[x[0]].length + 1, NAO_E);
      if (espera.length && (espera[0][0] !== x[0] || espera.length >= 100 || peso > 4_000_000)) await gravar();
      espera.push(x); peso += texto.length; total[x[0]] += 1;
    };
    const lido = createReadStream(arquivo), aberto = createGunzip();
    lido.on('error', (e) => aberto.destroy(e)).pipe(aberto);
    try {
      for await (const l of separarLinhas(aberto)) await receber(l);
    } catch (e) {
      if (e.code === 'ENOENT') throw new Error(`Não achei o arquivo ${arquivo}.`);
      if (e.code === 'Z_BUF_ERROR') throw new Error(PELA_METADE); // o .gz acaba antes da hora
      if (e.code?.startsWith?.('Z_')) throw new Error(NAO_E);
      throw e;
    } finally { lido.destroy(); }
    recusar(!inicio, NAO_E);
    recusar(!fim, PELA_METADE);
    recusar(Object.keys(total).some((t) => fim.total?.[t] !== total[t]), PELA_METADE);
    await gravar();
    for (const l of ligacoes) await fn(`alter table ${l.tabela} add constraint ${nome(l.nome)} ${l.regra}`);
    // Os números continuam de onde pararam. Um número já usado e apagado não pode voltar: avisos antigos ainda falam dele.
    for (const s of await numeradores(fn)) {
      const guardado = fim.numeros.find(([t, c]) => t === s.tabela && c === s.coluna)?.[2] ?? 1;
      await fn(`select setval('${s.nome}', greatest($1::text::bigint, (select coalesce(max(${nome(s.coluna)}), 0) + 1 from ${nome(s.tabela)})), false)`, [String(guardado)]);
    }
    return Object.values(total).reduce((a, b) => a + b, 0);
  });
}
