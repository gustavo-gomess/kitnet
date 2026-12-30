import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from '../server/calculos.js';
import { codigoPix, crc16 } from '../server/pix.js';
import { centavos } from '../web/src/api.js';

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
  assert.equal(r.retido, r.totalDebitos, 'sem aluguel sobrando, tudo sai do caução');
  assert.equal(paga.retido, 0);
  const comConserto = (danos) => c.acertoSaida({ locacao, cobrancas: [cobrancas[0], { ...cobrancas[1], situacao: 'paga' }], saida: '2027-03-11', semMulta: true, danos });
  assert.equal(comConserto(30000).retido, 9000, 'os R$ 210 de aluguel já entraram como receita quando foram pagos');
  assert.equal(comConserto(30000).saldo, 71000);
  assert.equal(comConserto(10000).retido, 0, 'o aluguel que sobrou cobre tudo');
  assert.equal(comConserto(150000).retido, 80000, 'nunca passa do caução');
  assert.equal(c.acertoSaida({ locacao, cobrancas: [], saida: '2027-03-11', rendimento: 500 }).totalCreditos, 0, 'sem caução pago, não há o que devolver');
});
test('acerto em data futura: conta os aluguéis até lá, sem atraso que ainda não existe', () => {
  const locacao = { inicio: '2027-01-10', meses: 12, multa_centavos: 0, valor_centavos: 80000 };
  const aluguel = (de, ate, situacao = 'aberta') => ({ tipo: 'aluguel', situacao, descricao: 'A', periodo_inicio: de, periodo_fim: ate, vencimento: ate, valor_centavos: 80000 });
  const cobrancas = [aluguel('2027-01-10', '2027-02-10')];
  const conta = (extra) => c.acertoSaida({ locacao, cobrancas, saida: '2027-04-20', dia: '2027-01-20', ...extra });
  assert.deepEqual(conta().debitos, [
    { texto: 'A, a vencer até lá', valor: 80000 },
    { texto: 'Aluguel de 10/02 a 10/03, a vencer até lá', valor: 80000 },
    { texto: 'Aluguel de 10/03 a 10/04, a vencer até lá', valor: 80000 },
    { texto: 'Aluguel de 10/04 a 10/05: 10 dias usados', valor: Math.round((80000 * 10) / 30) },
  ]);
  assert.deepEqual(conta({ dia: '2027-02-10', saida: '2027-03-10' }).debitos.map((d) => d.texto), ['A em aberto', 'Aluguel de 10/02 a 10/03, a vencer até lá'], 'o que vence hoje já está em aberto');
  assert.equal(conta({ dia: '2027-02-20', saida: '2027-03-10' }).debitos[0].texto, 'A em aberto, com multa e juros');
  assert.equal(conta({ locacao: { ...locacao, dia_vencimento: 5 }, cobrancas: [], saida: '2027-02-15' }).debitos[0].texto, 'Aluguel de 10/01 a 10/02, a vencer', 'vence só depois da saída');
  assert.equal(conta({ saida: '2027-04-10' }).totalDebitos, 240000, 'sair no dia do vencimento não começa outro mês');
  assert.equal(conta({ cobrancas: [...cobrancas, aluguel('2027-02-10', '2027-03-10', 'cancelada')], saida: '2027-03-10' }).totalDebitos, 80000, 'cancelada não volta');
  assert.equal(conta({ locacao: { ...locacao, valor_centavos: undefined } }).totalDebitos, 80000, 'sem o valor do aluguel, não completa');
  assert.equal(conta({ saida: '2027-03-10', dia: '2027-02-20' }).debitos[0].valor, c.valorHoje(cobrancas[0], '2027-02-20'), 'atraso só até hoje');
  assert.equal(conta({ saida: '2027-02-20', dia: '2027-03-20' }).debitos[0].valor, c.valorHoje(cobrancas[0], '2027-02-20'), 'saída no passado: atraso até a saída');
});
test('atraso: 2% + 1% ao mês, só no aluguel', () => {
  const a = { tipo: 'aluguel', situacao: 'aberta', vencimento: '2027-01-01', valor_centavos: 100000 };
  assert.equal(c.valorHoje(a, '2027-01-01'), 100000);
  assert.equal(c.valorHoje(a, '2027-01-31'), 103000);
  assert.equal(c.valorHoje({ ...a, tipo: 'caucao' }, '2027-01-31'), 100000);
});
test('valor digitado: vírgula ou ponto nos centavos, e texto não vira número', () => {
  for (const [s, v] of [['800', 80000], ['800,50', 80050], ['800.50', 80050], ['800.5', 80050], ['1.200', 120000], ['1.200,00', 120000], ['1200,5', 120050], ['R$ 1.200,00', 120000], ['0', 0]]) assert.equal(centavos(s), v, s);
  for (const s of ['', 'abc', '12abc', '-50', '1,2,3', '1.2.3', '800,505']) assert.ok(Number.isNaN(centavos(s)), s);
});
test('gastos: a sobra por unidade e por mês fecha com o total, e o geral não é dividido', () => {
  const rec = (mes, unidade_id, valor) => ({ mes, unidade_id, valor });
  const r = c.sobraPorMes({ atual: '2027-03', unidades: [{ id: 1, nome: 'K1' }, { id: 2, nome: 'K2' }],
    receitas: [rec('2027-01', 1, 80000), rec('2027-03', 1, 80000), rec('2027-03', 2, 50000), rec('2026-01', 1, 999)],
    gastos: [rec('2027-03', 2, 70000), rec('2027-03', null, 30000), rec('2027-02', 1, 1000)] });
  assert.equal(r.meses.length, 12);
  const [jan, fev, mar] = r.meses.slice(-3);
  assert.deepEqual([jan.sobra, fev.sobra, mar.recebido, mar.gasto, mar.geral, mar.sobra], [80000, -1000, 130000, 100000, 30000, 30000]);
  assert.deepEqual(mar.unidades.map((u) => u.sobra), [80000, -20000]);
  assert.equal(r.total.sobra, 80000 - 1000 + 30000, 'o que passou de 12 meses não entra');
  for (const m of [...r.meses, r.total]) assert.equal(m.unidades.reduce((t, u) => t + u.sobra, 0) - m.geral, m.sobra);
  assert.deepEqual(c.sobraPorMes({ receitas: [], gastos: [], unidades: [], atual: '2027-03' }).meses, []);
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
test('dia do vencimento: o mês usado não muda, e vence sempre depois dele', () => {
  const ver = (inicio, ate, dia) => c.mesesDeAluguel(inicio, ate, dia).map((m) => [m.de, m.ate, m.vencimento].map((d) => d.slice(5)).join(' '));
  assert.deepEqual(ver('2027-01-10', '2027-04-30', 15), ['01-10 02-10 02-15', '02-10 03-10 03-15', '03-10 04-10 04-15'], 'dia depois do início: mesmo mês');
  assert.deepEqual(ver('2027-01-10', '2027-04-30', 5), ['01-10 02-10 03-05', '02-10 03-10 04-05'], 'dia antes do início: mês seguinte');
  assert.deepEqual(ver('2027-01-10', '2027-04-30', 10), ver('2027-01-10', '2027-04-30'), 'mesmo dia: nada muda');
  // dia 31: em fevereiro o mês usado termina dia 28, mas o vencimento não se repete nem pula
  assert.deepEqual(ver('2027-01-31', '2027-06-01', 28), ['01-31 02-28 03-28', '02-28 03-31 04-28', '03-31 04-30 05-28']);
  assert.deepEqual(ver('2027-01-31', '2027-05-01', 5), ['01-31 02-28 03-05', '02-28 03-31 04-05']);
  assert.deepEqual(ver('2027-11-20', '2028-02-28', 5), ['11-20 12-20 01-05', '12-20 01-20 02-05'], 'passa o ano');
  for (const inicio of ['2027-01-01', '2027-01-28', '2027-01-29', '2028-01-30', '2028-02-29', '2027-08-31']) for (let dia = 1; dia <= 28; dia++) {
    const l = c.mesesDeAluguel(inicio, '2030-12-31', dia);
    assert.equal(new Set(l.map((m) => m.vencimento.slice(0, 7))).size, l.length, 'um por mês');
    assert.ok(l.every((m, i) => m.vencimento >= m.ate && c.dias(m.ate, m.vencimento) <= 31 && (!i || m.de === l[i - 1].ate)), `${inicio} dia ${dia}`);
  }
});
test('dia do vencimento: a saída cobra os dias usados, mesmo do que o app ainda não criou', () => {
  // Começou dia 10, vence dia 5. Sai em 25/03: usou 10/01-10/02 (vence 05/03), 10/02-10/03 (vence 05/04) e 15 dias de 10/03-10/04 (vence 05/05).
  const locacao = { inicio: '2027-01-10', dia_vencimento: 5, meses: 12, multa_centavos: 0, valor_centavos: 93000 };
  const um = { tipo: 'aluguel', situacao: 'aberta', descricao: 'A', periodo_inicio: '2027-01-10', periodo_fim: '2027-02-10', vencimento: '2027-03-05', valor_centavos: 93000 };
  const conta = (cobrancas, saida = '2027-03-25') => c.acertoSaida({ locacao, cobrancas, saida, dia: saida });
  assert.deepEqual(conta([um]).debitos, [
    { texto: 'A em aberto, com multa e juros', valor: 93000 + 1860 + 620 }, // 2% e 20 dias de 1% ao mês
    { texto: 'Aluguel de 10/02 a 10/03 em aberto', valor: 93000 }, // ainda não venceu: sem multa
    { texto: 'Aluguel de 10/03 a 10/04: 15 dias usados', valor: 45000 }, // 93000 × 15 ÷ 31
  ]);
  assert.deepEqual(conta([{ ...um, situacao: 'paga' }]).debitos.map((d) => d.valor), [93000, 45000]);
  assert.equal(conta([{ ...um, situacao: 'paga' }], '2027-01-20').creditos[0].valor, 63000, 'pago antes e não usado: 21 de 31 dias');
  assert.deepEqual(conta([um], '2027-03-10').debitos.length, 2, 'sair no dia em que o mês termina não começa outro');
  // Começou dia 31, vence dia 28: sai no meio de março
  const fim = c.acertoSaida({ locacao: { ...locacao, inicio: '2027-01-31', dia_vencimento: 28 }, cobrancas: [], saida: '2027-03-15', dia: '2027-03-15' });
  assert.deepEqual(fim.debitos.map((d) => d.valor), [93000, 45000], 'fevereiro inteiro e 15 dos 31 dias de 28/02 a 31/03');
});
