// Enche o banco LOCAL com pessoas inventadas, para testar. Apaga o que houver nele.
//   npm run exemplo          uma inquilina
//   npm run exemplo -- ano   um ano de movimento, para ver a evolução
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { abrirBanco } from './db.js';
import { ano, basico } from './dados-exemplo.js';

if (process.env.DATABASE_URL) { console.error('Este comando é só para o banco local.'); process.exit(1); }
const pasta = process.env.PASTA_BANCO ?? fileURLToPath(new URL('../dados/banco', import.meta.url));
rmSync(pasta, { recursive: true, force: true });
const db = await abrirBanco({ pasta });
await basico(db);
if (process.argv[2] === 'ano') await ano(db);
await db.fechar();
console.log('Pronto. Gestor: 11 90000-0001 | Inquilina: 11 90000-0002 | Senha dos dois: 123456');
