import express from 'express';
import QRCode from 'qrcode';
import { randomBytes, randomInt, scrypt, createHash, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { createGzip } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import * as calc from './calculos.js';
import { codigoPix } from './pix.js';
import * as asaas from './asaas.js';
import { rotasAdmin } from './admin.js';
import { DIAS_ENTRE_COPIAS, lerCopia } from './copia.js';
import { TEXTOS_PUSH, criarChaves, enviarPush, lerInscricao } from './push.js';
import { MODELOS_ZAP, enviarZap, zapLigado } from './whatsapp.js';
import { MODELOS, preencher, contratoPDF, reciboPDF, relatorioPDF, evolucaoPDF } from './contrato.js';

const scryptP = promisify(scrypt);
const sha = (s) => createHash('sha256').update(s).digest('hex');
export async function hashSenha(s) {
  const sal = randomBytes(16).toString('hex');
  return `${sal}:${(await scryptP(s, sal, 32)).toString('hex')}`;
}
async function senhaCerta(s, guardada) {
  const [sal, h] = guardada.split(':');
  return timingSafeEqual(Buffer.from(h, 'hex'), await scryptP(s, sal, 32));
}

class Aviso extends Error { constructor(texto, status = 400, campo) { super(texto); this.status = status; this.campo = campo; } }
const exige = (cond, texto, status, campo) => { if (!cond) throw new Aviso(texto, status, campo); };
const SENHA = /^\d{6}$/; // a tela de entrar só aceita 6 números
const senhaSorteada = () => String(randomInt(1_000_000)).padStart(6, '0');
const numeros = (s) => String(s ?? '').replace(/\D/g, '');
const texto = (s, max = 500) => String(s ?? '').trim().slice(0, max);
const centavos = (n, rotulo, min = 0) => { exige(Number.isInteger(n) && n >= min && n <= 100_000_000, `Confira o valor: ${rotulo}. Digite só o número, como 800,50.`); return n; };

const AJUSTES = { nome: '', documento: '', whatsapp: '', pix_chave: '', cidade: '', luz_preco: '', modelo_kitnet: MODELOS.kitnet, modelo_box: MODELOS.box, modelo_renovacao: MODELOS.renovacao };
export const DOCUMENTOS = { kitnet: ['frente', 'verso', 'renda'], box: ['frente', 'verso'] };
const ABERTAS = "('analise','assinar','conferir','ativa')";

function tipoReal(b) {
  if (b.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (b[0] === 0xff && b[1] === 0xd8) return 'image/jpeg';
  if (b.subarray(1, 4).toString('latin1') === 'PNG') return 'image/png';
  if (b.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
}
const EXTENSAO = { 'application/pdf': '.pdf', 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const pdfAssinado = (b) => b.includes('/ByteRange') && b.includes('/Contents');

// "mandarPush" existe para o teste trocar o envio de verdade por um falso.
export function criarApp(db, { mandarPush = enviarPush } = {}) {
  const { q, tx } = db;
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'self'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'" });
    if (process.env.NODE_ENV === 'production') res.set('Strict-Transport-Security', 'max-age=15552000');
    if (req.path.startsWith('/api')) res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '200kb' }));

  // ---------- quem está usando ----------
  const cookie = (req) => /(?:^|; )sessao=([a-f0-9]{64})/.exec(req.headers.cookie ?? '')?.[1];
  app.use('/api', async (req, _res, next) => {
    const t = cookie(req);
    if (t) [req.eu] = await q('select u.id, u.papel, u.nome, u.celular, u.cpf, u.guia from sessoes s join usuarios u on u.id = s.usuario_id where s.token_hash = $1 and s.expira_em > now()', [sha(t)]);
    next();
  });
  const logado = (req, _res, next) => { exige(req.eu, 'Entre com seu celular e senha.', 401); next(); };
  const gestor = (req, _res, next) => { exige(req.eu, 'Entre com seu celular e senha.', 401); exige(req.eu.papel === 'gestor', 'Só o gestor pode fazer isso.', 403); next(); };
  // Unidades e dados do dono: o administrador usa as mesmas telas.
  const cuida = (req, res, next) => (req.eu?.papel === 'admin' ? next() : gestor(req, res, next));

  async function abrirSessao(res, id) {
    const t = randomBytes(32).toString('hex');
    await q("insert into sessoes values ($1, $2, now() + interval '90 days')", [sha(t), id]);
    await q('delete from sessoes where expira_em < now()');
    res.cookie('sessao', t, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 90 * 86400000, path: '/' });
  }
  // Segura robôs que criam cadastros ou testam senhas em vários celulares. Folgado, porque várias pessoas podem usar a mesma internet.
  function limite(maximo, minutos) {
    let vezes = new Map(), ate = 0;
    return (req, _res, next) => {
      if (Date.now() > ate) { vezes = new Map(); ate = Date.now() + minutos * 60_000; }
      const n = (vezes.get(req.ip) ?? 0) + 1;
      vezes.set(req.ip, n);
      exige(n <= maximo, 'Muitas tentativas nesta internet. Espere um pouco e tente de novo.', 429);
      next();
    };
  }
  const lerAjustes = async () => ({ ...AJUSTES, ...Object.fromEntries((await q('select * from ajustes')).map((a) => [a.chave, a.valor])) });

  app.get('/api/eu', async (req, res) => {
    const a = await lerAjustes();
    res.json({ eu: req.eu ?? null, dono: { nome: a.nome, whatsapp: a.whatsapp } });
  });

  // Guia de primeiro acesso. Depois de terminado, abrir de novo não faz ele voltar a aparecer sozinho.
  app.put('/api/guia', cuida, async (req, res) => {
    const passo = String(req.body.passo ?? '');
    exige(/^([1-9]|fim)$/.test(passo), 'Passo desconhecido.');
    await q("update usuarios set guia=$2 where id=$1 and guia is distinct from 'fim'", [req.eu.id, passo]);
    res.json({ ok: true });
  });

  app.post('/api/conta', limite(30, 60), async (req, res) => {
    const nome = texto(req.body.nome, 100);
    const celular = numeros(req.body.celular);
    const senha = String(req.body.senha ?? '');
    exige(nome.length >= 3, 'Escreva seu nome completo.', 400, 'nome');
    exige(/^\d{10,11}$/.test(celular), 'Confira o celular. Escreva o DDD e o número.', 400, 'celular');
    exige(SENHA.test(senha), 'A senha precisa ter 6 números.', 400, 'senha');
    const [u] = await q("insert into usuarios (papel, nome, celular, senha_hash) values ('inquilino',$1,$2,$3) on conflict (celular) do nothing returning id", [nome, celular, await hashSenha(senha)]);
    exige(u, 'Esse celular já tem cadastro. Toque em "Já tenho cadastro" para entrar.', 409, 'celular');
    await abrirSessao(res, u.id);
    res.json({ ok: true });
  });

  // Confere a senha, conta os erros e bloqueia por 15 minutos no quinto. Devolve a pessoa só se a senha estiver certa.
  async function conferirSenha(celular, senha) {
    const [u] = await q('select *, coalesce(bloqueado_ate > now(), false) as bloqueado from usuarios where celular = $1', [celular]);
    exige(!u?.bloqueado, 'Muitas tentativas. Espere 15 minutos e tente de novo.', 429);
    const certa = u && (await senhaCerta(String(senha ?? ''), u.senha_hash));
    if (u && !certa) await q("update usuarios set erros = case when erros >= 4 then 0 else erros + 1 end, bloqueado_ate = case when erros >= 4 then now() + interval '15 minutes' end where id = $1", [u.id]);
    if (!certa) return null;
    await q('update usuarios set erros = 0, bloqueado_ate = null where id = $1', [u.id]);
    return u;
  }

  app.post('/api/entrar', limite(100, 15), async (req, res) => {
    const u = await conferirSenha(numeros(req.body.celular), req.body.senha);
    exige(u, 'Celular ou senha errados. Confira e tente de novo.', 401);
    await abrirSessao(res, u.id);
    res.json({ papel: u.papel });
  });

  app.post('/api/sair', async (req, res) => {
    const t = cookie(req);
    if (t) await q('delete from sessoes where token_hash = $1', [sha(t)]);
    res.clearCookie('sessao', { path: '/' }).json({ ok: true });
  });

  app.put('/api/senha', logado, async (req, res) => {
    const nova = String(req.body.nova ?? '');
    exige(SENHA.test(nova), 'A senha nova precisa ter 6 números.', 400, 'nova');
    exige(await conferirSenha(req.eu.celular, req.body.atual), 'A senha atual está errada. Confira e tente de novo.', 400, 'atual');
    const hash = await hashSenha(nova);
    await tx(async (fn) => {
      await fn('update usuarios set senha_hash = $2 where id = $1', [req.eu.id, hash]);
      await fn('delete from sessoes where usuario_id = $1 and token_hash <> $2', [req.eu.id, sha(cookie(req))]);
    });
    res.json({ ok: true });
  });

  // ---------- arquivos (documentos, fotos, contratos) ----------
  async function guardar(dono, dados, nome, { publico = false, fn = q } = {}) {
    const mime = tipoReal(dados);
    exige(mime, 'Esse arquivo não serve. Envie uma foto ou um PDF.');
    const id = randomBytes(16).toString('hex');
    await fn('insert into arquivos (id, dono_id, mime, nome, dados, publico) values ($1,$2,$3,$4,$5,$6)', [id, dono, mime, nome, dados, publico]);
    return id;
  }
  const corpoArquivo = [logado, express.raw({ type: () => true, limit: '10mb' })];
  const temArquivo = (req) => exige(Buffer.isBuffer(req.body) && req.body.length > 0, 'Escolha um arquivo.');

  app.get('/api/arquivos/:id', async (req, res) => {
    const [a] = await q('select * from arquivos where id = $1', [req.params.id]);
    exige(a && (a.publico || req.eu?.papel === 'gestor' || (req.eu && a.dono_id === req.eu.id)), 'Arquivo não encontrado.', 404);
    if (a.publico) res.set('Cache-Control', 'public, max-age=86400');
    const ext = EXTENSAO[a.mime] ?? ''; // sem ela, o celular pode não saber abrir o arquivo baixado
    res.set({ 'Content-Type': a.mime, 'Content-Disposition': `${req.query.baixar ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(a.nome.endsWith(ext) ? a.nome : a.nome + ext)}` });
    res.send(Buffer.from(a.dados));
  });

  // ---------- unidades ----------
  // "fotos": a principal primeiro, depois as outras na ordem em que chegaram.
  const SQL_UNIDADE = `select u.*, array_remove(array[u.foto_id] || array(select f.arquivo_id from fotos_unidade f where f.unidade_id = u.id order by f.id), null) as fotos, not exists (select 1 from locacoes l where l.unidade_id = u.id and l.situacao in ${ABERTAS}) as livre from unidades u`;
  app.get('/api/unidades', async (req, res) => {
    const todas = ['gestor', 'admin'].includes(req.eu?.papel);
    const lista = await q(`${SQL_UNIDADE} ${todas ? '' : 'where not u.oculta'} order by u.tipo desc, u.nome`);
    res.json(todas ? lista : lista.map(({ endereco, ...u }) => u)); // o anúncio não diz onde fica
  });
  const dadosUnidade = (b) => {
    const nome = texto(b.nome, 60);
    exige(nome, 'Dê um nome para a unidade.');
    exige(['kitnet', 'box'].includes(b.tipo), 'Escolha kitnet ou box.');
    const valor = centavos(b.valor_centavos, 'aluguel', 1);
    const caucao = centavos(b.caucao_centavos, 'caução');
    exige(b.tipo !== 'kitnet' || caucao <= valor * 3, 'Na kitnet, o caução pode ser de no máximo 3 aluguéis.');
    const luz = String(b.cota_kwh ?? '').trim();
    exige(/^\d{0,5}$/.test(luz), 'Confira a luz incluída. Escreva só o número inteiro de kWh, sem letras nem vírgula. Exemplo: 100.');
    const cota = luz === '' ? null : Number(luz);
    const endereco = texto(b.endereco, 200).replace(/\s+/g, ' ').replace(/[.,;\s]+$/, ''); // no contrato, a frase continua depois dele
    return [b.tipo, nome, texto(b.descricao), valor, caucao, Boolean(b.oculta), cota, endereco];
  };
  const nomeLivre = (lista, nome, id) => exige(!lista.some((u) => u.id !== id && u.nome.toLowerCase() === nome.toLowerCase()), `Já existe uma unidade chamada "${nome}". Escolha outro nome.`, 409);
  app.post('/api/unidades', cuida, async (req, res) => {
    const dados = dadosUnidade(req.body);
    nomeLivre(await q('select id, nome from unidades'), dados[1]);
    res.json((await q('insert into unidades (tipo,nome,descricao,valor_centavos,caucao_centavos,oculta,cota_kwh,endereco) values ($1,$2,$3,$4,$5,$6,$7,$8) returning *', dados))[0]);
  });
  app.put('/api/unidades/:id', cuida, async (req, res) => {
    const dados = dadosUnidade(req.body);
    const lista = await q(SQL_UNIDADE);
    const atual = lista.find((u) => u.id === Number(req.params.id));
    exige(atual, 'Unidade não encontrada.', 404);
    nomeLivre(lista, dados[1], atual.id);
    exige(atual.livre || atual.tipo === dados[0], 'Não dá para trocar entre kitnet e box agora: esta unidade tem um aluguel ou pedido em andamento. Troque depois que ele terminar.', 409);
    res.json((await q('update unidades set tipo=$1,nome=$2,descricao=$3,valor_centavos=$4,caucao_centavos=$5,oculta=$6,cota_kwh=$7,endereco=$8 where id=$9 returning *', [...dados, atual.id]))[0]);
  });
  app.put('/api/unidades/:id/foto', cuida, corpoArquivo[1], async (req, res) => {
    temArquivo(req);
    exige(tipoReal(req.body)?.startsWith('image/'), 'Envie uma foto.');
    res.json(await tx(async (fn) => {
      const [u] = await fn('select id, foto_id from unidades where id = $1 for update', [Number(req.params.id) || 0]);
      exige(u, 'Unidade não encontrada.', 404);
      const id = await guardar(req.eu.id, req.body, 'foto', { publico: true, fn });
      await fn('update unidades set foto_id = $1 where id = $2', [id, u.id]);
      await fn('delete from arquivos where id = $1', [u.foto_id]);
      return { foto_id: id };
    }));
  });
  const MAX_FOTOS = 6;
  app.put('/api/unidades/:id/fotos', cuida, corpoArquivo[1], async (req, res) => {
    temArquivo(req);
    exige(tipoReal(req.body)?.startsWith('image/'), 'Envie uma foto.');
    res.json(await tx(async (fn) => {
      const [u] = await fn('select id, foto_id from unidades where id = $1 for update', [Number(req.params.id) || 0]);
      exige(u, 'Unidade não encontrada.', 404);
      const [{ n }] = await fn('select count(*)::int as n from fotos_unidade where unidade_id = $1', [u.id]);
      exige(n + (u.foto_id ? 1 : 0) < MAX_FOTOS, `Cada unidade pode ter até ${MAX_FOTOS} fotos. Apague uma para colocar outra.`, 409);
      const id = await guardar(req.eu.id, req.body, 'foto', { publico: true, fn });
      await fn(u.foto_id ? 'insert into fotos_unidade (arquivo_id, unidade_id) values ($1,$2)' : 'update unidades set foto_id = $1 where id = $2', [id, u.id]);
      return { id };
    }));
  });
  // Troca de lugar com a principal: nenhum arquivo some.
  app.put('/api/unidades/:id/fotos/:foto/principal', cuida, async (req, res) => {
    await tx(async (fn) => {
      const [u] = await fn('select id, foto_id from unidades where id = $1 for update', [Number(req.params.id) || 0]);
      if (u?.foto_id === req.params.foto) return;
      exige(u && (await fn('update fotos_unidade set arquivo_id = $1 where unidade_id = $2 and arquivo_id = $3 returning id', [u.foto_id, u.id, req.params.foto])).length, 'Essa foto já foi apagada. Abra a tela de novo.', 404);
      await fn('update unidades set foto_id = $1 where id = $2', [req.params.foto, u.id]);
    });
    res.json({ ok: true });
  });
  // Apagar a principal põe a próxima no lugar.
  app.delete('/api/unidades/:id/fotos/:foto', cuida, async (req, res) => {
    await tx(async (fn) => {
      const [u] = await fn('select id, foto_id from unidades where id = $1 for update', [Number(req.params.id) || 0]);
      const outras = u ? await fn('select arquivo_id from fotos_unidade where unidade_id = $1 order by id', [u.id]) : [];
      const principal = u?.foto_id === req.params.foto;
      exige(principal || outras.some((f) => f.arquivo_id === req.params.foto), 'Essa foto já foi apagada. Abra a tela de novo.', 404);
      if (principal) {
        await fn('update unidades set foto_id = $1 where id = $2', [outras[0]?.arquivo_id ?? null, u.id]);
        await fn('delete from fotos_unidade where arquivo_id = $1', [outras[0]?.arquivo_id ?? null]);
      }
      await fn('delete from arquivos where id = $1', [req.params.foto]);
    });
    res.json({ ok: true });
  });

  // ---------- locações ----------
  // Luz: antes do contrato mostra a cota da unidade; depois dele vale só a que foi combinada (vazia = não cobra).
  const SQL_LOCACAO = `select l.*, u.nome as unidade, u.tipo, u.descricao as unidade_descricao, u.endereco as unidade_endereco, u.valor_centavos as unidade_valor, u.caucao_centavos as unidade_caucao, u.cota_kwh as unidade_cota,
    exists (select 1 from documentos d where d.locacao_id = l.id) as tem_documentos,
    case when l.situacao in ('documentos','analise') then u.cota_kwh else l.cota_kwh end as cota,
    p.nome as inquilino, p.celular, p.cpf from locacoes l join unidades u on u.id = l.unidade_id join usuarios p on p.id = l.inquilino_id`;
  async function locacao(req, situacoes) {
    const [l] = await q(`${SQL_LOCACAO} where l.id = $1`, [Number(req.params.id) || 0]);
    exige(l && (req.eu.papel === 'gestor' || l.inquilino_id === req.eu.id), 'Locação não encontrada.', 404);
    exige(!situacoes || situacoes.includes(l.situacao), 'Essa etapa já passou. Atualize a tela.', 409);
    return l;
  }
  // Contratos guardados agora. Trava a locação, para dois envios juntos não deixarem arquivo esquecido.
  const contratosDe = async (fn, id) => (await fn('select contrato_id, assinado_id, final_id from locacoes where id=$1 for update', [id]))[0];
  const comRespostas = async (lista) => {
    const todas = await q('select * from respostas where reclamacao_id = any($1) order by id', [lista.map((r) => r.id)]);
    return lista.map((r) => ({ ...r, respostas: todas.filter((x) => x.reclamacao_id === r.id) }));
  };
  async function detalhes(l) {
    await gerarCobrancas();
    const [cobrancas, documentos, reclamacoes, leituras, [assinado]] = [
      await q('select * from cobrancas where locacao_id = $1 order by vencimento, tipo desc, id', [l.id]),
      await q('select tipo, arquivo_id from documentos where locacao_id = $1', [l.id]),
      await comRespostas(await q('select * from reclamacoes where locacao_id = $1 order by id desc', [l.id])),
      await q('select *, preco::float8 as preco from leituras where locacao_id = $1 order by id desc', [l.id]),
      l.assinado_id ? await q('select mime from arquivos where id = $1', [l.assinado_id]) : [],
    ];
    const termos = (await q('select r.*, a.mime from renovacoes r left join arquivos a on a.id = r.assinado_id where r.locacao_id = $1 order by r.id desc', [l.id]))
      .map(({ mime, ...r }) => ({ ...r, unidade: l.unidade, fim: calc.somaMeses(l.inicio, r.desde + r.meses), assinado_papel: Boolean(mime?.startsWith('image/')) }));
    const vistoria = await q('select id, momento, observacao, arquivo_id, criado_em from fotos_vistoria where locacao_id = $1 order by id', [l.id]);
    const fim = l.inicio && calc.somaMeses(l.inicio, l.meses);
    const ativa = l.situacao === 'ativa';
    const prazoNovo = ativa && calc.somaMeses(l.inicio, l.meses_antes); // já renovado, se ainda não começou
    return {
      valor_atual: l.inicio && calc.valorNoMes(l, calc.hoje()), renovacao: termos.find((r) => ['assinar', 'conferir'].includes(r.situacao)) ?? null, renovacoes: termos.filter((r) => r.situacao === 'ativa'),
      renovado_de: ativa && prazoNovo > calc.hoje() && l.meses_antes ? prazoNovo : null, renovar_de: ativa ? calc.somaMeses(l.inicio, calc.mesesAteRenovar(l)) : null, terminando: ativa && fim <= calc.somaDias(calc.hoje(), PERTO_DO_FIM),
      ...l, unidade_endereco: undefined, assinado_papel: Boolean(assinado?.mime.startsWith('image/')), documentos, reclamacoes, leituras, vistoria, documentos_pedidos: DOCUMENTOS[l.tipo],
      fim,
      cobrancas: cobrancas.map((c) => ({ ...verCobranca(c), luz: leituras.find((x) => x.cobranca_id === c.id) })),
      avisar_30: ativa && calc.avisarTrintaDias(l),
      saida_hoje: l.situacao === 'ativa' ? calc.multaSaida(l, calc.hoje()).valor : null,
    };
  }
  const PERTO_DO_FIM = 60; // dias
  const verCobranca = (c) => ({ ...c, valor_hoje: calc.valorHoje(c), faltam: calc.dias(calc.hoje(), c.vencimento) });

  app.get('/api/locacoes', logado, async (req, res) => {
    const dele = req.eu.papel === 'inquilino';
    const lista = await q(`${SQL_LOCACAO} ${dele ? 'where l.inquilino_id = $1' : ''} order by l.id desc`, dele ? [req.eu.id] : []);
    res.json(dele ? await Promise.all(lista.map(detalhes)) : lista);
  });
  app.get('/api/locacoes/:id', logado, async (req, res) => {
    const l = await locacao(req);
    res.json({ ...await detalhes(l), ...(req.eu.papel === 'gestor' && { unidade_endereco: l.unidade_endereco }) }); // a pessoa lê o endereço no contrato
  });

  app.post('/api/locacoes', logado, async (req, res) => {
    exige(req.eu.papel === 'inquilino', 'Entre com a conta de inquilino para alugar.');
    const [u] = await q(`${SQL_UNIDADE} where u.id = $1 and not u.oculta`, [Number(req.body.unidade_id) || 0]);
    exige(u?.livre, 'Essa unidade acabou de ser reservada. Escolha outra.', 409);
    const [ja] = await q("select id from locacoes where inquilino_id = $1 and unidade_id = $2 and situacao = 'documentos'", [req.eu.id, u.id]);
    res.json(ja ?? (await q('insert into locacoes (unidade_id, inquilino_id) values ($1,$2) returning id', [u.id, req.eu.id]))[0]);
  });

  // Quem já mora lá: o gestor cria o acesso e o pedido de uma vez, sem documentos. Daí em diante é o caminho de sempre.
  app.post('/api/moradores', gestor, async (req, res) => {
    const nome = texto(req.body.nome, 100), celular = numeros(req.body.celular), cpf = numeros(req.body.cpf);
    exige(nome.length >= 3, 'Escreva o nome completo da pessoa.', 400, 'nome');
    exige(/^\d{10,11}$/.test(celular), 'Confira o celular. Escreva o DDD e o número.', 400, 'celular');
    exige(calc.cpfValido(cpf), 'Esse CPF não está certo. Confira os números.', 400, 'cpf');
    const [u] = await q(`${SQL_UNIDADE} where u.id = $1`, [Number(req.body.unidade_id) || 0]); // pode estar escondida do anúncio
    exige(u, 'Escolha a kitnet ou o box.', 400, 'unidade_id');
    const ocupada = `${u.nome} já tem um aluguel ou pedido em andamento. Escolha outra.`;
    exige(u.livre, ocupada, 409, 'unidade_id');
    const senha = senhaSorteada(), hash = await hashSenha(senha);
    try {
      const id = await tx(async (fn) => {
        const [p] = await fn("insert into usuarios (papel, nome, celular, cpf, senha_hash) values ('inquilino',$1,$2,$3,$4) on conflict (celular) do nothing returning id", [nome, celular, cpf, hash]);
        exige(p, 'Esse celular já tem cadastro no app, e nada foi mudado nele. Confira o número. Se for mesmo o da pessoa, peça para ela entrar no app e fazer o pedido.', 409, 'celular');
        return (await fn("insert into locacoes (unidade_id, inquilino_id, situacao) values ($1,$2,'analise') returning id", [u.id, p.id]))[0].id;
      });
      res.json({ id, senha });
    } catch (e) {
      if (e.code === '23505') throw new Aviso(ocupada, 409, 'unidade_id');
      throw e;
    }
  });

  app.put('/api/locacoes/:id/cpf', logado, async (req, res) => {
    const l = await locacao(req, ['documentos']);
    const cpf = numeros(req.body.cpf);
    exige(calc.cpfValido(cpf), 'Esse CPF não está certo. Confira os números.');
    await q('update usuarios set cpf = $1 where id = $2', [cpf, l.inquilino_id]);
    res.json({ ok: true });
  });

  app.put('/api/locacoes/:id/documentos/:tipo', ...corpoArquivo, async (req, res) => {
    temArquivo(req);
    const l = await locacao(req, ['documentos']);
    exige(DOCUMENTOS[l.tipo].includes(req.params.tipo), 'Documento desconhecido.');
    await tx(async (fn) => {
      await fn('delete from arquivos where id = (select arquivo_id from documentos where locacao_id=$1 and tipo=$2)', [l.id, req.params.tipo]);
      const id = await guardar(l.inquilino_id, req.body, `documento-${req.params.tipo}`, { fn });
      await fn('insert into documentos values ($1,$2,$3)', [l.id, req.params.tipo, id]);
    });
    res.json({ ok: true });
  });

  app.post('/api/locacoes/:id/enviar', logado, async (req, res) => {
    const l = await locacao(req, ['documentos']);
    exige(l.cpf, 'Falta o seu CPF.');
    const [{ n }] = await q('select count(*)::int as n from documentos where locacao_id = $1', [l.id]);
    exige(n === DOCUMENTOS[l.tipo].length, 'Falta enviar um documento.');
    try {
      await q("update locacoes set situacao = 'analise' where id = $1", [l.id]);
    } catch (e) {
      if (e.code === '23505') throw new Aviso('Essa unidade acabou de ser reservada por outra pessoa. Escolha outra.', 409);
      throw e;
    }
    avisarDono(`pedido-${l.id}`, 'pedido_novo');
    res.json({ ok: true });
  });

  // desistir (inquilino) ou recusar (gestor), antes de a locação começar
  app.post('/api/locacoes/:id/cancelar', logado, async (req, res) => {
    const l = await locacao(req, ['documentos', 'analise', 'assinar', 'conferir']);
    const motivo = req.eu.papel === 'gestor' ? texto(req.body.motivo, 300) || (l.situacao === 'documentos' ? 'O pedido ficou pela metade, e o dono encerrou. Se ainda quiser alugar, peça de novo.' : 'O pedido não foi aprovado.') : `Você desistiu do pedido.${(await q('select 1 from documentos where locacao_id=$1', [l.id])).length ? ' Os documentos que você enviou foram apagados.' : ''}`;
    await tx(async (fn) => {
      const antes = await contratosDe(fn, l.id);
      await fn("update locacoes set situacao='recusada', motivo=$2, pela_metade=$3, contrato_id=null, contrato_texto=null, assinado_id=null, final_id=null where id=$1", [l.id, motivo, req.eu.papel === 'gestor' && l.situacao === 'documentos']);
      // LGPD: sem locação, não há motivo para guardar os documentos.
      await fn('delete from arquivos where id in (select arquivo_id from documentos where locacao_id=$1 union select arquivo_id from fotos_vistoria where locacao_id=$1) or id in ($2,$3,$4)', [l.id, antes.contrato_id, antes.assinado_id, antes.final_id]);
    });
    if (req.eu.papel === 'gestor') await contar(l, 'pedido_encerrado');
    res.json({ ok: true });
  });

  // Quem já saiu: o gestor decide quando apagar. O app não apaga sozinho por prazo.
  app.delete('/api/locacoes/:id/documentos', gestor, async (req, res) => {
    const l = await locacao(req, ['encerrada']);
    await q('delete from arquivos where id in (select arquivo_id from documentos where locacao_id=$1)', [l.id]);
    res.json({ ok: true });
  });

  app.post('/api/locacoes/:id/aprovar', gestor, async (req, res) => {
    const l = await locacao(req, ['analise', 'assinar']);
    const b = req.body;
    exige(calc.dataValida(b.inicio), 'Confira a data de início.');
    exige(Number.isInteger(b.meses) && b.meses >= 1 && b.meses <= 60, 'Escreva o prazo em meses inteiros, de 1 a 60. Exemplo: 6.');
    const diaVence = b.dia_vencimento ?? null;
    exige(diaVence === null || (Number.isInteger(diaVence) && diaVence >= 1 && diaVence <= 28), 'Escolha um dia de vencimento de 1 a 28.');
    const termos = { ...l, inicio: b.inicio, dia_vencimento: diaVence, meses: b.meses, valor_centavos: centavos(b.valor_centavos, 'aluguel', 1), caucao_centavos: centavos(b.caucao_centavos, 'caução'), multa_centavos: centavos(b.multa_centavos, 'multa'), cota_kwh: l.unidade_cota };
    exige(l.tipo !== 'kitnet' || termos.caucao_centavos <= termos.valor_centavos * 3, 'Na kitnet, o caução pode ser de no máximo 3 aluguéis.');
    const ajustes = await lerAjustes();
    exige(ajustes.nome && ajustes.documento, 'Antes, preencha seu nome e CPF em Mais > Meus dados. Eles entram no contrato.');
    exige(termos.cota_kwh === null || Number(ajustes.luz_preco) > 0, 'Antes, preencha o preço do kWh em Mais > Meus dados. Ele entra no contrato.');
    if (b.so_conferir) return res.json({ ok: true }); // a tela mostra o resumo antes de criar
    const contrato = preencher(ajustes[`modelo_${l.tipo}`], { ajustes, usuario: { nome: l.inquilino, cpf: l.cpf, celular: l.celular }, unidade: { nome: l.unidade, descricao: l.unidade_descricao, endereco: l.unidade_endereco }, locacao: termos });
    const doc = await contratoPDF(contrato);
    await tx(async (fn) => {
      const antes = await contratosDe(fn, l.id);
      const id = await guardar(l.inquilino_id, doc, `contrato-${l.unidade}.pdf`, { fn });
      await fn("update locacoes set situacao='assinar', inicio=$2, meses=$3, valor_centavos=$4, caucao_centavos=$5, multa_centavos=$6, contrato_id=$7, contrato_texto=$8, cota_kwh=$9, dia_vencimento=$10, assinado_id=null, final_id=null where id=$1",
        [l.id, termos.inicio, termos.meses, termos.valor_centavos, termos.caucao_centavos, termos.multa_centavos, id, contrato, termos.cota_kwh, termos.dia_vencimento]);
      // O contrato mudou: o antigo e as assinaturas dele não valem mais.
      await fn('delete from arquivos where id in ($1,$2,$3)', [antes.contrato_id, antes.assinado_id, antes.final_id]);
    });
    if (l.situacao === 'analise') await contar(l, 'pedido_aprovado', `aprovado-${l.id}`);
    else await contar(l, 'assinar_de_novo');
    res.json({ ok: true });
  });

  app.put('/api/locacoes/:id/assinado', ...corpoArquivo, async (req, res) => {
    temArquivo(req);
    const l = await locacao(req, ['assinar', 'conferir']);
    if (req.eu.papel !== 'gestor') {
      exige(tipoReal(req.body) === 'application/pdf', 'Isso é uma foto. Escolha o contrato que você baixou do site do Gov.br.');
      exige(pdfAssinado(req.body), 'Esse contrato ainda está sem assinatura. Assine no Gov.br, toque em "Baixar arquivo assinado" e envie esse arquivo.');
    }
    await tx(async (fn) => {
      const antes = await contratosDe(fn, l.id);
      const id = await guardar(l.inquilino_id, req.body, `contrato-assinado${EXTENSAO[tipoReal(req.body)]}`, { fn });
      await fn("update locacoes set situacao='conferir', assinado_id=$2 where id=$1", [l.id, id]);
      await fn('delete from arquivos where id=$1', [antes.assinado_id]);
    });
    res.json({ ok: true });
  });
  app.post('/api/locacoes/:id/devolver', gestor, async (req, res) => {
    const l = await locacao(req, ['conferir']);
    await tx(async (fn) => {
      const antes = await contratosDe(fn, l.id);
      await fn("update locacoes set situacao='assinar', motivo=$2, final_id=null where id=$1", [l.id, texto(req.body.motivo, 300) || 'O contrato precisa ser assinado de novo.']);
      // As duas assinaturas eram do contrato devolvido. Sem apagar, ele seria baixado no lugar do novo.
      await fn('delete from arquivos where id=$1', [antes.final_id]);
    });
    await contar(l, 'assinar_de_novo');
    res.json({ ok: true });
  });
  // contrato final, com a assinatura do dono também
  app.put('/api/locacoes/:id/final', gestor, corpoArquivo[1], async (req, res) => {
    temArquivo(req);
    const l = await locacao(req, ['conferir', 'ativa']);
    await tx(async (fn) => {
      const antes = await contratosDe(fn, l.id);
      const id = await guardar(l.inquilino_id, req.body, `contrato-final${EXTENSAO[tipoReal(req.body)]}`, { fn });
      await fn('update locacoes set final_id=$2 where id=$1', [l.id, id]);
      await fn('delete from arquivos where id=$1', [antes.final_id]);
    });
    res.json({ ok: true });
  });
  app.post('/api/locacoes/:id/ativar', gestor, async (req, res) => {
    const l = await locacao(req, ['conferir']);
    await tx(async (fn) => {
      await fn("update locacoes set situacao='ativa', motivo=null where id=$1", [l.id]);
      if (l.caucao_centavos > 0) await fn("insert into cobrancas (locacao_id,tipo,descricao,vencimento,valor_centavos) values ($1,'caucao','Caução',$2,$3)", [l.id, l.inicio, l.caucao_centavos]);
    });
    await gerarCobrancas();
    // Quem já morava lá antes do app: o que venceu até ontem já tinha sido pago.
    if (req.body.ja_pagos === true) await q("update cobrancas set situacao='paga', paga_em=vencimento, valor_pago_centavos=valor_centavos, forma='pago antes do app' where locacao_id=$1 and tipo in ('aluguel','caucao') and situacao='aberta' and vencimento < $2", [l.id, calc.hoje()]);
    await contar(l, 'contrato_confirmado', undefined, [calc.dataBR(calc.somaMeses(l.inicio, l.meses))]);
    res.json({ ok: true });
  });

  // ---------- vistoria ----------
  // O arquivo é da pessoa: ela vê as fotos do aluguel dela, mas só o gestor coloca e apaga.
  const MAX_VISTORIA = 40; // por aluguel, em cada momento
  app.put('/api/locacoes/:id/vistoria/:momento', gestor, corpoArquivo[1], async (req, res) => {
    temArquivo(req);
    const l = await locacao(req, ['conferir', 'ativa', 'encerrada']), { momento } = req.params;
    exige(['entrada', 'saida'].includes(momento), 'Escolha entrada ou saída.');
    exige(tipoReal(req.body)?.startsWith('image/'), 'Envie uma foto.');
    res.json(await tx(async (fn) => {
      const [atual] = await fn('select situacao from locacoes where id=$1 for update', [l.id]);
      exige(['conferir', 'ativa', 'encerrada'].includes(atual.situacao), 'Essa etapa já passou. Atualize a tela.', 409);
      const [{ n }] = await fn('select count(*)::int as n from fotos_vistoria where locacao_id=$1 and momento=$2', [l.id, momento]);
      exige(n < MAX_VISTORIA, `Já tem ${MAX_VISTORIA} fotos aqui, que é o máximo. Apague uma para colocar outra.`, 409);
      const arquivo = await guardar(l.inquilino_id, req.body, `vistoria-${momento}`, { fn });
      return (await fn('insert into fotos_vistoria (locacao_id, momento, arquivo_id) values ($1,$2,$3) returning id', [l.id, momento, arquivo]))[0];
    }));
  });
  app.put('/api/vistoria/:id', gestor, async (req, res) => {
    const r = await q('update fotos_vistoria set observacao=$2 where id=$1 returning id', [Number(req.params.id) || 0, texto(req.body.observacao, 300)]);
    exige(r.length, 'Essa foto já foi apagada. Abra a tela de novo.', 404);
    res.json({ ok: true });
  });
  app.delete('/api/vistoria/:id', gestor, async (req, res) => {
    const r = await q('delete from arquivos where id = (select arquivo_id from fotos_vistoria where id=$1) returning id', [Number(req.params.id) || 0]);
    exige(r.length, 'Essa foto já foi apagada. Abra a tela de novo.', 404);
    res.json({ ok: true });
  });

  // ---------- renovação ----------
  app.put('/api/locacoes/:id/quer-renovar', logado, async (req, res) => {
    const l = await locacao(req, ['ativa']);
    exige(req.eu.papel === 'inquilino', 'Só o inquilino responde isso.', 403);
    exige(typeof req.body.quer === 'boolean', 'Escolha se quer continuar.');
    await tx(async (fn) => {
      await fn('update locacoes set quer_renovar=$2 where id=$1', [l.id, req.body.quer ? 'sim' : 'nao']);
      if (req.body.quer) await fn('update locacoes set aviso_saida_em=null, saida_em=null where id=$1', [l.id]); // quem quer continuar não vai mais sair
      else await cancelarRenovacao(fn, l.id);
    });
    res.json({ ok: true });
  });
  // A pessoa avisa o dia em que vai sair, muda o dia ou desiste (data vazia). Quem termina o aluguel é o gestor.
  app.put('/api/locacoes/:id/aviso-saida', logado, async (req, res) => {
    const l = await locacao(req, ['ativa']);
    exige(req.eu.papel === 'inquilino', 'Só o inquilino avisa a própria saída.', 403);
    const { data } = req.body, dia = calc.hoje();
    exige(data === null || (calc.dataValida(data) && data >= dia && data >= l.inicio && data <= calc.somaMeses(dia, 12)), 'Confira o dia. Ele precisa ser de hoje em diante, em até 1 ano.');
    await tx(async (fn) => {
      const ok = await fn("update locacoes set aviso_saida_em=$2, saida_em=$3, quer_renovar=$4 where id=$1 and situacao='ativa' returning id", [l.id, data && dia, data, data && 'nao']);
      exige(ok.length, 'Este aluguel já terminou. Atualize a tela.', 409);
      if (data) await cancelarRenovacao(fn, l.id);
    });
    if (data && data !== l.saida_em) avisarDono(`sai-${l.id}-${data}-${esteMinuto()}`, 'vai_sair');
    res.json({ ok: true });
  });
  async function cancelarRenovacao(fn, id) {
    const [r] = await fn("select * from renovacoes where locacao_id=$1 and situacao in ('assinar','conferir') for update", [id]);
    if (!r) return;
    await fn("update renovacoes set situacao='cancelada', contrato_id=null, assinado_id=null where id=$1", [r.id]);
    await fn('delete from arquivos where id in ($1,$2)', [r.contrato_id, r.assinado_id]);
    await fn('delete from avisos where chave=$1 and erro is not null', [`renovacao-${r.id}`]);
  }
  app.post('/api/locacoes/:id/renovar', gestor, async (req, res) => {
    const l = await locacao(req, ['ativa']);
    const b = req.body;
    exige(calc.somaMeses(l.inicio, l.meses_antes) <= calc.hoje(), 'Este contrato já foi renovado, e o novo prazo ainda nem começou.', 409);
    exige(Number.isInteger(b.meses) && b.meses >= 1 && b.meses <= 60, 'Escreva o prazo em meses inteiros, de 1 a 60. Exemplo: 6.');
    const valor = centavos(b.valor_centavos, 'aluguel', 1), multa = centavos(b.multa_centavos, 'multa');
    exige(l.tipo !== 'kitnet' || l.caucao_centavos <= valor * 3, `O aluguel precisa ser de pelo menos ${calc.reais(Math.ceil(l.caucao_centavos / 3))}. Na kitnet, o caução guardado (${calc.reais(l.caucao_centavos)}) não pode passar de 3 aluguéis.`);
    const ajustes = await lerAjustes();
    exige(ajustes.nome && ajustes.documento, 'Antes, preencha seu nome e CPF em Mais > Meus dados. Eles entram no contrato.');
    const desde = calc.mesesAteRenovar(l), inicio = calc.somaMeses(l.inicio, desde);
    if (b.so_conferir) return res.json({ inicio, fim: calc.somaMeses(l.inicio, desde + b.meses) });
    const contrato = preencher(ajustes.modelo_renovacao, {
      ajustes, usuario: { nome: l.inquilino, cpf: l.cpf, celular: l.celular }, unidade: { nome: l.unidade, descricao: l.unidade_descricao, endereco: l.unidade_endereco }, locacao: { ...l, inicio, meses: b.meses, valor_centavos: valor, multa_centavos: multa },
      outros: { inicio_contrato: calc.dataBR(l.inicio), dia: calc.diaDoVencimento(l), fim: calc.dataBR(calc.somaMeses(l.inicio, desde + b.meses)), primeiro_vencimento: calc.dataBR(calc.vencimentoDoMes(l.inicio, desde + 1, l.dia_vencimento)) },
    });
    const doc = await contratoPDF(contrato);
    const id = await tx(async (fn) => {
      await contratosDe(fn, l.id); // trava, para dois toques não criarem duas
      await cancelarRenovacao(fn, l.id);
      const arquivo = await guardar(l.inquilino_id, doc, `contrato-renovacao-${l.unidade}.pdf`, { fn });
      return (await fn('insert into renovacoes (locacao_id,desde,inicio,meses,valor_centavos,multa_centavos,contrato_texto,contrato_id) values ($1,$2,$3,$4,$5,$6,$7,$8) returning id', [l.id, desde, inicio, b.meses, valor, multa, contrato, arquivo]))[0].id;
    });
    await contar(l, 'renovacao_pronta', `renovacao-${id}`, [calc.reais(valor)]);
    res.json({ ok: true });
  });
  async function renovacao(req, situacoes) {
    const l = await locacao(req, ['ativa']);
    const [r] = await q("select * from renovacoes where locacao_id=$1 and situacao in ('assinar','conferir')", [l.id]);
    exige(r && situacoes.includes(r.situacao), 'Essa etapa já passou. Atualize a tela.', 409);
    return { l, r };
  }
  // O inquilino manda assinado. O gestor manda o que foi assinado no papel ou o que tem as duas assinaturas.
  app.put('/api/locacoes/:id/renovacao/assinado', ...corpoArquivo, async (req, res) => {
    temArquivo(req);
    const { l, r } = await renovacao(req, ['assinar', 'conferir']);
    const dono = req.eu.papel === 'gestor';
    if (!dono) {
      exige(!r.dono_assinou, 'O dono já assinou este contrato. Não precisa enviar de novo.', 409);
      exige(tipoReal(req.body) === 'application/pdf', 'Isso é uma foto. Escolha o contrato que você baixou do site do Gov.br.');
      exige(pdfAssinado(req.body), 'Esse contrato ainda está sem assinatura. Assine no Gov.br, toque em "Baixar arquivo assinado" e envie esse arquivo.');
    }
    await tx(async (fn) => {
      const [antes] = await fn('select situacao, assinado_id from renovacoes where id=$1 for update', [r.id]);
      exige(['assinar', 'conferir'].includes(antes.situacao), 'Essa etapa já passou. Atualize a tela.', 409);
      const id = await guardar(l.inquilino_id, req.body, `contrato-renovacao-assinado${EXTENSAO[tipoReal(req.body)]}`, { fn });
      await fn("update renovacoes set situacao='conferir', assinado_id=$2, dono_assinou=$3, motivo=null where id=$1", [r.id, id, dono && r.situacao === 'conferir']);
      await fn('delete from arquivos where id=$1', [antes.assinado_id]);
    });
    res.json({ ok: true });
  });
  app.post('/api/locacoes/:id/renovacao/devolver', gestor, async (req, res) => {
    const { l, r } = await renovacao(req, ['conferir']);
    await tx(async (fn) => {
      await fn("update renovacoes set situacao='assinar', motivo=$2, assinado_id=null, dono_assinou=false where id=$1", [r.id, texto(req.body.motivo, 300) || 'O contrato precisa ser assinado de novo.']);
      await fn('delete from arquivos where id=$1', [r.assinado_id]);
    });
    await contar(l, 'assinar_de_novo');
    res.json({ ok: true });
  });
  app.post('/api/locacoes/:id/renovacao/cancelar', gestor, async (req, res) => {
    const { l } = await renovacao(req, ['assinar', 'conferir']);
    await tx((fn) => cancelarRenovacao(fn, l.id));
    res.json({ ok: true });
  });
  app.post('/api/locacoes/:id/renovacao/concluir', gestor, async (req, res) => {
    const { l, r } = await renovacao(req, ['conferir']);
    // Aluguéis do novo prazo que o app já tinha criado com o valor antigo. O que a pessoa já avisou que pagou não muda.
    const mudar = await q("select * from cobrancas where locacao_id=$1 and tipo='aluguel' and situacao='aberta' and informada_em is null and periodo_inicio >= $2 and valor_centavos <> $3", [l.id, r.inicio, r.valor_centavos]);
    if (asaas.asaasLigado()) for (const c of mudar.filter((x) => x.asaas_id)) {
      await asaas.mudarValor(c, r.valor_centavos).catch((e) => { console.error(e.message); throw new Aviso('O Asaas não aceitou o valor novo do boleto. Nada foi mudado. Tente de novo daqui a pouco.', 502); });
    }
    await tx(async (fn) => {
      const ok = await fn("update renovacoes set situacao='ativa' where id=$1 and situacao='conferir' returning id", [r.id]);
      exige(ok.length, 'Essa etapa já passou. Atualize a tela.', 409);
      await fn('update locacoes set valor_antes=valor_centavos, meses_antes=$2, meses=$3, valor_centavos=$4, multa_centavos=$5, quer_renovar=null, aviso_saida_em=null, saida_em=null where id=$1', [l.id, r.desde, r.desde + r.meses, r.valor_centavos, r.multa_centavos]);
      for (const c of mudar) await fn("update cobrancas set valor_centavos=$2 where id=$1 and situacao='aberta'", [c.id, r.valor_centavos]);
    });
    await gerarCobrancas();
    await contar(l, 'contrato_confirmado', undefined, [calc.dataBR(calc.somaMeses(l.inicio, r.desde + r.meses))]);
    res.json({ ok: true });
  });

  // ---------- saída ----------
  async function contaSaida(l, b) {
    const saida = b.data || calc.hoje();
    exige(calc.dataValida(saida) && saida >= l.inicio, 'A data de saída não pode ser antes do início do contrato.');
    // ausente vale zero; o que veio e não é número dá erro. O GET manda texto, o POST manda número.
    const lido = (v, rotulo) => {
      const n = v === undefined ? 0 : /^\d+$/.test(v) ? Number(v) : NaN;
      exige(!Number.isNaN(n), `Não entendi o valor de ${rotulo}. Digite só o número, como 100,50, ou deixe em branco.`);
      return centavos(n, rotulo);
    };
    const rendimento = lido(b.rendimento, 'rendimento');
    const danos = lido(b.danos, 'consertos');
    const cobrancas = await q('select * from cobrancas where locacao_id=$1 order by vencimento', [l.id]);
    return { saida, ...calc.acertoSaida({ locacao: l, cobrancas, saida, rendimento, danos, semMulta: b.semMulta === true || b.semMulta === 'true' }) };
  }
  app.get('/api/locacoes/:id/saida', logado, async (req, res) => {
    const l = await locacao(req, ['ativa']);
    res.json(await contaSaida(l, req.eu.papel === 'gestor' ? req.query : { data: req.query.data }));
  });
  app.post('/api/locacoes/:id/encerrar', gestor, async (req, res) => {
    const l = await locacao(req, ['ativa']);
    const c = await contaSaida(l, req.body);
    exige(c.saida <= calc.hoje(), 'Encerre só depois que a pessoa sair. A data não pode ser no futuro.');
    const externas = await q("select asaas_id from cobrancas where locacao_id=$1 and situacao='aberta' and asaas_id is not null", [l.id]);
    await tx(async (fn) => {
      await cancelarRenovacao(fn, l.id);
      await fn("update cobrancas set situacao='cancelada' where locacao_id=$1 and situacao='aberta'", [l.id]);
      const novo = (valor, venc, paga) => fn("insert into cobrancas (locacao_id,tipo,descricao,vencimento,valor_centavos,situacao,paga_em,valor_pago_centavos,forma) values ($1,'acerto',$2,$3,$4,$5,$6,$7,$8)",
        [l.id, paga ? 'Acerto de saída' : 'Falta do acerto de saída', venc, valor, paga ? 'paga' : 'aberta', paga ? c.saida : null, paga ? valor : null, paga ? 'descontado do caução' : null]);
      if (c.retido > 0) await novo(c.retido, c.saida, true);
      if (c.saldo < 0) await novo(-c.saldo, calc.somaDias(c.saida, 7), false);
      await fn("update locacoes set situacao='encerrada', encerrada_em=$2, saldo_saida_centavos=$3, conta_saida=$4 where id=$1", [l.id, c.saida, c.saldo, JSON.stringify({ creditos: c.creditos, debitos: c.debitos })]);
    });
    for (const e of externas) if (asaas.asaasLigado()) await asaas.apagarCobranca(e.asaas_id).catch((err) => console.error(err.message));
    await gerarCobrancas();
    res.json(c);
  });

  // O dono devolve o caução por fora do app e marca aqui.
  app.post('/api/locacoes/:id/devolvi', gestor, async (req, res) => {
    const l = await locacao(req, ['encerrada']);
    exige(l.saldo_saida_centavos > 0, 'Não há valor para devolver.');
    await q('update locacoes set devolvido_em=$2 where id=$1', [l.id, req.body.desfazer === true ? null : calc.hoje()]);
    res.json({ ok: true });
  });

  // ---------- cobranças ----------
  let rodando = null;
  // Cria os aluguéis que vencem nos próximos 35 dias. Roda ao abrir as telas e a cada 6 horas; pode repetir à vontade.
  const gerarCobrancas = () => (rodando ??= gerar().finally(() => { rodando = null; }));
  async function gerar() {
    const ate = calc.somaDias(calc.hoje(), 35);
    const existentes = new Set((await q("select locacao_id, periodo_inicio from cobrancas where tipo='aluguel'")).map((c) => `${c.locacao_id}|${c.periodo_inicio}`));
    for (const l of await q("select id, inicio, dia_vencimento, valor_centavos, valor_antes, meses_antes from locacoes where situacao='ativa'")) {
      for (const m of calc.mesesDeAluguel(l.inicio, ate, l.dia_vencimento)) {
        if (existentes.has(`${l.id}|${m.de}`)) continue; // cada mês usado é cobrado uma vez só
        await q(`insert into cobrancas (locacao_id,tipo,descricao,periodo_inicio,periodo_fim,vencimento,valor_centavos) values ($1,'aluguel',$2,$3,$4,$5,$6) on conflict do nothing`,
          [l.id, calc.nomeAluguel(m), m.de, m.ate, m.vencimento, calc.valorNoMes(l, m.de)]);
      }
    }
    if (asaas.asaasLigado()) await enviarAoAsaas();
  }
  async function enviarAoAsaas() {
    const lista = await q(`select c.*, p.id as pid, p.nome, p.cpf, p.celular, p.asaas_cliente from cobrancas c join locacoes l on l.id=c.locacao_id join usuarios p on p.id=l.inquilino_id
      where c.situacao='aberta' and c.asaas_id is null and c.vencimento >= $1`, [calc.hoje()]);
    const clientes = {};
    for (const c of lista) {
      try {
        clientes[c.pid] ??= c.asaas_cliente;
        if (!clientes[c.pid]) {
          clientes[c.pid] = await asaas.criarCliente({ id: c.pid, nome: c.nome, cpf: c.cpf, celular: c.celular });
          await q('update usuarios set asaas_cliente=$1 where id=$2', [clientes[c.pid], c.pid]);
        }
        const p = await asaas.criarCobranca(clientes[c.pid], c);
        await q('update cobrancas set asaas_id=$1, boleto_url=$2 where id=$3', [p.id, p.bankSlipUrl ?? p.invoiceUrl, c.id]);
      } catch (e) { console.error(e.message); } // tenta de novo na próxima rodada; o Pix da chave continua funcionando
    }
  }

  // ---------- avisos no celular (push) ----------
  // Só a parte pública sai daqui para a tela. A privada só é usada para assinar o envio.
  async function chavesPush() {
    const ler = async () => (await q('select publica, privada from push_chaves'))[0];
    const tem = await ler();
    if (tem) return tem;
    const n = criarChaves();
    await q('insert into push_chaves (publica, privada) values ($1,$2) on conflict do nothing', [n.publicKey, n.privateKey]);
    return ler();
  }
  const usaPush = (req, res, next) => logado(req, res, () => { exige(req.eu.papel !== 'admin', 'O administrador não recebe avisos.', 403); next(); });
  app.get('/api/push', usaPush, async (req, res) => res.json({ chave: (await chavesPush()).publica, ligado: (await q('select 1 from push_inscricoes where sessao=$1', [sha(cookie(req))])).length > 0 }));
  app.put('/api/push', usaPush, async (req, res) => {
    const i = lerInscricao(req.body), sessao = sha(cookie(req));
    exige(i, 'Este navegador não serve para receber avisos. Tente pelo Chrome, ou pelo Safari no iPhone.');
    await tx(async (fn) => {
      await fn('delete from push_inscricoes where sessao=$1 or endpoint=$2', [sessao, i[0]]); // o aparelho pode ter sido de outra pessoa
      await fn('insert into push_inscricoes (endpoint, p256dh, auth, usuario_id, sessao) values ($1,$2,$3,$4,$5)', [...i, req.eu.id, sessao]);
    });
    res.json({ ok: true });
  });
  app.delete('/api/push', usaPush, async (req, res) => {
    await q('delete from push_inscricoes where sessao=$1', [sha(cookie(req))]);
    res.json({ ok: true });
  });
  // Manda para os aparelhos da pessoa ou, sem celular, para os do gestor. Cada aviso sai uma vez.
  // Quem chama não espera: um erro aqui nunca atrapalha o que a pessoa estava fazendo.
  function empurrar(chave, celular, modelo) {
    (async () => {
      const lista = await q(`select i.* from push_inscricoes i join sessoes s on s.token_hash=i.sessao join usuarios u on u.id=i.usuario_id
        where s.expira_em > now() and (u.celular=$1::text or ($1::text is null and u.papel='gestor'))`, [celular]);
      if (!lista.length || !(await q('insert into avisos (chave) values ($1) on conflict do nothing returning chave', [`push-${chave}`])).length) return;
      const chaves = await chavesPush(), [titulo, texto] = TEXTOS_PUSH[modelo];
      await Promise.all(lista.map(async (i) => {
        try { await mandarPush(i, { titulo, texto, marca: chave }, chaves); } catch (e) {
          if ([404, 410].includes(e.statusCode)) await q('delete from push_inscricoes where endpoint=$1', [i.endpoint]); // a pessoa desligou no aparelho
          else console.error(`push ${modelo}: ${e.statusCode ?? ''} ${e.message}`);
        }
      }));
    })().catch((e) => console.error('push:', e.message));
  }
  const esteMinuto = () => Math.floor(Date.now() / 60_000); // dois toques seguidos dão um aviso só
  const avisarDono = (chave, modelo) => empurrar(chave, null, modelo);

  // Cada aviso sai pelos dois caminhos que estiverem ligados. Devolve se o WhatsApp aceitou.
  async function avisar(chave, celular, modelo, valores) {
    empurrar(chave, celular, modelo);
    return zapLigado() && avisarZap(chave, celular, modelo, valores);
  }
  // WhatsApp: manda cada aviso uma vez. Marca antes de enviar: se a resposta se perder, é melhor faltar um aviso do que repetir.
  // Se a Meta recusar, guarda o motivo, e a próxima rodada tenta de novo.
  async function avisarZap(chave, celular, modelo, valores) {
    const [novo] = await q(`insert into avisos (chave, celular, modelo, valores) values ($1,$2,$3,$4)
      on conflict (chave) do update set erro=null, celular=excluded.celular, valores=excluded.valores, enviado_em=now() where avisos.erro is not null returning chave`, [chave, celular, modelo, JSON.stringify(valores)]);
    if (!novo) return false;
    try { await enviarZap(celular, modelo, valores); return true; } catch (e) {
      console.error(e.message);
      if (e.recusado) await q('update avisos set erro=$2 where chave=$1', [chave, e.message]);
      return false;
    }
  }
  // Conta para a pessoa o que acabou de acontecer no aluguel dela.
  const contar = async (l, modelo, chave = `${modelo}-${l.id}-${Date.now()}`, valores = []) => { await avisar(chave, l.celular, modelo, [l.inquilino.split(' ')[0], l.unidade, ...valores]); };
  async function contarConta(c, modelo, valor, chave) {
    const [p] = await q('select p.nome, p.celular from locacoes l join usuarios p on p.id=l.inquilino_id where l.id=$1', [c.locacao_id]);
    await avisar(chave, p.celular, modelo, [p.nome.split(' ')[0], c.descricao, calc.reais(valor)]);
  }
  const DO_DIA = ['conta_vencendo', 'conta_atrasada', 'contrato_terminando', 'resumo_do_dia']; // refeitos a cada rodada, com os dados de agora
  async function avisosDoDia(hora = Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'America/Sao_Paulo' }))) {
    if (hora < 9 || hora >= 20) return;
    const dia = calc.hoje();
    const lista = await q(`select c.*, p.nome, p.celular from cobrancas c join locacoes l on l.id=c.locacao_id join usuarios p on p.id=l.inquilino_id
      where c.situacao='aberta' and c.informada_em is null and c.vencimento between $1 and $2 order by c.vencimento`, [calc.somaDias(dia, -7), calc.somaDias(dia, 5)]);
    for (const c of lista) {
      const atrasada = c.vencimento < dia;
      const valores = [c.nome.split(' ')[0], c.descricao, calc.reais(calc.valorHoje(c)), calc.dataBR(c.vencimento)];
      if (await avisar(`${atrasada ? 'atrasada' : 'vence'}-${c.id}`, c.celular, atrasada ? 'conta_atrasada' : 'conta_vencendo', valores)) await q('update cobrancas set avisada_em=now() where id=$1', [c.id]);
    }
    for (const l of await terminando(30)) if (l.fim >= dia && !l.quer_renovar && !l.renovacao) await contar(l, 'contrato_terminando', `termina-${l.id}-${l.fim}`, [calc.dataBR(l.fim)]);
    if (zapLigado()) for (const a of await q("select * from avisos where erro is not null and enviado_em > now() - interval '2 days' and modelo <> all($1)", [DO_DIA])) await avisarZap(a.chave, a.celular, a.modelo, a.valores);
    const resumo = await paraResolver();
    const [dono] = await q("select nome, celular from usuarios where papel='gestor' order by id limit 1");
    if (resumo && dono) await avisar(`resumo-${dia}`, dono.celular, 'resumo_do_dia', [dono.nome.split(' ')[0], resumo]);
  }
  // Aluguéis perto do fim do prazo, ou já vencidos, com a etapa da renovação.
  async function terminando(dias) {
    const abertas = await q("select locacao_id, situacao from renovacoes where situacao in ('assinar','conferir')");
    return (await q(`${SQL_LOCACAO} where l.situacao='ativa' order by l.id`))
      .map((l) => ({ ...l, fim: calc.somaMeses(l.inicio, l.meses), renovacao: abertas.find((r) => r.locacao_id === l.id)?.situacao ?? null }))
      .filter((l) => l.renovacao === 'conferir' || l.fim <= calc.somaDias(calc.hoje(), dias)).sort((a, b) => (a.fim < b.fim ? -1 : 1));
  }
  async function paraResolver() {
    const [n] = await q(`select (select count(*) from locacoes where situacao in ('analise','conferir'))::int as pedidos, (select count(*) from cobrancas where situacao='aberta' and informada_em is not null)::int as pagamentos,
      (select count(*) from cobrancas where situacao='aberta' and vencimento < $1 and informada_em is null)::int as atrasos, (select count(*) from reclamacoes where situacao='aberta')::int as problemas`, [calc.hoje()]);
    const renovar = (await terminando(PERTO_DO_FIM)).filter((l) => l.renovacao === 'conferir' || (l.quer_renovar === 'sim' && !l.renovacao)).length;
    return [[n.pedidos, 'pedido', 'pedidos'], [n.pagamentos, 'pagamento para conferir', 'pagamentos para conferir'], [n.atrasos, 'conta atrasada', 'contas atrasadas'], [n.problemas, 'problema avisado', 'problemas avisados'], [renovar, 'renovação', 'renovações']]
      .filter(([k]) => k > 0).map(([k, um, varios]) => `${k} ${k === 1 ? um : varios}`).join(', ');
  }
  app.get('/api/avisos', gestor, async (_req, res) => res.json({
    ligado: zapLigado(), modelos: MODELOS_ZAP,
    lista: await q('select a.modelo, a.valores, a.enviado_em, a.erro, p.nome from avisos a left join usuarios p on p.celular=a.celular where a.modelo is not null order by a.enviado_em desc limit 30'),
  }));
  app.post('/api/avisos/teste', gestor, async (req, res) => {
    exige(zapLigado(), 'O envio automático ainda não foi ligado.');
    await enviarZap(req.eu.celular, 'resumo_do_dia', [req.eu.nome.split(' ')[0], 'nada, isto é só um teste']).catch((e) => { throw new Aviso(`A mensagem não saiu. Resposta do WhatsApp: ${e.message}`, 502); });
    res.json({ ok: true });
  });

  async function cobranca(req) {
    const [c] = await q('select c.*, l.inquilino_id, p.nome, u.nome as unidade from cobrancas c join locacoes l on l.id=c.locacao_id join usuarios p on p.id=l.inquilino_id join unidades u on u.id=l.unidade_id where c.id=$1', [Number(req.params.id) || 0]);
    exige(c && (req.eu.papel === 'gestor' || c.inquilino_id === req.eu.id), 'Cobrança não encontrada.', 404);
    return c;
  }
  app.get('/api/cobrancas/:id', logado, async (req, res) => res.json(verCobranca(await cobranca(req))));
  app.get('/api/cobrancas/:id/pagar', logado, async (req, res) => {
    const c = await cobranca(req);
    if (c.situacao === 'paga') return res.json({ cobranca: verCobranca(c) });
    exige(c.situacao === 'aberta', 'Essa conta foi cancelada. Não precisa pagar.', 409);
    const [luz] = c.tipo === 'luz' ? await q('select usado, cota, preco::float8 as preco, foto_id from leituras where cobranca_id=$1', [c.id]) : [];
    const base = { cobranca: verCobranca(c), boleto_url: c.boleto_url, luz };
    if (c.asaas_id && asaas.asaasLigado()) {
      try {
        const p = await asaas.pixDaCobranca(c.asaas_id);
        return res.json({ ...base, automatico: true, pix: p.payload, qr: `data:image/png;base64,${p.encodedImage}` });
      } catch (e) {
        console.error(e.message);
        return res.json({ ...base, automatico: true });
      }
    }
    const a = await lerAjustes();
    if (!a.pix_chave) return res.json(base);
    const pix = codigoPix({ chave: a.pix_chave, nome: a.nome, cidade: a.cidade, centavos: calc.valorHoje(c), id: `COB${c.id}` });
    res.json({ ...base, pix, qr: await QRCode.toDataURL(pix, { width: 480, margin: 2 }) });
  });
  app.get('/api/cobrancas/:id/recibo', logado, async (req, res) => {
    const c = await cobranca(req);
    exige(c.situacao === 'paga', 'O recibo aparece depois que o dono confirma o pagamento.', 409);
    const ajustes = await lerAjustes();
    exige(ajustes.nome, 'Falta o nome do dono no app. Sem ele, o recibo não pode ser feito.', 409);
    const [l] = await q(`${SQL_LOCACAO} where l.id = $1`, [c.locacao_id]);
    const [falta] = await q("select descricao, vencimento from cobrancas where origem_id = $1 and situacao <> 'cancelada'", [c.id]);
    res.attachment(`recibo-${c.id}-${c.paga_em}.pdf`).send(await reciboPDF({ c, falta, ajustes, inquilino: l.inquilino, cpf: l.cpf, unidade: l.unidade, endereco: l.unidade_endereco }));
  });
  app.post('/api/cobrancas/:id/informar', logado, async (req, res) => {
    const c = await cobranca(req);
    await q("update cobrancas set informada_em=now(), nao_caiu_em=null where id=$1 and situacao='aberta'", [c.id]);
    if (c.situacao === 'aberta' && !c.informada_em && req.eu.papel === 'inquilino') avisarDono(`pagou-${c.id}-${esteMinuto()}`, 'disse_que_pagou');
    res.json({ ok: true });
  });
  // Comprovante é opcional. Se o dono não achou o dinheiro, mandar o comprovante também avisa de novo que pagou.
  app.put('/api/cobrancas/:id/comprovante', ...corpoArquivo, async (req, res) => {
    temArquivo(req);
    const c = await cobranca(req);
    exige(req.eu.papel === 'inquilino', 'Só o inquilino manda o comprovante.', 403);
    await tx(async (fn) => {
      const [antes] = await fn('select * from cobrancas where id=$1 for update', [c.id]);
      exige(antes.situacao === 'aberta', 'Essa conta já foi resolvida. Não precisa mandar o comprovante.', 409);
      exige(antes.informada_em || antes.nao_caiu_em, 'Primeiro, toque em "Já paguei, avisar o dono".', 409);
      const id = await guardar(c.inquilino_id, req.body, 'comprovante', { fn });
      await fn('update cobrancas set comprovante_id=$2, informada_em=coalesce(informada_em, now()), nao_caiu_em=null where id=$1', [c.id, id]);
      await fn('delete from arquivos where id=$1', [antes.comprovante_id]);
    });
    if (c.nao_caiu_em) avisarDono(`pagou-${c.id}-${esteMinuto()}`, 'disse_que_pagou');
    res.json({ ok: true });
  });
  // a pessoa avisou que pagou, mas o dinheiro não chegou: a conta volta a esperar pagamento
  app.post('/api/cobrancas/:id/nao-caiu', gestor, async (req, res) => {
    const c = await cobranca(req);
    const r = await q("update cobrancas set informada_em=null, nao_caiu_em=now() where id=$1 and situacao='aberta' and informada_em is not null returning id", [c.id]);
    exige(r.length, 'Essa conta não está mais esperando você conferir. Abra a tela de novo para ver como ela ficou.', 409);
    await contarConta(c, 'pagamento_nao_achado', calc.valorHoje(c), `nao-achado-${c.id}-${Date.now()}`);
    res.json({ ok: true });
  });
  app.post('/api/cobrancas/:id/avisada', gestor, async (req, res) => {
    await q('update cobrancas set avisada_em=now() where id=$1', [(await cobranca(req)).id]);
    res.json({ ok: true });
  });
  app.post('/api/cobrancas/:id/receber', gestor, async (req, res) => {
    const c = await cobranca(req);
    const data = req.body.data || calc.hoje();
    exige(calc.dataValida(data) && data <= calc.hoje(), 'Confira a data do pagamento.');
    exige(req.body.valor_centavos !== null, 'Não entendi o valor recebido. Digite só o número, como 800,50.');
    const valor = centavos(req.body.valor_centavos === undefined ? calc.valorHoje(c, data) : req.body.valor_centavos, 'valor recebido', 1);
    const falta = calc.valorHoje(c, data) - valor;
    await tx(async (fn) => {
      const r = await fn("update cobrancas set situacao='paga', paga_em=$2, valor_pago_centavos=$3, forma=$4 where id=$1 and situacao='aberta' returning id", [c.id, data, valor, texto(req.body.forma, 20) || 'Pix']);
      exige(r.length, 'Essa conta já foi resolvida.', 409);
      if (falta > 0 && req.body.cobrar_falta === true) {
        // caução continua sendo caução; o resto vira acerto. Um vencimento por dia, então procura o próximo livre.
        const tipo = c.tipo === 'caucao' ? 'caucao' : 'acerto';
        const usados = new Set((await fn('select vencimento from cobrancas where locacao_id=$1 and tipo=$2', [c.locacao_id, tipo])).map((x) => x.vencimento));
        let vence = calc.somaDias(calc.hoje(), 5);
        while (usados.has(vence)) vence = calc.somaDias(vence, 1);
        await fn('insert into cobrancas (locacao_id,tipo,descricao,vencimento,valor_centavos,origem_id) values ($1,$2,$3,$4,$5,$6)', [c.locacao_id, tipo, `Falta de: ${c.descricao}`, vence, falta, c.id]);
      }
    });
    if (c.asaas_id && asaas.asaasLigado()) await asaas.apagarCobranca(c.asaas_id).catch((e) => console.error(e.message));
    // Pagamento antigo, anotado depois, não vira mensagem.
    if (data >= calc.somaDias(calc.hoje(), -7)) await contarConta(c, 'pagamento_recebido', valor, `recebido-${c.id}`);
    res.json({ ok: true });
  });
  // desfazer um "recebi" tocado por engano
  app.post('/api/cobrancas/:id/desfazer', gestor, async (req, res) => {
    const c = await cobranca(req);
    exige(!c.asaas_id && c.forma !== 'descontado do caução', 'Esse pagamento não pode ser desfeito aqui.');
    const [l] = await q('select situacao from locacoes where id=$1', [c.locacao_id]);
    exige(l.situacao === 'ativa' || c.tipo === 'acerto', 'A locação já foi encerrada.');
    const [falta] = await q('select id, situacao, asaas_id, comprovante_id from cobrancas where origem_id=$1', [c.id]);
    exige(falta?.situacao !== 'paga', 'A diferença dessa conta também já foi paga. Desfaça ela primeiro.');
    if (falta) {
      await q('delete from cobrancas where id=$1', [falta.id]);
      await q('delete from arquivos where id=$1', [falta.comprovante_id]);
      if (falta.asaas_id && asaas.asaasLigado()) await asaas.apagarCobranca(falta.asaas_id).catch((e) => console.error(e.message));
    }
    await q("update cobrancas set situacao='aberta', paga_em=null, valor_pago_centavos=null, forma=null, informada_em=null, nao_caiu_em=null where id=$1 and situacao='paga'", [c.id]);
    res.json({ ok: true });
  });

  app.post('/api/webhook/asaas', async (req, res) => {
    const esperado = Buffer.from(sha(process.env.ASAAS_WEBHOOK_TOKEN ?? ''));
    const veio = Buffer.from(sha(req.get('asaas-access-token') ?? ''));
    exige(process.env.ASAAS_WEBHOOK_TOKEN && timingSafeEqual(esperado, veio), 'não autorizado', 401);
    const { event, payment: p } = req.body;
    if (p?.id && ['PAYMENT_RECEIVED', 'PAYMENT_CONFIRMED'].includes(event)) {
      const pago = await q("update cobrancas set situacao='paga', paga_em=$2, valor_pago_centavos=$3, forma=$4 where asaas_id=$1 and situacao='aberta' returning *",
        [p.id, p.clientPaymentDate ?? p.paymentDate ?? p.confirmedDate ?? calc.hoje(), Math.round(p.value * 100), p.billingType === 'PIX' ? 'Pix' : 'boleto']);
      if (!pago.length) console.warn('Asaas: aviso repetido ou de cobrança não aberta', p.id);
      else await contarConta(pago[0], 'pagamento_recebido', pago[0].valor_pago_centavos, `recebido-${pago[0].id}`);
    }
    res.json({ ok: true });
  });

  // ---------- luz ----------
  // Uma linha por locação ativa com cota. "ultima" é a leitura que serve de ponto de partida.
  const locacoesComLuz = async () => {
    const lista = await q(`${SQL_LOCACAO} where l.situacao='ativa' and l.cota_kwh is not null order by u.nome`);
    const ultimas = await q('select distinct on (locacao_id) *, preco::float8 as preco from leituras order by locacao_id, id desc');
    return lista.map((l) => {
      const ultima = ultimas.find((x) => x.locacao_id === l.id) ?? null;
      return { id: l.id, unidade: l.unidade, inquilino: l.inquilino, inicio: l.inicio, cota: l.cota, ultima, ler: !ultima || calc.dias(ultima.data, calc.hoje()) >= 28 };
    });
  };
  app.get('/api/luz', gestor, async (_req, res) => res.json({ preco: Number((await lerAjustes()).luz_preco) || 0, lista: await locacoesComLuz() }));

  app.post('/api/locacoes/:id/leitura', gestor, async (req, res) => {
    const l = await locacao(req, ['ativa']);
    exige(l.cota !== null, 'O contrato deste inquilino não prevê cobrança de luz. A cota colocada na unidade só vale para contratos novos.');
    const { medidor, inicial } = req.body;
    const data = req.body.data || calc.hoje();
    exige(Number.isInteger(medidor) && medidor >= 0 && medidor <= 99_999_999, 'Escreva o número que aparece no medidor.');
    exige(calc.dataValida(data) && data <= calc.hoje() && data >= l.inicio, 'Confira o dia da leitura.');
    const preco = Number((await lerAjustes()).luz_preco);
    const r = await tx(async (fn) => {
      await fn('select id from locacoes where id=$1 for update', [l.id]); // dois toques seguidos não criam duas contas
      const [ultima] = await fn('select * from leituras where locacao_id=$1 order by id desc limit 1', [l.id]);
      if (!ultima || inicial === true) {
        exige(!ultima || data >= ultima.data, 'Esse dia é antes da última leitura.');
        await fn('insert into leituras (locacao_id,data,medidor,inicial) values ($1,$2,$3,true)', [l.id, data, medidor]);
        return { inicial: true };
      }
      exige(preco > 0, 'Antes, preencha o preço do kWh em Mais > Meus dados.');
      exige(data > ultima.data, 'Já existe uma leitura nesse dia ou depois dele.');
      exige(medidor >= ultima.medidor, `O número não pode ser menor que o da última leitura (${ultima.medidor}). Confira o medidor.`);
      const conta = calc.contaLuz({ anterior: ultima.medidor, atual: medidor, desde: ultima.data, ate: data, cota: l.cota, preco });
      if (req.body.simular) return conta;
      let cobrancaId = null;
      if (conta.valor > 0) {
        // vence junto com o próximo aluguel ainda sem conta de luz, com pelo menos 5 dias para pagar
        const usados = new Set((await fn("select vencimento from cobrancas where locacao_id=$1 and tipo='luz'", [l.id])).map((x) => x.vencimento));
        const vence = (n) => calc.vencimentoDoMes(l.inicio, n, l.dia_vencimento);
        let i = 1;
        while (vence(i) < calc.somaDias(calc.hoje(), 5) || usados.has(vence(i))) i++;
        const [c] = await fn("insert into cobrancas (locacao_id,tipo,descricao,periodo_inicio,periodo_fim,vencimento,valor_centavos) values ($1,'luz',$2,$3,$4,$5,$6) returning id",
          [l.id, `Luz a mais de ${calc.dataBR(ultima.data).slice(0, 5)} a ${calc.dataBR(data).slice(0, 5)}`, ultima.data, data, vence(i), conta.valor]);
        cobrancaId = c.id;
      }
      const [n] = await fn('insert into leituras (locacao_id,data,medidor,usado,cota,preco,cobranca_id) values ($1,$2,$3,$4,$5,$6,$7) returning id', [l.id, data, medidor, conta.usado, conta.cota, preco, cobrancaId]);
      return { ...conta, id: n.id };
    });
    if (r.id) await gerarCobrancas();
    res.json(r);
  });
  app.put('/api/leituras/:id/foto', gestor, corpoArquivo[1], async (req, res) => {
    temArquivo(req);
    const [r] = await q('select r.id, l.inquilino_id from leituras r join locacoes l on l.id=r.locacao_id where r.id=$1', [Number(req.params.id) || 0]);
    exige(r, 'Leitura não encontrada.', 404);
    exige(tipoReal(req.body)?.startsWith('image/'), 'Envie uma foto.');
    await q('update leituras set foto_id=$1 where id=$2', [await guardar(r.inquilino_id, req.body, 'medidor'), r.id]);
    res.json({ ok: true });
  });
  app.post('/api/locacoes/:id/leitura/desfazer', gestor, async (req, res) => {
    const l = await locacao(req, ['ativa']);
    const [u] = await q('select r.*, c.situacao, c.asaas_id, c.comprovante_id from leituras r left join cobrancas c on c.id=r.cobranca_id where r.locacao_id=$1 order by r.id desc limit 1', [l.id]);
    exige(u, 'Não há leitura para desfazer.');
    exige(u.situacao !== 'paga', 'Essa conta de luz já foi paga. Não dá para desfazer.');
    await tx(async (fn) => {
      await fn('delete from leituras where id=$1', [u.id]);
      if (u.cobranca_id) await fn('delete from cobrancas where id=$1', [u.cobranca_id]);
      await fn('delete from arquivos where id in ($1,$2)', [u.foto_id, u.comprovante_id]);
    });
    if (u.asaas_id && asaas.asaasLigado()) await asaas.apagarCobranca(u.asaas_id).catch((e) => console.error(e.message));
    res.json({ ok: true });
  });

  // ---------- reclamações ----------
  app.post('/api/locacoes/:id/reclamacoes', logado, async (req, res) => {
    const l = await locacao(req, ['ativa']);
    const assunto = texto(req.body.assunto, 60);
    exige(assunto, 'Escolha o tipo de problema.');
    exige(texto(req.body.descricao).length >= 3, 'Escreva o que está acontecendo, para o dono entender.');
    const [r] = await q('insert into reclamacoes (locacao_id, assunto, descricao) values ($1,$2,$3) returning id', [l.id, assunto, texto(req.body.descricao, 1000)]);
    avisarDono(`problema-${r.id}`, 'problema_novo');
    res.json(r);
  });
  app.put('/api/reclamacoes/:id/foto', ...corpoArquivo, async (req, res) => {
    temArquivo(req);
    const [r] = await q('select r.id, l.inquilino_id from reclamacoes r join locacoes l on l.id=r.locacao_id where r.id=$1', [Number(req.params.id) || 0]);
    exige(r && r.inquilino_id === req.eu.id, 'Reclamação não encontrada.', 404);
    exige(tipoReal(req.body)?.startsWith('image/'), 'Envie uma foto.');
    await q('update reclamacoes set foto_id=$1 where id=$2', [await guardar(req.eu.id, req.body, 'reclamacao'), r.id]);
    res.json({ ok: true });
  });
  app.put('/api/reclamacoes/:id', gestor, async (req, res) => {
    exige(['aberta', 'andamento', 'resolvida'].includes(req.body.situacao), 'Escolha a situação.');
    const resposta = texto(req.body.resposta, 1000);
    const [antes, nova] = await tx(async (fn) => {
      const [r] = await fn('select * from reclamacoes where id=$1 for update', [Number(req.params.id) || 0]);
      exige(r, 'Reclamação não encontrada.', 404);
      // Abrir de novo um problema já respondido não pede outra resposta.
      exige(resposta || req.body.situacao !== 'andamento' || (r.situacao === 'resolvida' && r.resposta), 'Escreva a resposta para a pessoa e toque em Responder.', 400, 'resposta');
      const outra = Boolean(resposta) && resposta !== r.resposta;
      await fn('update reclamacoes set situacao=$2, resposta=$3 where id=$1', [r.id, req.body.situacao, outra ? resposta : r.resposta]);
      if (outra) await fn('insert into respostas (reclamacao_id, texto) values ($1,$2)', [r.id, resposta]);
      return [r, outra];
    });
    if (nova) {
      const [l] = await q(`${SQL_LOCACAO} where l.id=$1`, [antes.locacao_id]);
      await avisar(`resposta-${antes.id}-${Date.now()}`, l.celular, 'problema_respondido', [l.inquilino.split(' ')[0], antes.assunto]);
    }
    res.json({ ok: true });
  });

  // ---------- cópia de segurança ----------
  // Só o gestor: o arquivo tem os documentos das pessoas, e o administrador não vê documentos.
  let copiando = false;
  app.get('/api/copia', gestor, async (_req, res) => {
    exige(!copiando, 'Já existe uma cópia sendo baixada. Espere ela terminar e tente de novo.', 409);
    copiando = true;
    try {
      await tx(async (fn) => {
        const linhas = await lerCopia(fn);
        res.attachment(`copia-kitnet-${calc.hoje()}.gz`).type('application/gzip');
        res.setTimeout(120_000, () => res.destroy()); // internet parada não pode segurar o banco
        await pipeline(linhas, createGzip(), res);
      });
      // Só chega aqui se tudo foi enviado.
      await q("insert into ajustes values ('copia_em',$1) on conflict (chave) do update set valor=excluded.valor", [calc.hoje()]);
    } catch (e) {
      if (!res.headersSent && !res.destroyed) throw e;
      console.error('cópia interrompida:', e.message);
      res.destroy(); // o celular mostra que o download falhou
    } finally { copiando = false; }
  });
  // Lembra depois de 30 dias, ou se já houve aluguel e nunca foi feita.
  async function situacaoDaCopia() {
    const [c] = await q("select valor from ajustes where chave='copia_em'");
    const [{ alugou }] = await q("select exists (select 1 from locacoes where situacao in ('ativa','encerrada')) as alugou");
    return { ultima: c?.valor ?? null, lembrar: c ? calc.dias(c.valor, calc.hoje()) >= DIAS_ENTRE_COPIAS : alugou };
  }

  // ---------- gestor ----------
  app.get('/api/painel', gestor, async (_req, res) => {
    await gerarCobrancas();
    const dia = calc.hoje();
    const abertas = (await q(`select c.*, p.nome, p.celular, u.nome as unidade from cobrancas c join locacoes l on l.id=c.locacao_id join usuarios p on p.id=l.inquilino_id join unidades u on u.id=l.unidade_id
      where c.situacao='aberta' order by c.vencimento`)).map(verCobranca);
    const [{ recebido }] = await q("select coalesce(sum(valor_pago_centavos),0)::int as recebido from cobrancas where situacao='paga' and tipo<>'caucao' and to_char(paga_em,'YYYY-MM')=$1", [dia.slice(0, 7)]);
    res.json({
      recebido, copia: await situacaoDaCopia(), automatico: asaas.asaasLigado(), zap: zapLigado(), cobrancas: abertas,
      atrasado: abertas.filter((c) => c.faltam < 0).reduce((t, c) => t + c.valor_hoje, 0),
      pedidos: await q(`${SQL_LOCACAO} where l.situacao in ('analise','assinar','conferir') order by l.id`),
      renovar: (await terminando(PERTO_DO_FIM)).filter((l) => l.renovacao || !l.saida_em).map((l) => ({ id: l.id, inquilino: l.inquilino, unidade: l.unidade, fim: l.fim, quer_renovar: l.quer_renovar, renovacao: l.renovacao })),
      saidas: (await q(`${SQL_LOCACAO} where l.situacao='ativa' and l.saida_em is not null order by l.saida_em, l.id`)).map((l) => ({ id: l.id, inquilino: l.inquilino, unidade: l.unidade, saida_em: l.saida_em, aviso_saida_em: l.aviso_saida_em })),
      devolver: await q(`${SQL_LOCACAO} where l.situacao='encerrada' and l.saldo_saida_centavos > 0 and l.devolvido_em is null order by l.id`),
      luz: (await locacoesComLuz()).filter((x) => x.ler).length,
      reclamacoes: await comRespostas(await q("select r.*, p.nome, p.celular, u.nome as unidade from reclamacoes r join locacoes l on l.id=r.locacao_id join usuarios p on p.id=l.inquilino_id join unidades u on u.id=l.unidade_id order by (r.situacao='resolvida'), r.id desc limit 100")),
    });
  });
  app.post('/api/locacoes/:id/senha', gestor, async (req, res) => {
    const l = await locacao(req);
    const senha = senhaSorteada();
    await q('update usuarios set senha_hash=$2, erros=0, bloqueado_ate=null where id=$1', [l.inquilino_id, await hashSenha(senha)]);
    await q('delete from sessoes where usuario_id=$1', [l.inquilino_id]);
    res.json({ senha });
  });
  app.get('/api/ajustes', cuida, async (_req, res) => res.json(await lerAjustes()));
  const sem55 = (n) => (/^55\d{10,11}$/.test(n) ? n.slice(2) : n);
  // Devolve a chave Pix do jeito que o banco espera, ou null se não parece uma chave.
  function chavePix(v) {
    const m = v.toLowerCase();
    if (/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(m)) return m;
    if (/^[!-?a-~]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(m) && m.length <= 77) return m;
    if (!/^[\d\s().+/-]+$/.test(v)) return null;
    const n = numeros(v);
    if (calc.cpfValido(n) || n.length === 14) return n; // 11 números podem ser CPF ou celular: CPF válido vem primeiro
    return /^[1-9]{2}9\d{8}$/.test(sem55(n)) ? `+55${sem55(n)}` : null;
  }
  app.put('/api/ajustes', cuida, async (req, res) => {
    const antes = await lerAjustes();
    const novos = [];
    // Confere tudo antes de gravar, para um erro no meio não salvar pela metade.
    for (const k of Object.keys(AJUSTES)) {
      if (typeof req.body[k] !== 'string') continue;
      let v = req.body[k].trim().slice(0, 20000);
      if (k === 'nome') exige(v || !antes.nome, 'Escreva seu nome completo. Ele aparece no contrato.', 400, k);
      if (k === 'documento') {
        const n = numeros(v);
        exige(v ? calc.cpfValido(n) || n.length === 14 : !antes.documento, n.length === 11 ? 'Esse CPF não está certo. Confira os números.' : 'Confira o CPF ou CNPJ. O CPF tem 11 números e o CNPJ tem 14.', 400, k);
        v = n.length === 14 ? n.replace(/(..)(...)(...)(....)(..)/, '$1.$2.$3/$4-$5') : n.replace(/(...)(...)(...)(..)/, '$1.$2.$3-$4'); // sai assim no contrato
      }
      if (k === 'whatsapp' && v) { v = sem55(numeros(v)); exige(/^\d{10,11}$/.test(v), 'Confira o WhatsApp. Escreva o DDD e o número. Exemplo: 11 90000-0001.', 400, k); }
      if (k === 'luz_preco' && v) { v = v.replace(/^R\$\s*/i, '').replace(',', '.'); exige(/^\d(\.\d{1,4})?$/.test(v) && Number(v) > 0, 'Confira o preço de cada kWh. Ele precisa ser menor que R$ 10. Exemplo: 0,95.', 400, k); }
      if (k === 'pix_chave' && v) { v = chavePix(v); exige(v, 'Confira a chave Pix. Pode ser CPF, CNPJ, e-mail, chave aleatória ou celular com DDD. Exemplo de celular: +55 11 90000-0001.', 400, k); }
      if (k.startsWith('modelo_')) {
        v ||= AJUSTES[k]; // vazio volta ao texto original do app
        const usados = new Set([...v.matchAll(/\{\{(.*?)\}\}/g)].map((m) => m[1]));
        const estranho = [...usados].find((x) => !AJUSTES[k].includes(`{{${x}}}`));
        exige(!estranho, `O app não conhece {{${estranho}}}. Confira se está escrito como no texto original.`, 400, k);
        const falta = ['dono', 'inquilino', 'unidade', 'inicio', 'fim', 'aluguel'].filter((x) => !usados.has(x));
        exige(!falta.length, `Falta no texto: ${falta.map((x) => `{{${x}}}`).join(', ')}. Sem isso, o contrato sai incompleto.`, 400, k);
      }
      novos.push([k, v]);
    }
    await tx(async (fn) => { for (const par of novos) await fn('insert into ajustes values ($1,$2) on conflict (chave) do update set valor=excluded.valor', par); });
    // O gestor nasce com o nome "Gestor". Quando escreve o nome dele, o app passa a chamar por ele.
    if (req.body.nome) await q("update usuarios set nome=$1 where papel='gestor' and nome='Gestor'", [texto(req.body.nome, 100)]);
    res.json(await lerAjustes());
  });

  app.get('/api/relatorio', gestor, async (req, res) => {
    const mes = String(req.query.mes ?? '');
    exige(/^\d{4}-(0[1-9]|1[0-2])$/.test(mes), 'Escolha o mês.');
    const todas = await q(`select c.tipo, c.paga_em, p.nome, p.cpf, u.nome as unidade, u.tipo as unidade_tipo, c.descricao, c.forma, c.valor_pago_centavos as valor from cobrancas c
      join locacoes l on l.id=c.locacao_id join usuarios p on p.id=l.inquilino_id join unidades u on u.id=l.unidade_id
      where c.situacao='paga' and to_char(c.paga_em,'YYYY-MM')=$1 order by c.paga_em, c.id`, [mes]);
    const linhas = todas.filter((c) => c.tipo !== 'caucao');
    const caucoes = todas.filter((c) => c.tipo === 'caucao');
    const total = linhas.reduce((t, l) => t + l.valor, 0);
    const titulo = mes.split('-').reverse().join('/');
    if (req.query.formato === 'pdf') {
      const a = await lerAjustes();
      return res.attachment(`receitas-${mes}.pdf`).send(await relatorioPDF({ dono: [a.nome, a.documento].filter(Boolean).join(' - '), titulo, linhas, total, caucoes }));
    }
    if (req.query.formato === 'csv') {
      const cel = (v) => `"${String(v ?? '').replace(/^([=+\-@\t])/, "'$1").replace(/"/g, '""')}"`; // não deixa nome virar fórmula no Excel
      const csv = [['Data', 'Nome', 'CPF', 'Tipo', 'Unidade', 'Descrição', 'Forma', 'Valor', 'É receita?'],
        ...todas.map((l) => [calc.dataBR(l.paga_em), l.nome, l.cpf, l.unidade_tipo, l.unidade, l.descricao, l.forma, (l.valor / 100).toFixed(2).replace('.', ','), l.tipo === 'caucao' ? 'não (caução)' : 'sim'])]
        .map((l) => l.map(cel).join(';')).join('\r\n');
      return res.attachment(`receitas-${mes}.csv`).type('text/csv').send('\ufeff' + csv);
    }
    res.json({ linhas, caucoes, total, luz: linhas.filter((l) => l.tipo === 'luz').reduce((t, l) => t + l.valor, 0) });
  });

  // ---------- gastos ----------
  // Só do gestor. Não entram no relatório da contadora, que mostra o que foi recebido.
  app.get('/api/gastos', gestor, async (_req, res) => {
    const lista = await q('select g.*, u.nome as unidade from gastos g left join unidades u on u.id=g.unidade_id order by g.data desc, g.id desc');
    const receitas = await q("select to_char(c.paga_em,'YYYY-MM') as mes, l.unidade_id, sum(c.valor_pago_centavos)::int as valor from cobrancas c join locacoes l on l.id=c.locacao_id where c.situacao='paga' and c.tipo<>'caucao' group by 1, 2");
    const unidades = await q('select id, nome from unidades order by tipo desc, nome');
    res.json({ lista, unidades, ...calc.sobraPorMes({ receitas, unidades, atual: calc.hoje().slice(0, 7), gastos: lista.map((g) => ({ mes: g.data.slice(0, 7), unidade_id: g.unidade_id, valor: g.valor_centavos })) }) });
  });
  async function dadosGasto(b) {
    exige(Number.isInteger(b.valor_centavos) && b.valor_centavos >= 1 && b.valor_centavos <= 100_000_000, 'Confira o valor do gasto. Escreva quanto foi, como 150,00.', 400, 'valor');
    const unidade = b.unidade_id ?? null;
    exige(unidade === null || (Number.isInteger(unidade) && (await q('select 1 from unidades where id=$1', [unidade])).length), 'Escolha a unidade ou "Geral".', 400, 'unidade_id');
    exige(calc.dataValida(b.data) && b.data >= '2000-01-01', 'Confira o dia do gasto.', 400, 'data');
    exige(b.data <= calc.hoje(), 'Esse dia ainda não chegou. Escolha hoje ou um dia que já passou.', 400, 'data');
    exige(typeof b.tipo === 'string' && Object.hasOwn(calc.TIPOS_GASTO, b.tipo), 'Escolha o tipo do gasto.', 400, 'tipo');
    return [unidade, b.data, b.tipo, texto(b.descricao, 200), b.valor_centavos];
  }
  const semGasto = 'Esse gasto já foi apagado. Abra a tela de novo.';
  app.post('/api/gastos', gestor, async (req, res) => res.json((await q('insert into gastos (unidade_id,data,tipo,descricao,valor_centavos) values ($1,$2,$3,$4,$5) returning id', await dadosGasto(req.body)))[0]));
  app.put('/api/gastos/:id', gestor, async (req, res) => {
    exige((await q('update gastos set unidade_id=$1, data=$2, tipo=$3, descricao=$4, valor_centavos=$5 where id=$6 returning id', [...await dadosGasto(req.body), Number(req.params.id) || 0])).length, semGasto, 404);
    res.json({ ok: true });
  });
  app.delete('/api/gastos/:id', gestor, async (req, res) => {
    exige((await q('delete from gastos where id=$1 returning id', [Number(req.params.id) || 0])).length, semGasto, 404);
    res.json({ ok: true });
  });

  // ---------- evolução ----------
  // Os últimos 12 meses, a partir do primeiro aluguel. "recebido" é a mesma conta do relatório da contadora.
  // "tipo" mostra só kitnets ou só boxes.
  async function evolucao(tipo = null) {
    await gerarCobrancas();
    const dia = calc.hoje();
    const locacoes = await q(`${SQL_LOCACAO} where l.situacao in ('ativa','encerrada') and ($1::text is null or u.tipo=$1) order by l.inicio`, [tipo]);
    const unidades = await q('select * from unidades where $1::text is null or tipo=$1 order by tipo desc, nome', [tipo]);
    const cobrancas = await q("select c.*, l.unidade_id from cobrancas c join locacoes l on l.id=c.locacao_id join unidades u on u.id=l.unidade_id where c.situacao<>'cancelada' and ($1::text is null or u.tipo=$1)", [tipo]);
    const problemas = await q("select to_char(r.criado_em at time zone 'America/Sao_Paulo','YYYY-MM') as mes, r.situacao from reclamacoes r join locacoes l on l.id=r.locacao_id join unidades u on u.id=l.unidade_id where $1::text is null or u.tipo=$1", [tipo]);
    const soma = (lista, valor) => lista.reduce((t, c) => t + valor(c), 0);
    const receitas = cobrancas.filter((c) => c.situacao === 'paga' && c.tipo !== 'caucao');
    const vencidas = cobrancas.filter((c) => c.situacao === 'aberta' && c.vencimento < dia);

    // Aluguel e luz pelo mês em que venceram: pagos até o dia, pagos depois, ou ainda não pagos.
    const contas = cobrancas.filter((c) => ['aluguel', 'luz'].includes(c.tipo));
    const pagamentos = (mes) => {
      const l = contas.filter((c) => c.vencimento.startsWith(mes)), pagas = l.filter((c) => c.situacao === 'paga');
      return {
        em_dia: soma(pagas.filter((c) => c.paga_em <= c.vencimento), (c) => c.valor_pago_centavos),
        com_atraso: soma(pagas.filter((c) => c.paga_em > c.vencimento), (c) => c.valor_pago_centavos),
        sem_pagar: soma(l.filter((c) => c.situacao === 'aberta' && c.vencimento < dia), (c) => c.valor_centavos),
      };
    };

    const moravam = (fim) => locacoes.filter((l) => l.inicio <= fim && (!l.encerrada_em || l.encerrada_em > fim));
    const meses = [], fins = [];
    for (let i = 11; i >= 0 && locacoes.length; i--) {
      const mes = calc.somaMeses(`${dia.slice(0, 7)}-01`, -i).slice(0, 7);
      if (mes < locacoes[0].inicio.slice(0, 7)) continue;
      const fim = i ? calc.somaDias(calc.somaMeses(`${mes}-01`, 1), -1) : dia;
      fins.push(fim);
      const recebidas = receitas.filter((c) => c.paga_em.startsWith(mes));
      meses.push({
        mes, recebido: soma(recebidas, (c) => c.valor_pago_centavos), luz: soma(recebidas.filter((c) => c.tipo === 'luz'), (c) => c.valor_pago_centavos),
        falta: soma(vencidas.filter((c) => c.vencimento.startsWith(mes)), (c) => c.valor_centavos),
        alugadas: moravam(fim).length, ...pagamentos(mes),
        problemas: problemas.filter((p) => p.mes === mes).length,
      });
    }
    const ativas = locacoes.filter((l) => l.situacao === 'ativa');
    // Aluguéis dos próximos 6 meses: dentro do prazo do contrato, ou só se a pessoa continuar depois dele.
    const proximos = [];
    for (let i = 1; i <= 6; i++) {
      const mes = calc.somaMeses(`${dia.slice(0, 7)}-01`, i).slice(0, 7);
      const p = { mes, contrato: 0, se_renovar: 0 };
      for (const l of ativas) for (const m of calc.mesesDeAluguel(l.inicio, `${mes}-31`, l.dia_vencimento).filter((x) => x.vencimento.startsWith(mes))) {
        if (l.saida_em && m.de >= l.saida_em) continue; // avisou que sai antes de esse mês começar
        if (m.ate <= calc.somaMeses(l.inicio, l.meses)) p.contrato += calc.valorNoMes(l, m.de);
        else if (l.quer_renovar !== 'nao') p.se_renovar += calc.valorNoMes(l, m.de);
      }
      proximos.push(p);
    }
    const comPedido = (await q("select unidade_id from locacoes where situacao in ('analise','assinar','conferir')")).map((l) => l.unidade_id);
    const vazias = unidades.filter((u) => !u.oculta && !ativas.some((l) => l.unidade_id === u.id));
    const daUnidade = (u) => receitas.filter((c) => c.unidade_id === u.id && c.paga_em.slice(0, 7) >= meses[0]?.mes);
    return {
      proximos,
      a_vencer: soma(cobrancas.filter((c) => c.situacao === 'aberta' && c.tipo !== 'caucao' && c.vencimento >= dia && c.vencimento.startsWith(dia.slice(0, 7))), (c) => c.valor_centavos),
      vazias: vazias.map((u) => ({ id: u.id, nome: u.nome, valor: u.valor_centavos, pedido: comPedido.includes(u.id), desde: locacoes.filter((l) => l.unidade_id === u.id && l.encerrada_em).map((l) => l.encerrada_em).sort().at(-1) ?? null })),
      meses, total: unidades.length, alugadas: ativas.length, por_mes: soma(ativas, (l) => calc.valorNoMes(l, calc.hoje())),
      atrasado: soma(vencidas, (c) => calc.valorHoje(c)), problemas: problemas.filter((p) => p.situacao !== 'resolvida').length,
      devedores: locacoes.map((l) => ({ id: l.id, inquilino: l.inquilino, unidade: l.unidade, saiu: l.situacao === 'encerrada', valor: soma(vencidas.filter((c) => c.locacao_id === l.id), (c) => calc.valorHoje(c)) })).filter((l) => l.valor > 0).sort((a, b) => b.valor - a.valor),
      caucoes: soma(cobrancas.filter((c) => c.tipo === 'caucao' && c.situacao === 'paga' && ativas.some((l) => l.id === c.locacao_id)), (c) => c.valor_pago_centavos),
      terminam: ativas.map((l) => ({ id: l.id, inquilino: l.inquilino, unidade: l.unidade, fim: calc.somaMeses(l.inicio, l.meses) })).filter((l) => l.fim <= calc.somaDias(dia, 60)).sort((a, b) => (a.fim < b.fim ? -1 : 1)),
      unidades: unidades.map((u) => ({ id: u.id, nome: u.nome, recebido: soma(daUnidade(u), (c) => c.valor_pago_centavos), meses: fins.filter((f) => moravam(f).some((l) => l.unidade_id === u.id)).length })).sort((a, b) => b.recebido - a.recebido),
    };
  }
  // O administrador também acompanha, mas só olha.
  app.get('/api/evolucao', cuida, async (req, res) => {
    const e = await evolucao(['kitnet', 'box'].includes(req.query.tipo) ? req.query.tipo : null);
    if (req.query.formato !== 'pdf') return res.json(e);
    res.attachment(`evolucao-${calc.hoje()}.pdf`).send(await evolucaoPDF({ ...e, dono: (await lerAjustes()).nome }));
  });

  rotasAdmin(app, { q, tx, exige, centavos, numeros, hashSenha, SENHA });

  // ---------- telas e erros ----------
  app.use('/api', () => { throw new Aviso('Endereço não encontrado.', 404); });
  const dist = fileURLToPath(new URL('../web/dist', import.meta.url));
  if (existsSync(dist)) {
    app.use(express.static(dist, { setHeaders: (r, p) => { if (!p.includes('/assets/')) r.set('Cache-Control', 'no-cache'); } }));
    app.use((_req, res) => res.sendFile('index.html', { root: dist }));
  }
  app.use((e, _req, res, _next) => {
    if (e.type === 'entity.too.large') return res.status(413).json({ erro: 'Esse arquivo é grande demais. O limite é 10 MB.' });
    const status = e.status ?? 500;
    if (status >= 500) console.error(e);
    res.status(status).json({ erro: status >= 500 ? 'Algo deu errado aqui. Tente de novo em um minuto.' : e.message, campo: e.campo });
  });
  return { app, gerarCobrancas, avisosDoDia };
}

export async function garantirGestor(db, { celular, senha, nome = 'Gestor', trocar = false }) {
  const c = numeros(celular);
  if (!/^\d{10,11}$/.test(c) || !SENHA.test(String(senha))) throw new Error('GESTOR_CELULAR precisa ter DDD + número, e GESTOR_SENHA precisa ter exatamente 6 números.');
  const hash = await hashSenha(String(senha));
  await db.q("insert into usuarios (papel,nome,celular,senha_hash) values ('gestor',$1,$2,$3) on conflict (celular) do nothing", [nome, c, hash]);
  const [u] = await db.q('select id, papel from usuarios where celular = $1', [c]);
  if (u.papel !== 'gestor') throw new Error('O celular em GESTOR_CELULAR já está cadastrado como inquilino. Coloque outro celular em GESTOR_CELULAR e ligue o app de novo.');
  if (!trocar) return;
  await db.tx(async (fn) => {
    await fn('update usuarios set senha_hash = $2, erros = 0, bloqueado_ate = null where id = $1', [u.id, hash]);
    await fn('delete from sessoes where usuario_id = $1', [u.id]);
  });
  console.warn('A senha do gestor agora é a que está em GESTOR_SENHA. Apague GESTOR_TROCAR_SENHA, senão a senha volta para essa toda vez que o app ligar.');
}

// O administrador é um só, e quem manda nele é a configuração: mudar as duas linhas muda o acesso, apagar as duas desliga.
export async function garantirAdmin(db, { celular, senha }) {
  const [atual] = await db.q("select * from usuarios where papel='admin' order by id limit 1");
  const trocar = (c, hash) => db.tx(async (fn) => {
    await fn('update usuarios set celular=$2, senha_hash=$3, erros=0, bloqueado_ate=null where id=$1', [atual.id, c, hash]);
    await fn('delete from sessoes where usuario_id=$1', [atual.id]);
  });
  if (!celular && !senha) { if (atual) await trocar(atual.celular, await hashSenha(randomBytes(32).toString('hex'))); return; }
  const c = numeros(celular);
  if (!/^\d{10,11}$/.test(c) || !/^\d{4,6}$/.test(String(senha))) throw new Error('ADMIN_CELULAR precisa ter DDD + número, e ADMIN_SENHA precisa ter de 4 a 6 números.');
  if ((await db.q("select 1 from usuarios where celular=$1 and papel<>'admin'", [c])).length) throw new Error('O celular em ADMIN_CELULAR já é de outra pessoa do app. Coloque outro.');
  if (!atual) await db.q("insert into usuarios (papel,nome,celular,senha_hash) values ('admin','Administrador',$1,$2)", [c, await hashSenha(String(senha))]);
  else if (atual.celular !== c || !(await senhaCerta(String(senha), atual.senha_hash))) await trocar(c, await hashSenha(String(senha)));
}
