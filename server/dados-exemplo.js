// Dados inventados para testar: o básico (uma inquilina) e um ano inteiro de movimento.
import { criarApp, garantirGestor, hashSenha } from './app.js';
import { MODELOS, preencher } from './contrato.js';
import { dataBR, hoje, somaMeses, somaDias } from './calculos.js';

export async function basico(db) {
  await garantirGestor(db, { celular: '11900000001', senha: '123456', nome: 'Carlos (exemplo)' });
  const ajustes = { nome: 'Carlos Exemplo', documento: '123.456.789-09', whatsapp: '11900000001', pix_chave: 'carlos@exemplo.com.br', cidade: 'São Paulo', luz_preco: '0.95' };
  for (const [k, v] of Object.entries(ajustes)) await db.q('insert into ajustes values ($1,$2)', [k, v]);

  const unidade = (tipo, nome, descricao, valor, caucao) => db.q('insert into unidades (tipo,nome,descricao,valor_centavos,caucao_centavos) values ($1,$2,$3,$4,$5)', [tipo, nome, descricao, valor, caucao]);
  await unidade('kitnet', 'Kitnet 1', 'Térreo, 20 m², com banheiro e pia. Água inclusa.', 80000, 80000);
  await unidade('kitnet', 'Kitnet 2', 'Térreo, 22 m², com janela para a rua. Água inclusa.', 85000, 85000);
  await unidade('kitnet', 'Kitnet 3', '1º andar, 20 m², com armário na cozinha. Água inclusa.', 80000, 80000);
  await unidade('kitnet', 'Kitnet 4', '1º andar, 25 m², com sacada. Água inclusa.', 95000, 95000);
  await unidade('kitnet', 'Kitnet 5', '1º andar, 18 m², ideal para uma pessoa. Água inclusa.', 72000, 72000);
  await unidade('box', 'Box 1', 'Pequeno, 4 m². Cabem caixas e uma moto.', 18000, 18000);
  await unidade('box', 'Box 2', 'Médio, 9 m². Cabem os móveis de um quarto.', 30000, 30000);
  await unidade('box', 'Box 3', 'Grande, 15 m². Cabe um carro.', 42000, 42000);

  await db.q("update unidades set cota_kwh = 100 where tipo = 'kitnet'");

  await db.q("update unidades set endereco = 'Rua Inventada, 100, São Paulo, SP'");

  const [maria] = await db.q("insert into usuarios (papel,nome,celular,cpf,senha_hash) values ('inquilino','Maria Exemplo','11900000002','11144477735',$1) returning id", [await hashSenha('123456')]);
  // O próximo aluguel dela vence daqui a 4 dias, dentro do aviso de 5 dias.
  const inicio = somaMeses(somaDias(hoje(), 4), -3);
  await db.q("insert into locacoes (unidade_id,inquilino_id,situacao,inicio,meses,valor_centavos,caucao_centavos,multa_centavos,cota_kwh) values (1,$1,'ativa',$2,6,80000,80000,80000,100)", [maria.id, inicio]);
  await db.q("insert into cobrancas (locacao_id,tipo,descricao,vencimento,valor_centavos,situacao,paga_em,valor_pago_centavos,forma) values (1,'caucao','Caução',$1,80000,'paga',$1,80000,'Pix')", [inicio]);
  await criarApp(db).gerarCobrancas();
  await db.q("update cobrancas set situacao='paga', paga_em=vencimento, valor_pago_centavos=valor_centavos, forma='Pix' where tipo='aluguel' and vencimento < $1", [hoje()]);
  await db.q('insert into leituras (locacao_id,data,medidor,inicial) values (1,$1,1200,true)', [somaMeses(somaDias(hoje(), 4), -1)]);
  const [kitnet] = await db.q('select nome, descricao, endereco from unidades where id = 1');
  const contrato = preencher(MODELOS.kitnet, { ajustes, usuario: { nome: 'Maria Exemplo', cpf: '11144477735', celular: '11900000002' }, unidade: kitnet, locacao: { inicio, meses: 6, valor_centavos: 80000, caucao_centavos: 80000, multa_centavos: 80000, cota_kwh: 100 } }).replace(`Data: ${dataBR(hoje())}`, `Data: ${dataBR(inicio)}`);
  await db.q('update locacoes set contrato_texto = $1 where id = 1', [contrato]);
}

// CPF inventado com dígitos certos, só para passar na conferência do app.
function cpfFalso(n) {
  let c = String(100000000 + n * 7);
  for (const t of [9, 10]) { let s = 0; for (let i = 0; i < t; i++) s += Number(c[i]) * (t + 1 - i); c += ((s * 10) % 11) % 10; }
  return c;
}

// Um ano de entradas, saídas, atrasos, luz e problemas. Usa as rotas do app, para valer as mesmas regras do uso real.
export async function ano(db) {
  const srv = criarApp(db).app.listen(0);
  const base = `http://localhost:${srv.address().port}/api`;
  const JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  const entrar = () => {
    let cookie = '';
    return async (metodo, caminho, corpo) => {
      const bin = Buffer.isBuffer(corpo);
      const r = await fetch(base + caminho, { method: metodo, headers: { cookie, 'content-type': bin ? 'application/octet-stream' : 'application/json' }, body: bin ? corpo : corpo && JSON.stringify(corpo) });
      if (r.headers.get('set-cookie')) cookie = r.headers.get('set-cookie').split(';')[0];
      const j = await r.json();
      if (!r.ok) throw new Error(`${metodo} ${caminho}: ${j.erro}`);
      return j;
    };
  };
  try {
    const gestor = entrar();
    await gestor('POST', '/entrar', { celular: '11900000001', senha: '123456' });
    const unidades = await gestor('GET', '/unidades');
    let n = 0;
    const pedir = async (nome, unidade) => {
      const p = entrar(), u = unidades.find((x) => x.nome === unidade);
      n += 1;
      await p('POST', '/conta', { nome, celular: `1190000${1000 + n}`, senha: '123456' });
      const { id } = await p('POST', '/locacoes', { unidade_id: u.id });
      await p('PUT', `/locacoes/${id}/cpf`, { cpf: cpfFalso(n) });
      for (const d of (await p('GET', `/locacoes/${id}`)).documentos_pedidos) await p('PUT', `/locacoes/${id}/documentos/${d}`, JPG);
      await p('POST', `/locacoes/${id}/enviar`, {});
      return { p, id, u };
    };
    // "atrasos" se repete mês a mês: dias depois do vencimento em que a pessoa pagou. "deve": últimos aluguéis sem pagar.
    const morar = async ({ nome, unidade, inicio, meses, atrasos = [0], deve = 0, sai, danos = 0, gasto }) => {
      const { p, id, u } = await pedir(nome, unidade);
      await gestor('POST', `/locacoes/${id}/aprovar`, { inicio, meses, valor_centavos: u.valor_centavos, caucao_centavos: u.caucao_centavos, multa_centavos: u.caucao_centavos });
      await gestor('PUT', `/locacoes/${id}/assinado`, JPG);
      await gestor('POST', `/locacoes/${id}/ativar`, {});
      const ate = sai ?? hoje();
      const antesDeHoje = (d) => (d > hoje() ? hoje() : d);
      const { cobrancas } = await gestor('GET', `/locacoes/${id}`);
      const vencidas = cobrancas.filter((c) => c.tipo === 'aluguel' && c.vencimento <= ate);
      await gestor('POST', `/cobrancas/${cobrancas.find((c) => c.tipo === 'caucao').id}/receber`, { data: inicio });
      for (const [i, c] of vencidas.slice(0, vencidas.length - deve).entries()) await gestor('POST', `/cobrancas/${c.id}/receber`, { data: antesDeHoje(somaDias(c.vencimento, atrasos[i % atrasos.length])), forma: i % 5 === 4 ? 'dinheiro' : 'Pix' });
      if (gasto) {
        let medidor = 1000;
        await gestor('POST', `/locacoes/${id}/leitura`, { data: inicio, medidor, inicial: true });
        for (const [i, c] of vencidas.entries()) {
          medidor += gasto[i % gasto.length];
          await gestor('POST', `/locacoes/${id}/leitura`, { data: c.vencimento, medidor });
          const luz = (await gestor('GET', `/locacoes/${id}`)).cobrancas.find((x) => x.tipo === 'luz' && x.situacao === 'aberta');
          if (luz && i < vencidas.length - 1) await gestor('POST', `/cobrancas/${luz.id}/receber`, { data: antesDeHoje(somaDias(c.vencimento, 3)) });
        }
      }
      if (sai) await gestor('POST', `/locacoes/${id}/encerrar`, { data: sai, danos });
      return { p, id };
    };
    const ha = (m, d = 0) => somaDias(somaMeses(hoje(), -m), d);

    await morar({ nome: 'Paulo Inventado', unidade: 'Kitnet 2', inicio: ha(12), meses: 6, atrasos: [0, 2, 0], sai: ha(5), gasto: [90, 130, 110] });
    const rita = await morar({ nome: 'Rita Inventada', unidade: 'Kitnet 2', inicio: ha(4, -10), meses: 6, gasto: [80, 95, 120] });
    const joana = await morar({ nome: 'Joana Inventada', unidade: 'Kitnet 3', inicio: ha(11, -12), meses: 12, atrasos: [0, 6, 0, 15], deve: 1, gasto: [140, 100, 160] });
    await morar({ nome: 'Marcos Inventado', unidade: 'Kitnet 4', inicio: ha(9, 3), meses: 12, atrasos: [3], deve: 1, sai: ha(3), danos: 35000 });
    const sonia = await morar({ nome: 'Sônia Inventada', unidade: 'Kitnet 5', inicio: ha(7, -5), meses: 12, gasto: [70, 85] });
    await morar({ nome: 'Davi Inventado', unidade: 'Box 1', inicio: ha(12, -4), meses: 12, atrasos: [0, 0, 4] });
    const nair = await morar({ nome: 'Nair Inventada', unidade: 'Box 2', inicio: ha(5, -8), meses: 6 });

    const recusado = await pedir('Caio Inventado', 'Box 3');
    await gestor('POST', `/locacoes/${recusado.id}/cancelar`, { motivo: 'O box já estava prometido.' });
    const desistiu = await pedir('Bia Inventada', 'Box 3');
    await desistiu.p('POST', `/locacoes/${desistiu.id}/cancelar`, {});
    await pedir('Lia Inventada', 'Box 3'); // espera a resposta do gestor
    // O app põe a data de hoje no contrato. Aqui ele é de quando a pessoa entrou.
    await db.q("update locacoes set contrato_texto = replace(contrato_texto, $1, 'Data: ' || to_char(inicio, 'DD/MM/YYYY')) where inicio is not null", [`Data: ${dataBR(hoje())}`]);

    // Renovações em cada etapa: Nair quer continuar, Rita tem o contrato novo para assinar, Joana e Davi não responderam.
    await nair.p('PUT', `/locacoes/${nair.id}/quer-renovar`, { quer: true });
    await gestor('POST', `/locacoes/${rita.id}/renovar`, { meses: 12, valor_centavos: 89000, multa_centavos: 85000 });

    const proxima = (await rita.p('GET', `/locacoes/${rita.id}`)).cobrancas.find((c) => c.tipo === 'aluguel' && c.situacao === 'aberta');
    if (proxima) await rita.p('POST', `/cobrancas/${proxima.id}/informar`, {});
    for (const [quem, assunto, descricao, quando, situacao, resposta] of [
      [joana, 'Água ou vazamento', 'A torneira da pia está pingando.', ha(8), 'resolvida', 'Troquei a torneira.'],
      [sonia, 'Porta, janela ou fechadura', 'A chave emperra na porta.', ha(4), 'resolvida', 'O chaveiro foi aí hoje.'],
      [rita, 'Luz ou tomada', 'A tomada do quarto não funciona.', ha(1), 'andamento', 'Vou aí no sábado de manhã.'],
      [joana, 'Barulho ou vizinho', 'Som alto depois das 23 horas.', hoje()],
    ]) {
      const r = await quem.p('POST', `/locacoes/${quem.id}/reclamacoes`, { assunto, descricao });
      if (situacao) await gestor('PUT', `/reclamacoes/${r.id}`, { situacao, resposta });
      await db.q("update reclamacoes set criado_em = $2::date + interval '12 hours' where id = $1", [r.id, quando]);
      await db.q("update respostas set criado_em = $2::date + interval '15 hours' where reclamacao_id = $1", [r.id, quando]);
    }
  } finally {
    srv.closeAllConnections();
    srv.close();
  }
}
