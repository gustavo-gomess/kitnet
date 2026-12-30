import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { abrirBanco } from './db.js';
import { criarApp, garantirAdmin, garantirGestor } from './app.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const db = await abrirBanco();
if (process.env.GESTOR_CELULAR) await garantirGestor(db, { celular: process.env.GESTOR_CELULAR, senha: process.env.GESTOR_SENHA, trocar: process.env.GESTOR_TROCAR_SENHA?.trim().toLowerCase() === 'sim' });
else if (!(await db.q("select 1 from usuarios where papel='gestor'")).length) console.warn('Ainda não há gestor. Preencha GESTOR_CELULAR e GESTOR_SENHA no .env, ou rode "npm run exemplo".');
// Um erro aqui não pode deixar o app fora do ar para os inquilinos.
await garantirAdmin(db, { celular: process.env.ADMIN_CELULAR, senha: process.env.ADMIN_SENHA }).catch((e) => console.error('O acesso do administrador não foi mudado.', e.message));

const { app, gerarCobrancas, avisosDoDia } = criarApp(db);
const porta = Number(process.env.PORT) || 3000;
const servidor = app.listen(porta, () => {
  console.log(`App no ar: http://localhost:${porta}`);
  for (const i of Object.values(networkInterfaces()).flat()) if (i.family === 'IPv4' && !i.internal) console.log(`No celular, no mesmo Wi-Fi: http://${i.address}:${porta}`);
});
const rotina = () => gerarCobrancas().then(() => avisosDoDia()).catch((e) => console.error(e));
rotina();
setInterval(rotina, 3600_000).unref();
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => servidor.close(() => db.fechar().then(() => process.exit(0))) && servidor.closeAllConnections());
