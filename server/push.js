// Avisos grátis no celular (Web Push). O texto aparece com a tela bloqueada: sem nome, sem valor e sem dizer que há atraso.
import * as webpush from 'web-push';

// [título, texto]. Os primeiros têm o mesmo nome dos modelos do WhatsApp e saem nos mesmos momentos.
export const TEXTOS_PUSH = {
  conta_vencendo: ['Sua conta vence em breve', 'Toque para ver no app.'],
  conta_atrasada: ['Lembrete de conta', 'Tem uma conta esperando você no app.'],
  pagamento_recebido: ['Pagamento confirmado', 'O recibo está no app.'],
  pagamento_nao_achado: ['Confira um pagamento', 'O dono pediu para você olhar uma conta no app.'],
  pedido_aprovado: ['Seu pedido foi aprovado', 'Toque para ler e assinar o contrato.'],
  pedido_encerrado: ['Seu pedido teve resposta', 'Toque para ler no app.'],
  assinar_de_novo: ['Falta assinar o contrato', 'Toque para ver o que o dono pediu.'],
  contrato_confirmado: ['Contrato confirmado', 'Ele fica guardado no app.'],
  contrato_terminando: ['Seu contrato está perto do fim', 'Toque para dizer se quer continuar.'],
  renovacao_pronta: ['Seu contrato novo está pronto', 'Toque para ler e assinar.'],
  problema_respondido: ['O dono respondeu seu aviso', 'Toque para ler.'],
  resumo_do_dia: ['Há coisas para resolver hoje', 'Toque para ver no app.'],
  // só para o gestor, na hora
  pedido_novo: ['Chegou um pedido novo', 'Toque para ver os documentos.'],
  disse_que_pagou: ['Uma pessoa disse que pagou', 'Confira no seu banco e responda no app.'],
  problema_novo: ['Uma pessoa avisou um problema', 'Toque para ver.'],
  vai_sair: ['Uma pessoa avisou que vai sair', 'Toque para ver o dia.'],
};

// O servidor chama este endereço. Só vale o dos serviços dos navegadores, para ninguém usar o app para chamar outro lugar.
const SERVICO = /^(fcm\.googleapis\.com|([a-z0-9-]+\.)+(push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com))$/;
export function lerInscricao(b) {
  const bytes = (v) => (typeof v === 'string' && /^[\w-]{1,200}={0,2}$/.test(v) ? Buffer.from(v, 'base64url') : Buffer.alloc(0));
  let u; try { u = new URL(typeof b?.endpoint === 'string' ? b.endpoint : ''); } catch { return null; }
  if (u.protocol !== 'https:' || u.port || u.username || u.password || !SERVICO.test(u.hostname) || u.href.length > 1000) return null;
  const chave = bytes(b.keys?.p256dh), auth = bytes(b.keys?.auth);
  if (chave.length !== 65 || chave[0] !== 4 || auth.length !== 16) return null;
  return [u.href, chave.toString('base64url'), auth.toString('base64url')];
}

export const criarChaves = () => webpush.generateVAPIDKeys();

// Os serviços pedem um endereço de contato. No Render, é o do próprio app.
const contato = () => (/^https:\/\//.test(process.env.RENDER_EXTERNAL_URL ?? '') ? process.env.RENDER_EXTERNAL_URL : 'https://example.com');
export const enviarPush = (i, mensagem, chaves) => webpush.sendNotification({ endpoint: i.endpoint, keys: { p256dh: i.p256dh, auth: i.auth } }, JSON.stringify(mensagem),
  { vapidDetails: { subject: contato(), publicKey: chaves.publica, privateKey: chaves.privada }, TTL: 86400, timeout: 10000 });
