// Um banco só, dois jeitos de rodar:
//  - sem DATABASE_URL: Postgres embutido (PGlite), gravado na pasta dados/. Não precisa instalar nada.
//  - com DATABASE_URL: Postgres de verdade (Neon). O SQL é o mesmo.
import { readFileSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const texto = (v) => v; // datas ficam como 'AAAA-MM-DD', sem fuso horário
const DATA = 1082;

export async function abrirBanco({ url = process.env.DATABASE_URL, pasta } = {}) {
  const schema = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');
  if (url) {
    const { default: pg } = await import('pg');
    pg.types.setTypeParser(DATA, texto);
    const pool = new pg.Pool({ connectionString: url, max: 5 });
    pool.on('error', (e) => console.error('banco:', e.message)); // o Neon derruba conexões paradas
    await pool.query(schema);
    return {
      q: async (sql, p) => (await pool.query(sql, p)).rows,
      async tx(fn) {
        const c = await pool.connect();
        try {
          await c.query('begin');
          const r = await fn(async (sql, p) => (await c.query(sql, p)).rows);
          await c.query('commit');
          return r;
        } catch (e) {
          await c.query('rollback').catch(() => {});
          throw e;
        } finally {
          c.release();
        }
      },
      fechar: () => pool.end(),
    };
  }
  const { PGlite } = await import('@electric-sql/pglite');
  pasta ??= process.env.PASTA_BANCO ?? fileURLToPath(new URL('../dados/banco', import.meta.url));
  if (!pasta.startsWith('memory://')) mkdirSync(pasta, { recursive: true });
  const db = new PGlite(pasta, { parsers: { [DATA]: texto } });
  await db.exec(schema);
  return {
    q: async (sql, p) => (await db.query(sql, p)).rows,
    tx: (fn) => db.transaction((t) => fn(async (sql, p) => (await t.query(sql, p)).rows)),
    fechar: () => db.close(),
  };
}
