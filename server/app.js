import express from 'express';
import QRCode from 'qrcode';
import { randomBytes, randomInt, scrypt, createHash, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import * as calc from './calculos.js';
import { codigoPix } from './pix.js';
import * as asaas from './asaas.js';
import { enviarZap, zapLigado } from './whatsapp.js';
import { MODELOS, preencher, contratoPDF, relatorioPDF } from './contrato.js';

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
const numeros = (s) => String(s ?? '').replace(/\D/g, '');
const texto = (s, max = 500) => String(s ?? '').trim().slice(0, max);
const centavos = (n, rotulo, min = 0) => { exige(Number.isInteger(n) && n >= min && n <= 100_000_000, `Confira o valor: ${rotulo}.`); return n; };

const AJUSTES = { nome: '', documento: '', whatsapp: '', pix_chave: '', cidade: '', luz_preco: '', modelo_kitnet: MODELOS.kitnet, modelo_box: MODELOS.box };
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

export function criarApp(db) {
  const { q, tx } = db;
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'same-origin' });
    if (req.path.startsWith('/api')) res.set('Cache-Control', 'no-store');
    next();
  });
  app.use(express.json({ limit: '200kb' }));

  // ---------- quem está usando ----------
  const cookie = (req) => /(?:^|; )sessao=([a-f0-9]{64})/.exec(req.headers.cookie ?? '')?.[1];
  app.use('/api', async (req, _res, next) => {
    const t = cookie(req);
    if (t) [req.eu] = await q('select u.id, u.papel, u.nome, u.celular, u.cpf from sessoes s join usuarios u on u.id = s.usuario_id where s.token_hash = $1 and s.expira_em > now()', [sha(t)]);
    next();
  });
  const logado = (req, _res, next) => { exige(req.eu, 'Entre com seu celular e senha.', 401); next(); };
  const gestor = (req, _res, next) => { exige(req.eu, 'Entre com seu celular e senha.', 401); exige(req.eu.papel === 'gestor', 'Só o gestor pode fazer isso.', 403); next(); };

  async function abrirSessao(res, id) {
    const t = randomBytes(32).toString('hex');
    await q("insert into sessoes values ($1, $2, now() + interval '90 days')", [sha(t), id]);
    await q('delete from sessoes where expira_em < now()');
    res.cookie('sessao', t, { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 90 * 86400000, path: '/' });
  }
  const lerAjustes = async () => ({ ...AJUSTES, ...Object.fromEntries((await q('select * from ajustes')).map((a) => [a.chave, a.valor])) });

  app.get('/api/eu', async (req, res) => {
    const a = await lerAjustes();
    res.json({ eu: req.eu ?? null, dono: { nome: a.nome, whatsapp: a.whatsapp } });
  });

  app.post('/api/conta', async (req, res) => {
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

  app.post('/api/entrar', async (req, res) => {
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
    res.set({ 'Content-Type': a.mime, 'Content-Disposition': `${req.query.baixar ? 'attachment' : 'inline'}; filename*=UTF-8''${encodeURIComponent(a.nome)}` });
    res.send(Buffer.from(a.dados));
  });

  // ---------- unidades ----------
  const SQL_UNIDADE = `select u.*, not exists (select 1 from locacoes l where l.unidade_id = u.id and l.situacao in ${ABERTAS}) as livre from unidades u`;
  app.get('/api/unidades', async (req, res) => {
    const todas = req.eu?.papel === 'gestor';
    const lista = await q(`${SQL_UNIDADE} ${todas ? '' : 'where not u.oculta'} order by u.tipo desc, u.nome`);
    res.json(lista);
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
    return [b.tipo, nome, texto(b.descricao), valor, caucao, Boolean(b.oculta), cota];
  };
  const nomeLivre = (lista, nome, id) => exige(!lista.some((u) => u.id !== id && u.nome.toLowerCase() === nome.toLowerCase()), `Já existe uma unidade chamada "${nome}". Escolha outro nome.`, 409);
  app.post('/api/unidades', gestor, async (req, res) => {
    const dados = dadosUnidade(req.body);
    nomeLivre(await q('select id, nome from unidades'), dados[1]);
    res.json((await q('insert into unidades (tipo,nome,descricao,valor_centavos,caucao_centavos,oculta,cota_kwh) values ($1,$2,$3,$4,$5,$6,$7) returning *', dados))[0]);
  });
  app.put('/api/unidades/:id', gestor, async (req, res) => {
    const dados = dadosUnidade(req.body);
    const lista = await q(SQL_UNIDADE);
    const atual = lista.find((u) => u.id === Number(req.params.id));
    exige(atual, 'Unidade não encontrada.', 404);
    nomeLivre(lista, dados[1], atual.id);
    exige(atual.livre || atual.tipo === dados[0], 'Não dá para trocar entre kitnet e box agora: esta unidade tem um aluguel ou pedido em andamento. Troque depois que ele terminar.', 409);
    res.json((await q('update unidades set tipo=$1,nome=$2,descricao=$3,valor_centavos=$4,caucao_centavos=$5,oculta=$6,cota_kwh=$7 where id=$8 returning *', [...dados, atual.id]))[0]);
  });
  app.put('/api/unidades/:id/foto', gestor, corpoArquivo[1], async (req, res) => {
    temArquivo(req);
    exige(tipoReal(req.body)?.startsWith('image/'), 'Envie uma foto.');
    const id = await guardar(req.eu.id, req.body, 'foto', { publico: true });
    await q('update unidades set foto_id = $1 where id = $2', [id, req.params.id]);
    res.json({ foto_id: id });
  });

  // ---------- locações ----------
  // Luz: antes do contrato mostra a cota da unidade; depois dele vale só a que foi combinada (vazia = não cobra).
  const SQL_LOCACAO = `select l.*, u.nome as unidade, u.tipo, u.descricao as unidade_descricao, u.valor_centavos as unidade_valor, u.caucao_centavos as unidade_caucao, u.cota_kwh as unidade_cota,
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
  async function detalhes(l) {
    await gerarCobrancas();
    const [cobrancas, documentos, reclamacoes, leituras] = [
      await q('select * from cobrancas where locacao_id = $1 order by vencimento, tipo desc, id', [l.id]),
      await q('select tipo, arquivo_id from documentos where locacao_id = $1', [l.id]),
      await q('select * from reclamacoes where locacao_id = $1 order by id desc', [l.id]),
      await q('select *, preco::float8 as preco from leituras where locacao_id = $1 order by id desc', [l.id]),
    ];
    return {
      ...l, documentos, reclamacoes, leituras, documentos_pedidos: DOCUMENTOS[l.tipo],
      fim: l.inicio && calc.somaMeses(l.inicio, l.meses),
      cobrancas: cobrancas.map((c) => ({ ...verCobranca(c), luz: leituras.find((x) => x.cobranca_id === c.id) })),
      saida_hoje: l.situacao === 'ativa' ? calc.multaSaida(l, calc.hoje()).valor : null,
    };
  }
  const verCobranca = (c) => ({ ...c, valor_hoje: calc.valorHoje(c), faltam: calc.dias(calc.hoje(), c.vencimento) });

  app.get('/api/locacoes', logado, async (req, res) => {
    const dele = req.eu.papel !== 'gestor';
    const lista = await q(`${SQL_LOCACAO} ${dele ? 'where l.inquilino_id = $1' : "where l.situacao <> 'documentos'"} order by l.id desc`, dele ? [req.eu.id] : []);
    res.json(dele ? await Promise.all(lista.map(detalhes)) : lista);
  });
  app.get('/api/locacoes/:id', logado, async (req, res) => res.json(await detalhes(await locacao(req))));

  app.post('/api/locacoes', logado, async (req, res) => {
    exige(req.eu.papel === 'inquilino', 'Entre com a conta de inquilino para alugar.');
    const [u] = await q(`${SQL_UNIDADE} where u.id = $1 and not u.oculta`, [Number(req.body.unidade_id) || 0]);
    exige(u?.livre, 'Essa unidade acabou de ser reservada. Escolha outra.', 409);
    const [ja] = await q("select id from locacoes where inquilino_id = $1 and unidade_id = $2 and situacao = 'documentos'", [req.eu.id, u.id]);
    res.json(ja ?? (await q('insert into locacoes (unidade_id, inquilino_id) values ($1,$2) returning id', [u.id, req.eu.id]))[0]);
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
    res.json({ ok: true });
  });

  // desistir (inquilino) ou recusar (gestor), antes de a locação começar
  app.post('/api/locacoes/:id/cancelar', logado, async (req, res) => {
    const l = await locacao(req, ['documentos', 'analise', 'assinar', 'conferir']);
    const motivo = req.eu.papel === 'gestor' ? texto(req.body.motivo, 300) || 'O pedido não foi aprovado.' : 'Você desistiu do pedido. Os documentos que você enviou foram apagados.';
    await tx(async (fn) => {
      const antes = await contratosDe(fn, l.id);
      await fn("update locacoes set situacao='recusada', motivo=$2, contrato_id=null, contrato_texto=null, assinado_id=null, final_id=null where id=$1", [l.id, motivo]);
      // LGPD: sem locação, não há motivo para guardar os documentos.
      await fn('delete from arquivos where id in (select arquivo_id from documentos where locacao_id=$1) or id in ($2,$3,$4)', [l.id, antes.contrato_id, antes.assinado_id, antes.final_id]);
    });
    res.json({ ok: true });
  });

  app.post('/api/locacoes/:id/aprovar', gestor, async (req, res) => {
    const l = await locacao(req, ['analise', 'assinar']);
    const b = req.body;
    exige(calc.dataValida(b.inicio), 'Confira a data de início.');
    exige(Number.isInteger(b.meses) && b.meses >= 1 && b.meses <= 60, 'Escreva o prazo em meses inteiros, de 1 a 60. Exemplo: 6.');
    const termos = { ...l, inicio: b.inicio, meses: b.meses, valor_centavos: centavos(b.valor_centavos, 'aluguel', 1), caucao_centavos: centavos(b.caucao_centavos, 'caução'), multa_centavos: centavos(b.multa_centavos, 'multa'), cota_kwh: l.unidade_cota };
    exige(l.tipo !== 'kitnet' || termos.caucao_centavos <= termos.valor_centavos * 3, 'Na kitnet, o caução pode ser de no máximo 3 aluguéis.');
    const ajustes = await lerAjustes();
    exige(ajustes.nome && ajustes.documento, 'Antes, preencha seu nome e CPF em Mais > Meus dados. Eles entram no contrato.');
    exige(termos.cota_kwh === null || Number(ajustes.luz_preco) > 0, 'Antes, preencha o preço do kWh em Mais > Meus dados. Ele entra no contrato.');
    if (b.so_conferir) return res.json({ ok: true }); // a tela mostra o resumo antes de criar
    const contrato = preencher(ajustes[`modelo_${l.tipo}`], { ajustes, usuario: { nome: l.inquilino, cpf: l.cpf, celular: l.celular }, unidade: { nome: l.unidade, descricao: l.unidade_descricao }, locacao: termos });
    const doc = await contratoPDF(contrato);
    await tx(async (fn) => {
      const antes = await contratosDe(fn, l.id);
      const id = await guardar(l.inquilino_id, doc, `contrato-${l.unidade}.pdf`, { fn });
      await fn("update locacoes set situacao='assinar', inicio=$2, meses=$3, valor_centavos=$4, caucao_centavos=$5, multa_centavos=$6, contrato_id=$7, contrato_texto=$8, cota_kwh=$9, assinado_id=null, final_id=null where id=$1",
        [l.id, termos.inicio, termos.meses, termos.valor_centavos, termos.caucao_centavos, termos.multa_centavos, id, contrato, termos.cota_kwh]);
      // O contrato mudou: o antigo e as assinaturas dele não valem mais.
      await fn('delete from arquivos where id in ($1,$2,$3)', [antes.contrato_id, antes.assinado_id, antes.final_id]);
    });
    if (zapLigado()) await avisar(`aprovado-${l.id}`, l.celular, 'pedido_aprovado', [l.inquilino.split(' ')[0], l.unidade]);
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
      await fn("update cobrancas set situacao='cancelada' where locacao_id=$1 and situacao='aberta'", [l.id]);
      const novo = (valor, venc, paga) => fn("insert into cobrancas (locacao_id,tipo,descricao,vencimento,valor_centavos,situacao,paga_em,valor_pago_centavos,forma) values ($1,'acerto',$2,$3,$4,$5,$6,$7,$8)",
        [l.id, paga ? 'Acerto de saída' : 'Falta do acerto de saída', venc, valor, paga ? 'paga' : 'aberta', paga ? c.saida : null, paga ? valor : null, paga ? 'descontado do caução' : null]);
      if (c.retido > 0) await novo(c.retido, c.saida, true);
      if (c.saldo < 0) await novo(-c.saldo, calc.somaDias(c.saida, 7), false);
      await fn("update locacoes set situacao='encerrada', encerrada_em=$2, saldo_saida_centavos=$3 where id=$1", [l.id, c.saida, c.saldo]);
    });
    for (const e of externas) if (asaas.asaasLigado()) await asaas.apagarCobranca(e.asaas_id).catch((err) => console.error(err.message));
    await gerarCobrancas();
    res.json(c);
  });

  // ---------- cobranças ----------
  let rodando = null;
  // Cria os aluguéis que vencem nos próximos 35 dias. Roda ao abrir as telas e a cada 6 horas; pode repetir à vontade.
  const gerarCobrancas = () => (rodando ??= gerar().finally(() => { rodando = null; }));
  async function gerar() {
    const ate = calc.somaDias(calc.hoje(), 35);
    const existentes = new Set((await q("select locacao_id, vencimento from cobrancas where tipo='aluguel'")).map((c) => `${c.locacao_id}|${c.vencimento}`));
    for (const l of await q("select id, inicio, valor_centavos from locacoes where situacao='ativa'")) {
      for (const m of calc.mesesDeAluguel(l.inicio, ate)) {
        if (existentes.has(`${l.id}|${m.vencimento}`)) continue;
        await q(`insert into cobrancas (locacao_id,tipo,descricao,periodo_inicio,periodo_fim,vencimento,valor_centavos) values ($1,'aluguel',$2,$3,$4,$4,$5) on conflict do nothing`,
          [l.id, calc.nomeAluguel(m), m.de, m.ate, l.valor_centavos]);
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

  // Manda cada aviso uma vez. Marca antes de enviar: se a resposta se perder, é melhor faltar um aviso do que repetir.
  async function avisar(chave, celular, modelo, valores) {
    const [novo] = await q('insert into avisos (chave) values ($1) on conflict do nothing returning chave', [chave]);
    if (!novo) return false;
    try { await enviarZap(celular, modelo, valores); return true; } catch (e) {
      console.error(e.message);
      if (e.recusado) await q('delete from avisos where chave=$1', [chave]); // não saiu: tenta na próxima rodada
      return false;
    }
  }
  async function avisosDoDia(hora = Number(new Date().toLocaleString('en-GB', { hour: '2-digit', hour12: false, timeZone: 'America/Sao_Paulo' }))) {
    if (!zapLigado() || hora < 9 || hora >= 20) return;
    const lista = await q(`select c.*, p.nome, p.celular from cobrancas c join locacoes l on l.id=c.locacao_id join usuarios p on p.id=l.inquilino_id
      where c.situacao='aberta' and c.informada_em is null and c.vencimento between $1 and $2 order by c.vencimento`, [calc.somaDias(calc.hoje(), -7), calc.somaDias(calc.hoje(), 5)]);
    for (const c of lista) {
      const atrasada = c.vencimento < calc.hoje();
      const valores = [c.nome.split(' ')[0], c.descricao, calc.reais(calc.valorHoje(c)), calc.dataBR(c.vencimento)];
      if (await avisar(`${atrasada ? 'atrasada' : 'vence'}-${c.id}`, c.celular, atrasada ? 'conta_atrasada' : 'conta_vencendo', valores)) await q('update cobrancas set avisada_em=now() where id=$1', [c.id]);
    }
  }

  async function cobranca(req) {
    const [c] = await q('select c.*, l.inquilino_id from cobrancas c join locacoes l on l.id=c.locacao_id where c.id=$1', [Number(req.params.id) || 0]);
    exige(c && (req.eu.papel === 'gestor' || c.inquilino_id === req.eu.id), 'Cobrança não encontrada.', 404);
    return c;
  }
  app.get('/api/cobrancas/:id/pagar', logado, async (req, res) => {
    const c = await cobranca(req);
    exige(c.situacao === 'aberta', 'Essa conta já foi paga.', 409);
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
  app.post('/api/cobrancas/:id/informar', logado, async (req, res) => {
    const c = await cobranca(req);
    await q("update cobrancas set informada_em=now(), nao_caiu_em=null where id=$1 and situacao='aberta'", [c.id]);
    res.json({ ok: true });
  });
  // a pessoa avisou que pagou, mas o dinheiro não chegou: a conta volta a esperar pagamento
  app.post('/api/cobrancas/:id/nao-caiu', gestor, async (req, res) => {
    const c = await cobranca(req);
    const r = await q("update cobrancas set informada_em=null, nao_caiu_em=now() where id=$1 and situacao='aberta' and informada_em is not null returning id", [c.id]);
    exige(r.length, 'Essa conta não está mais esperando você conferir. Abra a tela de novo para ver como ela ficou.', 409);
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
    res.json({ ok: true });
  });
  // desfazer um "recebi" tocado por engano
  app.post('/api/cobrancas/:id/desfazer', gestor, async (req, res) => {
    const c = await cobranca(req);
    exige(!c.asaas_id && c.forma !== 'descontado do caução', 'Esse pagamento não pode ser desfeito aqui.');
    const [l] = await q('select situacao from locacoes where id=$1', [c.locacao_id]);
    exige(l.situacao === 'ativa' || c.tipo === 'acerto', 'A locação já foi encerrada.');
    const [falta] = await q('select id, situacao, asaas_id from cobrancas where origem_id=$1', [c.id]);
    exige(falta?.situacao !== 'paga', 'A diferença dessa conta também já foi paga. Desfaça ela primeiro.');
    if (falta) {
      await q('delete from cobrancas where id=$1', [falta.id]);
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
      const pago = await q("update cobrancas set situacao='paga', paga_em=$2, valor_pago_centavos=$3, forma=$4 where asaas_id=$1 and situacao='aberta' returning id",
        [p.id, p.clientPaymentDate ?? p.paymentDate ?? p.confirmedDate ?? calc.hoje(), Math.round(p.value * 100), p.billingType === 'PIX' ? 'Pix' : 'boleto']);
      if (!pago.length) console.warn('Asaas: aviso repetido ou de cobrança não aberta', p.id);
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
        let i = 1;
        while (calc.somaMeses(l.inicio, i) < calc.somaDias(calc.hoje(), 5) || usados.has(calc.somaMeses(l.inicio, i))) i++;
        const [c] = await fn("insert into cobrancas (locacao_id,tipo,descricao,periodo_inicio,periodo_fim,vencimento,valor_centavos) values ($1,'luz',$2,$3,$4,$5,$6) returning id",
          [l.id, `Luz a mais de ${calc.dataBR(ultima.data).slice(0, 5)} a ${calc.dataBR(data).slice(0, 5)}`, ultima.data, data, calc.somaMeses(l.inicio, i), conta.valor]);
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
    const [u] = await q('select r.*, c.situacao, c.asaas_id from leituras r left join cobrancas c on c.id=r.cobranca_id where r.locacao_id=$1 order by r.id desc limit 1', [l.id]);
    exige(u, 'Não há leitura para desfazer.');
    exige(u.situacao !== 'paga', 'Essa conta de luz já foi paga. Não dá para desfazer.');
    await tx(async (fn) => {
      await fn('delete from leituras where id=$1', [u.id]);
      if (u.cobranca_id) await fn('delete from cobrancas where id=$1', [u.cobranca_id]);
      if (u.foto_id) await fn('delete from arquivos where id=$1', [u.foto_id]);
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
    res.json((await q('insert into reclamacoes (locacao_id, assunto, descricao) values ($1,$2,$3) returning id', [l.id, assunto, texto(req.body.descricao, 1000)]))[0]);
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
    exige(resposta || req.body.situacao !== 'andamento', 'Escreva a resposta para a pessoa e toque em Responder.', 400, 'resposta');
    await q('update reclamacoes set situacao=$2, resposta=$3 where id=$1', [Number(req.params.id) || 0, req.body.situacao, resposta || null]);
    res.json({ ok: true });
  });

  // ---------- gestor ----------
  app.get('/api/painel', gestor, async (_req, res) => {
    await gerarCobrancas();
    const dia = calc.hoje();
    const abertas = (await q(`select c.*, p.nome, p.celular, u.nome as unidade from cobrancas c join locacoes l on l.id=c.locacao_id join usuarios p on p.id=l.inquilino_id join unidades u on u.id=l.unidade_id
      where c.situacao='aberta' order by c.vencimento`)).map(verCobranca);
    const [{ recebido }] = await q("select coalesce(sum(valor_pago_centavos),0)::int as recebido from cobrancas where situacao='paga' and tipo<>'caucao' and to_char(paga_em,'YYYY-MM')=$1", [dia.slice(0, 7)]);
    res.json({
      recebido, automatico: asaas.asaasLigado(), zap: zapLigado(), cobrancas: abertas,
      atrasado: abertas.filter((c) => c.faltam < 0).reduce((t, c) => t + c.valor_hoje, 0),
      pedidos: await q(`${SQL_LOCACAO} where l.situacao in ('analise','assinar','conferir') order by l.id`),
      luz: (await locacoesComLuz()).filter((x) => x.ler).length,
      reclamacoes: await q("select r.*, p.nome, p.celular, u.nome as unidade from reclamacoes r join locacoes l on l.id=r.locacao_id join usuarios p on p.id=l.inquilino_id join unidades u on u.id=l.unidade_id order by (r.situacao='resolvida'), r.id desc limit 100"),
    });
  });
  app.post('/api/locacoes/:id/senha', gestor, async (req, res) => {
    const l = await locacao(req);
    const senha = String(randomInt(1_000_000)).padStart(6, '0');
    await q('update usuarios set senha_hash=$2, erros=0, bloqueado_ate=null where id=$1', [l.inquilino_id, await hashSenha(senha)]);
    await q('delete from sessoes where usuario_id=$1', [l.inquilino_id]);
    res.json({ senha });
  });
  app.get('/api/ajustes', gestor, async (_req, res) => res.json(await lerAjustes()));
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
  app.put('/api/ajustes', gestor, async (req, res) => {
    const antes = await lerAjustes();
    const novos = [];
    // Confere tudo antes de gravar, para um erro no meio não salvar pela metade.
    for (const k of Object.keys(AJUSTES)) {
      if (typeof req.body[k] !== 'string') continue;
      let v = req.body[k].trim().slice(0, 20000);
      if (k === 'nome') exige(v || !antes.nome, 'Escreva seu nome completo. Ele aparece no contrato.', 400, k);
      if (k === 'documento') {
        const n = numeros(v);
        exige(v ? calc.cpfValido(n) || n.length === 14 : !antes.documento, 'Confira o CPF ou CNPJ. O CPF tem 11 números e o CNPJ tem 14.', 400, k);
        v = n.length === 14 ? n.replace(/(..)(...)(...)(....)(..)/, '$1.$2.$3/$4-$5') : n.replace(/(...)(...)(...)(..)/, '$1.$2.$3-$4'); // sai assim no contrato
      }
      if (k === 'whatsapp' && v) { v = sem55(numeros(v)); exige(/^\d{10,11}$/.test(v), 'Confira o WhatsApp. Escreva o DDD e o número. Exemplo: 11 90000-0001.', 400, k); }
      if (k === 'luz_preco' && v) { v = v.replace(/^R\$\s*/i, '').replace(',', '.'); exige(/^\d(\.\d{1,4})?$/.test(v) && Number(v) > 0, 'Confira o preço de cada kWh. Ele precisa ser menor que R$ 10. Exemplo: 0,95.', 400, k); }
      if (k === 'pix_chave' && v) { v = chavePix(v); exige(v, 'Confira a chave Pix. Pode ser CPF, CNPJ, e-mail, chave aleatória ou celular com DDD. Exemplo de celular: +55 11 90000-0001.', 400, k); }
      if (k.startsWith('modelo_')) v ||= AJUSTES[k]; // vazio volta ao texto original do app
      novos.push([k, v]);
    }
    await tx(async (fn) => { for (const par of novos) await fn('insert into ajustes values ($1,$2) on conflict (chave) do update set valor=excluded.valor', par); });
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
