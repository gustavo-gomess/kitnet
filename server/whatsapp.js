// Avisos automáticos pela API oficial do WhatsApp (Meta). Só liga quando as linhas WHATSAPP_ existem no .env.
// Os textos são modelos aprovados pela Meta, com estes nomes. Veja o README.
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
