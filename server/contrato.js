import PDFDocument from 'pdfkit';
import { reais, dataBR, somaMeses, dias, hoje } from './calculos.js';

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
};

const reaisKwh = (p) => `R$ ${String(p).replace('.', ',')}`;
const cpfBR = (c) => c.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4');

export function preencher(modelo, { ajustes, usuario, unidade, locacao }) {
  const v = {
    dono: ajustes.nome, dono_documento: ajustes.documento, inquilino: usuario.nome, cpf: cpfBR(usuario.cpf), celular: usuario.celular,
    unidade: unidade.nome, descricao: unidade.descricao, meses: locacao.meses, inicio: dataBR(locacao.inicio),
    fim: dataBR(somaMeses(locacao.inicio, locacao.meses)), aluguel: reais(locacao.valor_centavos), dia: Number(locacao.inicio.slice(8)),
    luz: locacao.cota_kwh == null ? 'Este contrato não prevê cobrança extra de luz.'
      : `O uso de até ${locacao.cota_kwh} kWh por mês já está incluído. O que passar disso é uma despesa de consumo, separada do aluguel, medida pela leitura do medidor da unidade. Hoje o valor é de ${reaisKwh(ajustes.luz_preco)} por kWh a mais. Se a tarifa da distribuidora mudar, o dono avisa antes o novo valor.`,
    primeiro_vencimento: dataBR(somaMeses(locacao.inicio, 1)), caucao: reais(locacao.caucao_centavos), multa: reais(locacao.multa_centavos), hoje: dataBR(hoje()),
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

export const relatorioPDF = ({ dono, titulo, linhas, total, caucoes }) => pdf((d) => {
  const col = [40, 98, 250, 335, 475];
  const larg = [54, 148, 81, 136, 80];
  const linha = (vals, negrito) => {
    d.font(negrito ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
    const alt = Math.max(...vals.map((v, i) => d.heightOfString(v, { width: larg[i] }))) + 6;
    if (d.y + alt > 780) d.addPage();
    const y = d.y;
    vals.forEach((v, i) => d.text(v, col[i], y, { width: larg[i], align: i === 4 ? 'right' : 'left' }));
    d.y = y + alt;
    d.moveTo(40, d.y - 3).lineTo(555, d.y - 3).lineWidth(0.4).stroke('#bbbbbb');
  };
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
