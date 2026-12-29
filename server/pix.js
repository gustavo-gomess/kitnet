// Pix "copia e cola" com valor, gerado aqui mesmo a partir da chave do dono (padrão BR Code do Banco Central).
const campo = (id, v) => id + String(v.length).padStart(2, '0') + v;
const limpo = (s, n) => s.normalize('NFD').replace(/[^\x20-\x7e]/g, '').slice(0, n).trim();

export function crc16(s) {
  let c = 0xffff;
  for (const ch of s) {
    c ^= ch.charCodeAt(0) << 8;
    for (let i = 0; i < 8; i++) c = c & 0x8000 ? ((c << 1) ^ 0x1021) & 0xffff : (c << 1) & 0xffff;
  }
  return c.toString(16).toUpperCase().padStart(4, '0');
}

export function codigoPix({ chave, nome, cidade, centavos, id }) {
  const corpo =
    campo('00', '01') +
    campo('26', campo('00', 'br.gov.bcb.pix') + campo('01', chave)) +
    campo('52', '0000') + campo('53', '986') + campo('54', (centavos / 100).toFixed(2)) + campo('58', 'BR') +
    campo('59', limpo(nome, 25) || 'RECEBEDOR') + campo('60', limpo(cidade, 15) || 'BRASIL') +
    campo('62', campo('05', String(id).replace(/[^A-Za-z0-9]/g, '').slice(0, 25) || '***')) + '6304';
  return corpo + crc16(corpo);
}
