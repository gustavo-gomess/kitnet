// Contas do aluguel. Tudo em centavos e em datas 'AAAA-MM-DD'.
const DIA = 86400000;
const ms = (d) => Date.parse(d + 'T00:00:00Z');
const iso = (n) => new Date(n).toISOString().slice(0, 10);

export const hoje = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
export const somaDias = (d, n) => iso(ms(d) + n * DIA);
export const dias = (de, ate) => Math.round((ms(ate) - ms(de)) / DIA);

export function somaMeses(d, n) {
  const [a, m, dia] = d.split('-').map(Number);
  const ultimo = new Date(Date.UTC(a, m - 1 + n + 1, 0)).getUTCDate();
  return iso(Date.UTC(a, m - 1 + n, Math.min(dia, ultimo)));
}

export function dataValida(d) {
  return typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(ms(d)) && iso(ms(d)) === d;
}

// Atraso: 2% de multa + 1% de juros ao mês, por dia de atraso. Só no aluguel.
export function valorHoje(c, dia = hoje()) {
  const atraso = dias(c.vencimento, dia);
  if (c.tipo !== 'aluguel' || c.situacao !== 'aberta' || atraso <= 0) return c.valor_centavos;
  return Math.round(c.valor_centavos * (1 + 0.02 + (0.01 / 30) * atraso));
}

// Aluguel vence depois do mês usado (com caução, a lei não deixa cobrar adiantado).
// "dia" é o dia combinado para pagar (1 a 28). Sem ele, vence no dia em que o mês usado termina.
// O mês usado é sempre contado do início; só o vencimento muda, e nunca fica antes do fim dele.
export function vencimentoDoMes(inicio, i, dia) {
  if (!dia) return somaMeses(inicio, i);
  // Conta pelo dia do início, e não pelo fim já ajustado (31 vira 28 em fevereiro), para não cair dois no mesmo mês.
  const mes = somaMeses(`${inicio.slice(0, 7)}-01`, dia >= Number(inicio.slice(8)) ? i : i + 1);
  return mes.slice(0, 8) + String(dia).padStart(2, '0');
}
export const diaDoVencimento = (l) => l.dia_vencimento ?? Number(l.inicio.slice(8));
export function mesesDeAluguel(inicio, ate, dia) {
  const lista = [];
  for (let i = 1; ; i++) {
    const vencimento = vencimentoDoMes(inicio, i, dia);
    if (vencimento > ate) return lista;
    lista.push({ de: somaMeses(inicio, i - 1), ate: somaMeses(inicio, i), vencimento });
  }
}

export const nomeAluguel = (m) => `Aluguel de ${dataBR(m.de).slice(0, 5)} a ${dataBR(m.ate).slice(0, 5)}`;

// Luz: a cota é por mês. Leitura atrasada soma a cota dos meses que passaram, para não cobrar a mais.
export function contaLuz({ anterior, atual, desde, ate, cota, preco }) {
  const meses = Math.max(1, Math.round(dias(desde, ate) / 30));
  const usado = atual - anterior;
  const extra = Math.max(0, usado - cota * meses);
  return { usado, cota: cota * meses, extra, valor: Math.round(extra * preco * 100) };
}

// Contrato renovado: os meses antes do novo prazo continuam com o valor antigo.
export const valorNoMes = (l, de) => (l.valor_antes && de < somaMeses(l.inicio, l.meses_antes) ? l.valor_antes : l.valor_centavos);
// A renovação começa quando o prazo acaba. Se ele já acabou, começa quando o mês em uso terminar, para não mudar o que já passou.
export function mesesAteRenovar({ inicio, meses }, dia = hoje()) {
  while (somaMeses(inicio, meses) < dia) meses++;
  return meses;
}

// Depois do prazo não há multa, mas a lei pede aviso por escrito 30 dias antes (Lei 8.245, art. 6º). Só na kitnet, que é moradia.
export const avisarTrintaDias = ({ tipo, inicio, meses }, dia = hoje()) => tipo === 'kitnet' && somaMeses(inicio, meses) < dia;
// A pessoa marcou a saída para depois do prazo, com menos de 30 dias entre o aviso e a saída. O app só mostra, não cobra.
export const avisoCurto = (l, saida, aviso = hoje()) => avisarTrintaDias(l, saida) && dias(aviso, saida) < 30;

// Multa por sair antes: proporcional aos dias que faltam (Lei 8.245, art. 4º).
// Em contrato renovado, vale o prazo novo. A multa nunca passa da cheia.
export function multaSaida({ inicio, meses, multa_centavos, meses_antes = 0 }, saida) {
  const fim = somaMeses(inicio, meses);
  const total = dias(somaMeses(inicio, meses_antes), fim);
  const faltam = Math.max(0, dias(saida, fim));
  return { fim, faltam, valor: Math.round((multa_centavos * Math.min(faltam, total)) / total) };
}

// Aluguéis que a pessoa ainda vai usar até a saída e que o app não criou (ele só cria 35 dias à frente).
function alugueisQueFaltam(locacao, cobrancas, saida) {
  const { inicio } = locacao;
  if (!locacao.valor_centavos) return [];
  const existentes = new Set(cobrancas.filter((c) => c.tipo === 'aluguel').map((c) => c.periodo_inicio));
  // Um mês que começou antes da saída termina até 31 dias depois dela, e pode vencer até 31 dias depois disso.
  return mesesDeAluguel(inicio, somaDias(saida, 62), locacao.dia_vencimento).filter((m) => m.de < saida && !existentes.has(m.de))
    .map((m) => ({ tipo: 'aluguel', situacao: 'aberta', descricao: nomeAluguel(m), periodo_inicio: m.de, periodo_fim: m.ate, vencimento: m.vencimento, valor_centavos: valorNoMes(locacao, m.de) }));
}

export function acertoSaida({ locacao, cobrancas, saida, rendimento = 0, danos = 0, semMulta = false, dia = hoje() }) {
  const atrasoAte = saida < dia ? saida : dia; // saída no futuro não soma atraso que ainda não aconteceu
  const debitos = [];
  const creditos = [];
  const multa = multaSaida(locacao, saida);
  if (!semMulta && multa.valor > 0) debitos.push({ texto: `Multa por sair antes (faltam ${multa.faltam} dias)`, valor: multa.valor });

  const alugueis = [...cobrancas, ...alugueisQueFaltam(locacao, cobrancas, saida)].filter((c) => c.tipo === 'aluguel' && c.situacao !== 'cancelada');
  for (const c of alugueis) {
    const total = dias(c.periodo_inicio, c.periodo_fim);
    const usados = Math.min(total, Math.max(0, dias(c.periodo_inicio, saida)));
    if (c.situacao === 'aberta' && usados > 0) {
      const cheio = usados === total;
      const valor = cheio ? valorHoje(c, atrasoAte) : Math.round((c.valor_centavos * usados) / total);
      // Só na conta de um dia futuro: o que ainda não venceu não é dívida.
      const estado = saida > dia && c.vencimento > dia ? (c.vencimento <= saida ? ', a vencer até lá' : ', a vencer') : ` em aberto${valor > c.valor_centavos ? ', com multa e juros' : ''}`;
      debitos.push({ texto: cheio ? c.descricao + estado : `${c.descricao}: ${usados} dias usados`, valor });
    }
    if (c.situacao === 'paga' && usados < total) {
      creditos.push({ texto: `${c.descricao} pago e não usado`, valor: Math.round((c.valor_centavos * (total - usados)) / total) });
    }
  }
  const aluguelNaoUsado = creditos.reduce((t, x) => t + x.valor, 0);
  for (const c of cobrancas.filter((x) => ['luz', 'acerto'].includes(x.tipo) && x.situacao === 'aberta')) debitos.push({ texto: c.descricao, valor: c.valor_centavos });
  if (danos > 0) debitos.push({ texto: 'Consertos no imóvel', valor: danos });
  const caucao = cobrancas.filter((c) => c.tipo === 'caucao' && c.situacao === 'paga').reduce((t, c) => t + (c.valor_pago_centavos ?? c.valor_centavos), 0);
  if (caucao) creditos.push({ texto: 'Caução pago na entrada', valor: caucao });
  if (caucao && rendimento > 0) creditos.push({ texto: 'Rendimento da poupança', valor: rendimento });

  const soma = (l) => l.reduce((t, x) => t + x.valor, 0);
  const totalDebitos = soma(debitos);
  const totalCreditos = soma(creditos);
  // Receita nova: só o que sai do caução e do rendimento. O aluguel não usado já entrou como receita quando foi pago.
  const retido = Math.max(0, Math.min(totalDebitos, totalCreditos) - aluguelNaoUsado);
  return { fim: multa.fim, multa: semMulta ? 0 : multa.valor, debitos, creditos, totalDebitos, totalCreditos, retido, saldo: totalCreditos - totalDebitos };
}

export const TIPOS_GASTO = { conserto: 'Conserto', agua: 'Água', luz: 'Luz', internet: 'Internet', imposto: 'Imposto', limpeza: 'Limpeza', outro: 'Outro' };

// Recebido, gasto e sobra em cada mês, por unidade. O gasto geral fica separado e só entra no total.
// "receitas" vem sem caução: [{ mes, unidade_id, valor }]. Mostra até 12 meses, do primeiro movimento até "atual".
export function sobraPorMes({ receitas, gastos, unidades, atual }) {
  const soma = (l) => l.reduce((t, x) => t + x.valor, 0);
  const conta = (mes, r, g) => {
    const linha = (rr, gg) => ({ recebido: soma(rr), gasto: soma(gg), sobra: soma(rr) - soma(gg) });
    return { mes, ...linha(r, g), geral: soma(g.filter((x) => x.unidade_id === null)),
      unidades: unidades.map((u) => ({ id: u.id, nome: u.nome, ...linha(r.filter((x) => x.unidade_id === u.id), g.filter((x) => x.unidade_id === u.id)) })) };
  };
  const primeiro = [...receitas, ...gastos].map((x) => x.mes).sort()[0];
  const meses = [];
  for (let i = 11; i >= 0; i--) { const m = somaMeses(`${atual}-01`, -i).slice(0, 7); if (primeiro && m >= primeiro) meses.push(m); }
  const de = (l, m) => l.filter((x) => (m ? x.mes === m : meses.includes(x.mes)));
  return { meses: meses.map((m) => conta(m, de(receitas, m), de(gastos, m))), total: conta(null, de(receitas), de(gastos)) };
}

export function cpfValido(cpf) {
  if (!/^\d{11}$/.test(cpf) || /^(\d)\1+$/.test(cpf)) return false;
  const digito = (n) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += Number(cpf[i]) * (n + 1 - i);
    return ((s * 10) % 11) % 10;
  };
  return digito(9) === Number(cpf[9]) && digito(10) === Number(cpf[10]);
}

export const reais = (c) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }).replace(/\u00a0/g, ' ');
export const dataBR = (d) => d.split('-').reverse().join('/');
