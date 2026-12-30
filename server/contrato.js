import PDFDocument from 'pdfkit';
import { reais, dataBR, diaDoVencimento, somaMeses, vencimentoDoMes, dias, hoje, valorHoje } from './calculos.js';

export const MODELOS = {
  kitnet: `CONTRATO DE LOCAÇÃO DE KITNET

DONO: {{dono}}, CPF/CNPJ {{dono_documento}}.
INQUILINO: {{inquilino}}, CPF {{cpf}}, celular {{celular}}.

1. O IMÓVEL
O dono aluga ao inquilino a unidade {{unidade}}, para moradia. {{descricao}}

2. PRAZO
O contrato vale por {{meses}} meses, de {{inicio}} até {{fim}}.

3. ALUGUEL
O aluguel é de {{aluguel}} por mês, pago depois de cada mês usado, todo dia {{dia}}. O primeiro vencimento é em {{primeiro_vencimento}}.

4. ATRASO
Se o aluguel atrasar, será cobrada multa de 2% e juros de 1% ao mês, contados por dia de atraso.

5. CAUÇÃO
O inquilino entrega um caução de {{caucao}}. O dono guarda esse valor em caderneta de poupança. No fim da locação, o valor é devolvido com o rendimento, descontados aluguéis em aberto, multa e consertos de danos causados pelo inquilino.

6. SAIR ANTES DO PRAZO
O inquilino pode sair antes do fim do contrato. Nesse caso, paga multa proporcional ao tempo que falta. A multa cheia é de {{multa}} e diminui a cada dia de contrato cumprido. O valor pode ser descontado do caução.

7. CUIDADOS COM O IMÓVEL
O inquilino deve cuidar do imóvel, avisar logo sobre qualquer defeito e devolver a unidade como recebeu, salvo o desgaste normal do uso. Os consertos que não foram causados pelo inquilino ficam por conta do dono.

8. DADOS PESSOAIS
Os dados e documentos do inquilino são usados somente para esta locação e para as obrigações legais do dono.

9. LUZ
{{luz}}

10. ASSINATURA
As partes aceitam a assinatura eletrônica pelo Gov.br como válida para este contrato.

Data: {{hoje}}
`,
  box: `CONTRATO DE LOCAÇÃO DE BOX

DONO: {{dono}}, CPF/CNPJ {{dono_documento}}.
CLIENTE: {{inquilino}}, CPF {{cpf}}, celular {{celular}}.

1. O ESPAÇO
O dono aluga ao cliente o espaço {{unidade}}. {{descricao}} O box não pode ser usado como moradia.

2. PRAZO
O contrato vale por {{meses}} meses, de {{inicio}} até {{fim}}.

3. PAGAMENTO
O valor é de {{aluguel}} por mês, pago depois de cada mês usado, todo dia {{dia}}. O primeiro vencimento é em {{primeiro_vencimento}}.

4. ATRASO
Se o pagamento atrasar, será cobrada multa de 2% e juros de 1% ao mês, contados por dia de atraso.

5. CAUÇÃO
O cliente entrega um caução de {{caucao}}. No fim da locação, o valor é devolvido, descontados valores em aberto, multa e consertos de danos causados pelo cliente.

6. SAIR ANTES DO PRAZO
O cliente pode sair antes do fim do contrato. Nesse caso, paga multa proporcional ao tempo que falta. A multa cheia é de {{multa}} e diminui a cada dia de contrato cumprido.

7. USO DO BOX
É proibido guardar produto inflamável, explosivo, ilegal, animal ou alimento que estrague. O cliente é responsável pelo que guarda e pelo cadeado.

8. DADOS PESSOAIS
Os dados e documentos do cliente são usados somente para esta locação e para as obrigações legais do dono.

9. LUZ
{{luz}}

10. ASSINATURA
As partes aceitam a assinatura eletrônica pelo Gov.br como válida para este contrato.

Data: {{hoje}}
`,
  renovacao: `TERMO DE RENOVAÇÃO DO CONTRATO

DONO: {{dono}}, CPF/CNPJ {{dono_documento}}.
INQUILINO: {{inquilino}}, CPF {{cpf}}, celular {{celular}}.

1. O QUE ESTE TERMO FAZ
Este termo renova o contrato da unidade {{unidade}}, que começou em {{inicio_contrato}}.

2. NOVO PRAZO
O contrato vale por mais {{meses}} meses, de {{inicio}} até {{fim}}.

3. VALOR
A partir de {{inicio}}, o valor é de {{aluguel}} por mês, pago depois de cada mês usado, todo dia {{dia}}. O primeiro vencimento com este valor é em {{primeiro_vencimento}}.

4. SAIR ANTES DO NOVO PRAZO
A multa cheia é de {{multa}}. Ela é proporcional ao tempo que falta do novo prazo e diminui a cada dia cumprido.

5. O QUE NÃO MUDA
Até {{inicio}}, continua valendo o valor combinado antes. O caução de {{caucao}} e todas as outras regras do contrato continuam valendo.

6. ASSINATURA
As partes aceitam a assinatura eletrônica pelo Gov.br como válida para este termo.

Data: {{hoje}}
`,
};

const reaisKwh = (p) => `R$ ${String(p).replace('.', ',')}`;
const documentoBR = (c) => (c ? `, CPF ${cpfBR(c)}` : '');
const cpfBR = (c) => c.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');

export function preencher(modelo, { ajustes, usuario, unidade, locacao, outros }) {
  const v = {
    dono: ajustes.nome, dono_documento: ajustes.documento, inquilino: usuario.nome, cpf: cpfBR(usuario.cpf), celular: usuario.celular,
    unidade: unidade.endereco ? `${unidade.nome}, em ${unidade.endereco}` : unidade.nome, descricao: unidade.descricao, meses: locacao.meses, inicio: dataBR(locacao.inicio),
    fim: dataBR(somaMeses(locacao.inicio, locacao.meses)), aluguel: reais(locacao.valor_centavos), dia: diaDoVencimento(locacao),
    luz: locacao.cota_kwh == null ? 'Este contrato não prevê cobrança extra de luz.'
      : `O uso de até ${locacao.cota_kwh} kWh por mês já está incluído. O que passar disso é uma despesa de consumo, separada do aluguel, medida pela leitura do medidor da unidade. Hoje o valor é de ${reaisKwh(ajustes.luz_preco)} por kWh a mais. Se a tarifa da distribuidora mudar, o dono avisa antes o novo valor.`,
    primeiro_vencimento: dataBR(vencimentoDoMes(locacao.inicio, 1, locacao.dia_vencimento)), caucao: reais(locacao.caucao_centavos), multa: reais(locacao.multa_centavos), hoje: dataBR(hoje()), ...outros,
  };
  return modelo.replace(/\{\{(\w+)\}\}/g, (_, k) => v[k] ?? '');
}

function pdf(desenhar, opcoes) {
  return new Promise((ok, erro) => {
    const d = new PDFDocument({ size: 'A4', margin: 56, ...opcoes });
    const partes = [];
    d.on('data', (x) => partes.push(x)).on('end', () => ok(Buffer.concat(partes))).on('error', erro);
    desenhar(d);
    d.end();
  });
}

export const contratoPDF = (texto) => pdf((d) => {
  const [titulo, ...resto] = texto.trim().split('\n');
  d.font('Helvetica-Bold').fontSize(15).text(titulo, { align: 'center' }).moveDown();
  for (const linha of resto) {
    const cabeca = /^\d+\. /.test(linha);
    if (!linha.trim()) { d.moveDown(0.5); continue; }
    d.font(cabeca ? 'Helvetica-Bold' : 'Helvetica').fontSize(11).text(linha, { lineGap: 3 });
  }
  if (d.y > 640) d.addPage();
  d.moveDown(4);
  const y = d.y;
  d.moveTo(56, y).lineTo(270, y).moveTo(325, y).lineTo(539, y).stroke();
  d.fontSize(10).text('Dono', 56, y + 6, { width: 214, align: 'center' }).text('Inquilino', 325, y + 6, { width: 214, align: 'center' });
});

// Escreve linhas de tabela. A última coluna (ou as que estiverem em "direita") alinha os números.
const tabela = (d, larg, direita = [larg.length - 1]) => (vals, negrito) => {
  d.font(negrito ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
  const alt = Math.max(...vals.map((v, i) => d.heightOfString(v, { width: larg[i] }))) + 6;
  if (d.y + alt > 780) d.addPage();
  const y = d.y;
  let x = 40;
  vals.forEach((v, i) => { d.text(v, x, y, { width: larg[i], align: direita.includes(i) ? 'right' : 'left' }); x += larg[i] + 4; });
  d.y = y + alt;
  d.moveTo(40, d.y - 3).lineTo(555, d.y - 3).lineWidth(0.4).stroke('#bbbbbb');
};

export const relatorioPDF = ({ dono, titulo, linhas, total, caucoes }) => pdf((d) => {
  const linha = tabela(d, [54, 148, 81, 136, 80]);
  d.font('Helvetica-Bold').fontSize(15).text(`Receitas de ${titulo}`, 40).moveDown(0.2);
  d.font('Helvetica').fontSize(10).text(dono).moveDown();
  linha(['Data', 'Quem pagou', 'Unidade', 'O que é', 'Valor'], true);
  for (const l of linhas) linha([dataBR(l.paga_em), `${l.nome} (${cpfBR(l.cpf ?? '')})`, l.unidade, `${l.descricao} (${l.forma})`, reais(l.valor)]);
  linha(['', '', '', 'Total de receitas', reais(total)], true);
  if (caucoes.length) {
    d.moveDown().font('Helvetica-Bold').fontSize(11).text('Cauções recebidos (não são receita, ficam guardados)', 40).moveDown(0.5);
    for (const l of caucoes) linha([dataBR(l.paga_em), l.nome, l.unidade, l.descricao, reais(l.valor)]);
  }
}, { margin: 40 });

// O que vai no recibo de uma conta paga. "falta" é a outra conta, criada com a diferença, se houver.
export function textoRecibo({ c, falta, ajustes, inquilino, cpf, unidade, endereco }) {
  const devido = valorHoje({ ...c, situacao: 'aberta' }, c.paga_em), pago = c.valor_pago_centavos;
  const antes = c.forma === 'pago antes do app';
  const linhas = [
    ['Quem recebeu', `${ajustes.nome}${ajustes.documento && `, CPF/CNPJ ${ajustes.documento}`}`],
    ['Quem pagou', inquilino + documentoBR(cpf)],
    ['Unidade', endereco ? `${unidade}, em ${endereco}` : unidade],
    ['O que foi pago', c.descricao],
    c.periodo_inicio && ['Período', `${dataBR(c.periodo_inicio)} a ${dataBR(c.periodo_fim)}`],
    ['Vencimento', dataBR(c.vencimento)],
    ['Valor da conta', reais(c.valor_centavos)],
    devido > c.valor_centavos && ['Multa e juros até o dia do pagamento', reais(devido - c.valor_centavos)],
    devido > c.valor_centavos && ['Total cobrado', reais(devido)],
    ['Dia do pagamento', dataBR(c.paga_em)],
    c.forma && ['Forma', c.forma],
  ].filter(Boolean);
  const notas = [
    pago < devido && `Pagamento parcial: faltaram ${reais(devido - pago)}.${falta ? ` A diferença virou outra conta, "${falta.descricao}", com vencimento em ${dataBR(falta.vencimento)}.` : ''}`,
    pago > devido && `Foram pagos ${reais(pago - devido)} a mais do que o cobrado.`,
    c.tipo === 'caucao' && 'Este valor é caução. Ele não é aluguel: fica guardado e entra na conta da saída.',
    c.forma === 'descontado do caução' && 'Este valor saiu do caução que estava guardado e do que havia para devolver na conta da saída. Não houve outro pagamento.',
    antes && 'Este pagamento foi feito antes do uso do app. O dia mostrado é o do vencimento.',
  ].filter(Boolean);
  return { titulo: c.tipo === 'caucao' ? 'Recibo de caução' : 'Recibo de pagamento', linhas, total: reais(pago), notas };
}
export const reciboPDF = (dados) => pdf((d) => {
  const { titulo, linhas, total, notas } = textoRecibo(dados);
  const linha = tabela(d, [190, 321], []);
  d.font('Helvetica-Bold').fontSize(15).text(titulo, 40).moveDown(0.2);
  d.font('Helvetica').fontSize(10).text(`Número ${dados.c.id}`).moveDown();
  for (const l of linhas) linha(l);
  linha(['Total pago', total], true);
  d.moveDown().font('Helvetica').fontSize(10);
  for (const n of notas) d.text(n, 40, d.y, { width: 515 }).moveDown(0.5);
  d.text(`Feito pelo app em ${dataBR(hoje())}, com o pagamento já confirmado.`, 40, d.y, { width: 515 }).moveDown(4);
  const y = d.y;
  d.moveTo(40, y).lineTo(280, y).lineWidth(0.6).stroke('#000000');
  d.text(`Assinatura de ${dados.ajustes.nome} (se quiser assinar no papel)`, 40, y + 6, { width: 300 });
}, { margin: 40 });

export const mesBR = (m) => m.split('-').reverse().join('/');
export const evolucaoPDF = (e) => pdf((d) => {
  const titulo = (t) => { d.moveDown(); if (d.y > 700) d.addPage(); d.font('Helvetica-Bold').fontSize(12).text(t, 40).moveDown(0.5); };
  d.font('Helvetica-Bold').fontSize(15).text('Evolução dos aluguéis', 40).moveDown(0.2);
  d.font('Helvetica').fontSize(10).text([e.dono, `Feito em ${dataBR(hoje())}`].filter(Boolean).join(' - '));
  titulo('Hoje');
  const resumo = tabela(d, [300, 211]);
  for (const [nome, valor] of [['Unidades alugadas', `${e.alugadas} de ${e.total}`], ['Aluguéis por mês', reais(e.por_mes)], ['Atrasado, com multa e juros', reais(e.atrasado)], ['Caução guardado', reais(e.caucoes)], ['Problemas sem resolver', String(e.problemas)]]) resumo([nome, valor]);
  titulo('Mês a mês');
  const mes = tabela(d, [80, 100, 85, 100, 70, 56], [1, 2, 3, 4, 5]);
  mes(['Mês', 'Recebido', 'Sendo luz', 'Ainda falta', 'Alugadas', 'Problemas'], true);
  for (const m of e.meses) mes([mesBR(m.mes), reais(m.recebido), reais(m.luz), reais(m.falta), String(m.alugadas), String(m.problemas)]);
  mes(['Total', reais(e.meses.reduce((t, m) => t + m.recebido, 0)), reais(e.meses.reduce((t, m) => t + m.luz, 0)), reais(e.meses.reduce((t, m) => t + m.falta, 0)), '', String(e.meses.reduce((t, m) => t + m.problemas, 0))], true);
  d.moveDown(0.5).font('Helvetica').fontSize(8).text('Recebido não inclui caução. "Ainda falta" são contas que venceram no mês e não foram pagas, sem multa e juros. "Alugadas" conta o último dia do mês; no mês atual, hoje.', 40, d.y, { width: 515 });
  if (e.devedores.length) {
    titulo('Quem está atrasado, com multa e juros');
    for (const l of e.devedores) resumo([`${l.inquilino}, ${l.unidade}${l.saiu ? ' (já saiu)' : ''}`, reais(l.valor)]);
  }
  titulo('Recebido por unidade neste período');
  for (const u of e.unidades) resumo([`${u.nome}, alugada em ${u.meses} de ${e.meses.length} meses`, reais(u.recebido)]);
  if (e.terminam.length) {
    titulo('Contratos que já terminaram ou terminam em até 60 dias');
    for (const l of e.terminam) resumo([`${l.inquilino}, ${l.unidade}`, dataBR(l.fim)]);
  }
}, { margin: 40 });
