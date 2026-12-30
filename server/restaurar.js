// Põe uma cópia de segurança em um banco VAZIO:  npm run restaurar -- copia-kitnet-2026-01-31.gz
// Usa DATABASE_URL do .env. Sem ela, usa o banco local. Rode antes de ligar o app no banco novo.
import { existsSync } from 'node:fs';
import { abrirBanco } from './db.js';
import { restaurar } from './copia.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const arquivo = process.argv[2];
if (!arquivo) { console.error('Diga qual é o arquivo: npm run restaurar -- copia-kitnet-2026-01-31.gz'); process.exit(1); }
const db = await abrirBanco();
try {
  const n = await restaurar(db, arquivo);
  console.log(`Pronto: ${n} registros voltaram para o banco ${process.env.DATABASE_URL ? 'de DATABASE_URL' : 'local'}. Agora ligue o app. Todos precisam entrar de novo, com a mesma senha.`);
} catch (e) {
  console.error(`Nada foi gravado. ${e.message}`);
  process.exitCode = 1;
} finally { await db.fechar(); }
