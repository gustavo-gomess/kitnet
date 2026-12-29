// Avisos automáticos pela API oficial do WhatsApp (Meta). Só liga quando as linhas WHATSAPP_ existem no .env.
// Os textos são modelos aprovados pela Meta, com estes nomes. Veja o README.
export const MODELOS_ZAP = {
  conta_vencendo: 'Oi, {{1}}! Sua conta "{{2}}", de {{3}}, vence em {{4}}. Para pagar, abra o app do aluguel.',
  conta_atrasada: 'Oi, {{1}}! A conta "{{2}}" está em {{3}} e venceu em {{4}}. Se já pagou, avise pelo app do aluguel.',
  pagamento_recebido: 'Oi, {{1}}! Recebemos seu pagamento: "{{2}}", {{3}}. Obrigado! O registro fica no app do aluguel.',
  pagamento_nao_achado: 'Oi, {{1}}! Ainda não achamos o pagamento da conta "{{2}}", de {{3}}. Confira no app do aluguel.',
  pedido_aprovado: 'Oi, {{1}}! Seu pedido para {{2}} foi aprovado. Abra o app do aluguel para assinar o contrato.',
  pedido_encerrado: 'Oi, {{1}}! Seu pedido para {{2}} não foi aprovado. O motivo está no app do aluguel.',
  assinar_de_novo: 'Oi, {{1}}! O contrato de {{2}} precisa ser assinado de novo. Abra o app do aluguel para ver.',
  contrato_confirmado: 'Oi, {{1}}! O contrato de {{2}} está confirmado e vale até {{3}}. Ele fica guardado no app do aluguel.',
  contrato_terminando: 'Oi, {{1}}! O contrato de {{2}} termina em {{3}}. Abra o app do aluguel para ver o que fazer.',
  renovacao_pronta: 'Oi, {{1}}! A renovação de {{2}} está pronta, por {{3}} por mês. Abra o app do aluguel para ler e assinar.',
  problema_respondido: 'Oi, {{1}}! O dono respondeu seu aviso sobre "{{2}}". Abra o app do aluguel para ler.',
  resumo_do_dia: 'Oi, {{1}}! Para resolver hoje no app do aluguel: {{2}}. Abra o app para ver.',
};
export const zapLigado = () => Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_NUMERO_ID);

export async function enviarZap(celular, modelo, valores) {
  const r = await fetch(`${process.env.WHATSAPP_URL || 'https://graph.facebook.com'}/${process.env.WHATSAPP_VERSAO || 'v26.0'}/${process.env.WHATSAPP_NUMERO_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp', to: `55${celular}`, type: 'template',
      template: { name: modelo, language: { code: 'pt_BR' }, components: [{ type: 'body', parameters: valores.map((text) => ({ type: 'text', text: String(text) })) }] },
    }),
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) {
    const j = await r.json().catch(() => ({}));
    throw Object.assign(new Error(`WhatsApp ${modelo}: ${r.status} ${j.error?.message ?? ''}`), { recusado: true });
  }
}
