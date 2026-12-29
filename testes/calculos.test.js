import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../server/calculos.js';
import { codigoPix, crc16 } from '../server/pix.js';

test('soma meses sem pular o fim do mês', () => {
  assert.equal(c.somaMeses('2027-01-31', 1), '2027-02-28');
  assert.equal(c.somaMeses('2027-01-31', 2), '2027-03-31');
  assert.equal(c.somaMeses('2026-11-15', 3), '2027-02-15');
  assert.equal(c.somaMeses('2027-03-05', -3), '2026-12-05');
});
test('aluguel vence depois do mês usado', () => {
  assert.deepEqual(c.mesesDeAluguel('2027-01-10', '2027-03-15').map((m) => m.vencimento), ['2027-02-10', '2027-03-10']);
});
test('multa de saída é proporcional e some no fim do prazo', () => {
  const l = { inicio: '2027-01-01', meses: 6, multa_centavos: 160000 };
  assert.equal(c.multaSaida(l, '2027-01-01').valor, 160000);
  assert.equal(c.multaSaida(l, '2027-05-01').valor, Math.round((160000 * 61) / 181));
  assert.equal(c.multaSaida(l, '2027-07-01').valor, 0);
  assert.equal(c.multaSaida(l, '2028-01-01').valor, 0);
});
test('acerto: multa, dias usados, aluguel pago adiantado e caução', () => {
  const locacao = { inicio: '2027-01-01', meses: 6, multa_centavos: 80000 };
  const cobrancas = [
    { tipo: 'caucao', situacao: 'paga', valor_centavos: 80000 },
    { tipo: 'aluguel', situacao: 'aberta', descricao: 'A', periodo_inicio: '2027-03-01', periodo_fim: '2027-04-01', vencimento: '2027-04-01', valor_centavos: 31000 },
  ];
  const r = c.acertoSaida({ locacao, cobrancas, saida: '2027-03-11', rendimento: 500, danos: 1000 });
  assert.equal(r.totalCreditos, 80500);
  assert.equal(r.totalDebitos, Math.round((80000 * 112) / 181) + 10000 + 1000);
  assert.equal(r.saldo, r.totalCreditos - r.totalDebitos);
  const paga = c.acertoSaida({ locacao, cobrancas: [cobrancas[0], { ...cobrancas[1], situacao: 'paga' }], saida: '2027-03-11', semMulta: true });
  assert.equal(paga.saldo, 80000 + 21000);
  assert.equal(c.acertoSaida({ locacao, cobrancas: [], saida: '2027-03-11', rendimento: 500 }).totalCreditos, 0, 'sem caução pago, não há o que devolver');
});
test('atraso: 2% + 1% ao mês, só no aluguel', () => {
  const a = { tipo: 'aluguel', situacao: 'aberta', vencimento: '2027-01-01', valor_centavos: 100000 };
  assert.equal(c.valorHoje(a, '2027-01-01'), 100000);
  assert.equal(c.valorHoje(a, '2027-01-31'), 103000);
  assert.equal(c.valorHoje({ ...a, tipo: 'caucao' }, '2027-01-31'), 100000);
});
test('CPF', () => { assert.ok(c.cpfValido('52998224725')); assert.ok(!c.cpfValido('52998224724')); assert.ok(!c.cpfValido('11111111111')); });
test('Pix: verificador bate com o exemplo do manual do Banco Central', () => {
  assert.equal(crc16('00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-4266554400005204000053039865802BR5913Fulano de Tal6008BRASILIA62070503***6304'), '1D3D');
  const p = codigoPix({ chave: '123e4567-e12b-12d1-a456-426655440000', nome: 'Fulano de Tal', cidade: 'Brasília', centavos: 80000, id: 'COB1' });
  assert.ok(p.startsWith('00020126580014br.gov.bcb.pix0136123e4567-e12b-12d1-a456-426655440000520400005303986'));
  assert.match(p, /5406800\.005802BR5913Fulano de Tal6008Brasilia62080504COB16304[0-9A-F]{4}$/);
});
test('luz: cobra só o que passou da cota', () => {
  const b = { anterior: 1000, desde: '2027-01-01', ate: '2027-02-01', cota: 100, preco: 0.95 };
  assert.deepEqual(c.contaLuz({ ...b, atual: 1160 }), { usado: 160, cota: 100, extra: 60, valor: 5700 });
  assert.equal(c.contaLuz({ ...b, atual: 1100 }).valor, 0);
  assert.equal(c.contaLuz({ ...b, atual: 1250, ate: '2027-03-01' }).extra, 50, 'dois meses, duas cotas');
  assert.equal(c.contaLuz({ ...b, atual: 1101, preco: 0.9537 }).valor, 95);
});
