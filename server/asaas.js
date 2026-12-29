// Boleto + Pix com baixa automática. Só liga quando ASAAS_API_KEY existe no .env.
const base = () => process.env.ASAAS_URL || 'https://api-sandbox.asaas.com/v3';
export const asaasLigado = () => Boolean(process.env.ASAAS_API_KEY);

async function chamar(metodo, caminho, corpo) {
  const r = await fetch(base() + caminho, {
    method: metodo,
    headers: { access_token: process.env.ASAAS_API_KEY, 'Content-Type': 'application/json', 'User-Agent': 'app-locacao' },
    body: corpo && JSON.stringify(corpo),
    signal: AbortSignal.timeout(15000),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Asaas ${metodo} ${caminho}: ${r.status} ${j.errors?.[0]?.description ?? ''}`);
  return j;
}

export async function criarCliente(u) {
  const ref = `usuario-${u.id}`;
  const achado = (await chamar('GET', `/customers?externalReference=${ref}`)).data?.[0];
  const cliente = achado ?? (await chamar('POST', '/customers', { name: u.nome, cpfCnpj: u.cpf, mobilePhone: u.celular, externalReference: ref }));
  // O aviso padrão é 10 dias antes; o cliente pediu 5.
  const avisos = (await chamar('GET', `/customers/${cliente.id}/notifications`)).data ?? [];
  const antes = avisos.find((n) => n.event === 'PAYMENT_DUEDATE_WARNING' && n.scheduleOffset !== 0);
  if (antes && antes.scheduleOffset !== 5) await chamar('PUT', `/notifications/${antes.id}`, { enabled: true, smsEnabledForCustomer: true, scheduleOffset: 5 });
  return cliente.id;
}

export async function criarCobranca(cliente, c) {
  const ref = `cobranca-${c.id}`;
  const achada = (await chamar('GET', `/payments?externalReference=${ref}`)).data?.[0];
  if (achada) return achada;
  return chamar('POST', '/payments', {
    customer: cliente, billingType: 'BOLETO', value: c.valor_centavos / 100, dueDate: c.vencimento,
    description: c.descricao, externalReference: ref,
    ...(c.tipo === 'aluguel' && { fine: { value: 2, type: 'PERCENTAGE' }, interest: { value: 1 } }),
  });
}

export const pixDaCobranca = (id) => chamar('GET', `/payments/${id}/pixQrCode`);
export const mudarValor = (c, centavos) => chamar('PUT', `/payments/${c.asaas_id}`, { billingType: 'BOLETO', value: centavos / 100, dueDate: c.vencimento });
export const apagarCobranca = (id) => chamar('DELETE', `/payments/${id}`);
