// Configurador: a tela particular do administrador, para corrigir registros direto nas tabelas.
// Só entra aqui o que pode ser mudado sem quebrar o app. Senhas guardadas, entradas e arquivos ficam de fora.
// Unidades e dados do dono usam as rotas do gestor, que já conferem tudo.
import * as calc from './calculos.js';

const PESSOA = 'join locacoes l on l.id = t.locacao_id join unidades u on u.id = l.unidade_id join usuarios p on p.id = l.inquilino_id';
const DE_QUEM = "u.nome || ' - ' || p.nome";
const obrig = true, ver = true;
// Campo: [coluna, nome na tela, tipo, { obrig, ver (só mostra), opcoes, ajuda }]
export const TABELAS = {
  usuarios: {
    nome: 'Usuários', ajuda: 'Gestor e inquilinos: nome, celular, CPF e senha',
    lista: "select t.*, t.nome as titulo, case t.papel when 'gestor' then 'Gestor' else 'Inquilino' end as detalhe from usuarios t where t.papel <> 'admin'",
    campos: [
      ['papel', 'Tipo de acesso', 'opcao', { ver, opcoes: { gestor: 'Gestor', inquilino: 'Inquilino' } }],
      ['nome', 'Nome completo', 'texto', { obrig }],
      ['celular', 'Celular com DDD', 'celular', { obrig, ajuda: 'É com ele que a pessoa entra no app.' }],
      ['cpf', 'CPF', 'cpf'],
      ['nova_senha', 'Senha nova, de 6 números', 'senha', { ajuda: 'Deixe vazio para não mudar. Se mudar, a pessoa precisa entrar de novo, e o bloqueio por tentativas acaba.' }],
    ],
  },
  locacoes: {
    nome: 'Aluguéis e pedidos', ajuda: 'Situação, prazo, valores, caução e saída',
    aviso: 'O contrato em PDF não muda. Valor novo só vale para as contas que o app ainda vai criar.',
    lista: "select t.*, u.tipo as unidade_tipo, u.nome || ' - ' || p.nome as titulo, t.situacao as detalhe from locacoes t join unidades u on u.id = t.unidade_id join usuarios p on p.id = t.inquilino_id",
    campos: [
      ['situacao', 'Situação', 'opcao', { obrig, opcoes: { documentos: 'Enviando documentos', analise: 'Pedido em análise', assinar: 'Esperando assinar', conferir: 'Contrato para conferir', ativa: 'Alugado', recusada: 'Não aprovado', encerrada: 'Encerrado' } }],
      ['inicio', 'Início', 'data'],
      ['dia_vencimento', 'Dia do vencimento', 'inteiro', { ver, ajuda: 'Vazio: no mesmo dia do início.' }],
      ['meses', 'Prazo total em meses', 'inteiro'],
      ['valor_centavos', 'Aluguel por mês (R$)', 'dinheiro'],
      ['caucao_centavos', 'Caução (R$)', 'dinheiro'],
      ['multa_centavos', 'Multa cheia por sair antes (R$)', 'dinheiro'],
      ['cota_kwh', 'Luz incluída por mês (kWh)', 'inteiro', { ajuda: 'Vazio: não cobra luz.' }],
      ['quer_renovar', 'Quer renovar?', 'opcao', { opcoes: { sim: 'Sim', nao: 'Não' } }],
      ['encerrada_em', 'Dia da saída', 'data'],
      ['saldo_saida_centavos', 'Saldo do acerto de saída', 'dinheiro', { ver }],
      ['devolvido_em', 'Dia em que o caução foi devolvido', 'data'],
      ['motivo', 'Recado para a pessoa', 'longo'],
    ],
  },
  cobrancas: {
    nome: 'Cobranças', ajuda: 'Vencimento, valor, situação e pagamento',
    lista: `select t.*, t.descricao as titulo, ${DE_QUEM} as detalhe from cobrancas t ${PESSOA}`,
    campos: [
      ['tipo', 'Tipo', 'opcao', { ver, opcoes: { aluguel: 'Aluguel', caucao: 'Caução', acerto: 'Acerto', luz: 'Luz' } }],
      ['descricao', 'Descrição', 'texto', { obrig }],
      ['vencimento', 'Vencimento', 'data', { obrig }],
      ['valor_centavos', 'Valor cobrado (R$)', 'dinheiro', { obrig }],
      ['situacao', 'Situação', 'opcao', { obrig, opcoes: { aberta: 'Aberta', paga: 'Paga', cancelada: 'Cancelada' }, ajuda: 'Se não for "Paga", os dados do pagamento são apagados.' }],
      ['paga_em', 'Dia do pagamento', 'data'],
      ['valor_pago_centavos', 'Valor recebido (R$)', 'dinheiro'],
      ['forma', 'Como pagou', 'texto'],
    ],
  },
  leituras: {
    nome: 'Leituras de luz', ajuda: 'Dia, número do medidor e consumo',
    aviso: 'A conta de luz já criada não muda sozinha. Se precisar, corrija o valor dela em Cobranças.',
    lista: `select t.*, t.preco::text as preco, ${DE_QUEM} as titulo, to_char(t.data, 'DD/MM/YYYY') as detalhe from leituras t ${PESSOA}`,
    campos: [
      ['data', 'Dia da leitura', 'data', { obrig }],
      ['medidor', 'Número do medidor', 'inteiro', { obrig }],
      ['usado', 'Usado no período (kWh)', 'inteiro', { obrig }],
      ['cota', 'Incluído no período (kWh)', 'inteiro', { obrig }],
      ['preco', 'Preço de cada kWh (R$)', 'decimal', { obrig }],
    ],
  },
  renovacoes: {
    nome: 'Renovações', ajuda: 'Prazo, valor e multa do novo prazo',
    aviso: 'O termo em PDF não muda. Depois de concluída, o que vale é o que está em Aluguéis e pedidos.',
    lista: `select t.*, ${DE_QUEM} as titulo, to_char(t.inicio, 'DD/MM/YYYY') as detalhe from renovacoes t ${PESSOA}`,
    campos: [
      ['situacao', 'Situação', 'opcao', { ver, opcoes: { assinar: 'Esperando assinar', conferir: 'Para conferir', ativa: 'Concluída', cancelada: 'Cancelada' } }],
      ['inicio', 'Início do novo prazo', 'data', { ver }],
      ['meses', 'Meses a mais', 'inteiro', { obrig }],
      ['valor_centavos', 'Aluguel novo (R$)', 'dinheiro', { obrig }],
      ['multa_centavos', 'Multa cheia (R$)', 'dinheiro', { obrig }],
      ['motivo', 'Recado para a pessoa', 'longo'],
    ],
  },
  reclamacoes: {
    nome: 'Problemas avisados', ajuda: 'O que a pessoa escreveu e a resposta',
    lista: `select t.*, t.assunto as titulo, ${DE_QUEM} as detalhe from reclamacoes t ${PESSOA}`,
    campos: [
      ['assunto', 'Assunto', 'texto', { obrig }],
      ['descricao', 'O que a pessoa escreveu', 'longo', { obrig }],
      ['situacao', 'Situação', 'opcao', { obrig, opcoes: { aberta: 'Aberta', andamento: 'Em andamento', resolvida: 'Resolvida' } }],
      ['resposta', 'Última resposta', 'longo', { ajuda: 'Corrige só a última. Vazio apaga a última, e a anterior volta a valer.' }],
    ],
  },
};
const campoDe = ([coluna, rotulo, tipo, mais]) => ({ coluna, rotulo, tipo, ...mais });

export function rotasAdmin(app, { q, tx, exige, centavos, numeros, hashSenha, SENHA }) {
  const admin = (req, _res, next) => { exige(req.eu, 'Entre com seu celular e senha.', 401); exige(req.eu.papel === 'admin', 'Só o administrador pode fazer isso.', 403); next(); };
  const tabela = (req) => { const t = Object.hasOwn(TABELAS, req.params.tabela) && TABELAS[req.params.tabela]; exige(t, 'Tabela não encontrada.', 404); return t; };
  const registro = async (t, id) => {
    const [r] = await q(`select * from (${t.lista}) x where id = $1`, [/^\d{1,9}$/.test(id) ? Number(id) : 0]);
    exige(r, 'Registro não encontrado.', 404);
    return r;
  };

  // Transforma o que veio da tela no valor da coluna. Vazio vira null.
  function ler(c, v) {
    const erro = (texto) => exige(false, `${c.rotulo}: ${texto}`, 400, c.coluna);
    if (typeof v === 'string') v = v.trim();
    if (v === '' || v === null || v === undefined) return c.obrig ? erro('não pode ficar vazio.') : c.coluna === 'descricao' ? '' : null;
    if (c.tipo === 'dinheiro') return centavos(v, c.rotulo);
    v = String(v);
    if (c.tipo === 'inteiro') return /^\d{1,8}$/.test(v) ? Number(v) : erro('escreva só um número inteiro.');
    if (c.tipo === 'decimal') return /^\d{1,2}([.,]\d{1,4})?$/.test(v) ? v.replace(',', '.') : erro('escreva um número, como 0,95.');
    if (c.tipo === 'data') return calc.dataValida(v) ? v : erro('confira o dia.');
    if (c.tipo === 'opcao') return Object.hasOwn(c.opcoes, v) ? v : erro('escolha uma opção da lista.');
    if (c.tipo === 'celular') return /^\d{10,11}$/.test(numeros(v)) ? numeros(v) : erro('faltam ou sobram números. São 10 ou 11, com o DDD.');
    if (c.tipo === 'cpf') return calc.cpfValido(numeros(v)) ? numeros(v) : erro('confira os números.');
    if (c.tipo === 'senha') return SENHA.test(v) ? v : erro('precisa ter 6 números.');
    return v.slice(0, c.tipo === 'longo' ? 1000 : 100);
  }

  // O que o banco sozinho não segura, e que deixaria o app com erro ou com conta repetida.
  async function conferir(nome, antes, novo, mudou) {
    const r = { ...antes, ...novo };
    if (nome === 'locacoes') {
      if (!['documentos', 'analise', 'recusada'].includes(r.situacao)) {
        for (const k of ['inicio', 'meses', 'valor_centavos', 'caucao_centavos', 'multa_centavos']) exige(r[k] !== null, 'Nessa situação, o aluguel precisa ter início, prazo, valor, caução e multa.', 400, k);
        exige(r.valor_centavos > 0, 'O aluguel precisa ser maior que zero.', 400, 'valor_centavos');
        exige(r.meses > r.meses_antes && r.meses <= 600, r.meses_antes ? `O prazo precisa ser maior que ${r.meses_antes} meses, porque este contrato já foi renovado.` : 'Confira o prazo em meses.', 400, 'meses');
        exige(r.unidade_tipo !== 'kitnet' || r.caucao_centavos <= r.valor_centavos * 3, 'Na kitnet, o caução pode ser de no máximo 3 aluguéis.', 400, 'caucao_centavos');
      }
      exige(r.situacao !== 'encerrada' || r.encerrada_em, 'Para encerrar, escreva o dia da saída.', 400, 'encerrada_em');
      if (mudou('inicio')) exige(!(await q("select 1 from cobrancas where locacao_id=$1 and tipo='aluguel' limit 1", [antes.id])).length, 'O início não pode mudar depois que o app criou aluguéis: eles sairiam repetidos, com outras datas.', 409, 'inicio');
    }
    if (nome === 'cobrancas') {
      if (['vencimento', 'valor_centavos', 'situacao'].some(mudou)) exige(!antes.asaas_id, 'Essa conta tem boleto no Asaas. Mude por lá, senão os dois ficam diferentes.', 409);
      if (mudou('vencimento')) exige(antes.tipo !== 'aluguel', 'O vencimento do aluguel não pode mudar: o app criaria outra conta no dia antigo.', 409, 'vencimento');
      if (r.situacao === 'paga') {
        exige(r.paga_em && r.paga_em <= calc.hoje(), 'Escreva o dia do pagamento. Não pode ser no futuro.', 400, 'paga_em');
        exige(r.valor_pago_centavos > 0, 'Escreva o valor recebido.', 400, 'valor_pago_centavos');
      } else {
        Object.assign(novo, { paga_em: null, valor_pago_centavos: null, forma: null });
        if (mudou('situacao')) Object.assign(novo, { informada_em: null, nao_caiu_em: null });
      }
      exige(r.valor_centavos > 0, 'O valor precisa ser maior que zero.', 400, 'valor_centavos');
    }
    if (nome === 'renovacoes') {
      exige(r.meses >= 1 && r.meses <= 60, 'Escreva o prazo em meses inteiros, de 1 a 60.', 400, 'meses');
      exige(r.valor_centavos > 0, 'O aluguel precisa ser maior que zero.', 400, 'valor_centavos');
    }
    if (nome === 'usuarios') exige(r.nome.length >= 3, 'Escreva o nome completo.', 400, 'nome');
  }

  // A última resposta mora em dois lugares: no problema e no histórico. Os dois ficam iguais.
  async function corrigirResposta(fn, id, texto) {
    const [ultima] = await fn('select id from respostas where reclamacao_id=$1 order by id desc limit 1', [id]);
    if (texto && ultima) await fn('update respostas set texto=$2 where id=$1', [ultima.id, texto]);
    else if (texto) await fn('insert into respostas (reclamacao_id, texto) values ($1,$2)', [id, texto]);
    else if (ultima) await fn('delete from respostas where id=$1', [ultima.id]);
    await fn('update reclamacoes set resposta=(select texto from respostas where reclamacao_id=$1 order by id desc limit 1) where id=$1', [id]);
  }

  app.get('/api/admin', admin, async (_req, res) => {
    const lista = [];
    for (const [id, t] of Object.entries(TABELAS)) lista.push({ id, nome: t.nome, ajuda: t.ajuda, total: (await q(`select count(*)::int as n from (${t.lista}) x`))[0].n });
    res.json(lista);
  });
  app.get('/api/admin/:tabela', admin, async (req, res) => {
    const t = tabela(req);
    const situacao = campoDe(t.campos.find(([c]) => c === 'situacao') ?? []);
    const linhas = await q(`select * from (${t.lista}) x order by id desc`);
    res.json({ nome: t.nome, linhas: linhas.map((r) => ({
      id: r.id, titulo: r.titulo, detalhe: [req.params.tabela === 'locacoes' ? null : r.detalhe, r.vencimento && `vence em ${calc.dataBR(r.vencimento)}`, situacao.opcoes?.[r.situacao]].filter(Boolean).join(', '),
      valor: r.valor_centavos ?? null,
    })) });
  });
  app.get('/api/admin/:tabela/:id', admin, async (req, res) => {
    const t = tabela(req), r = await registro(t, req.params.id);
    const campos = t.campos.map(campoDe);
    res.json({ titulo: r.titulo, aviso: t.aviso, campos, valores: Object.fromEntries(campos.map((c) => [c.coluna, r[c.coluna] ?? null])) });
  });
  // Só chega o que foi mudado na tela.
  app.put('/api/admin/:tabela/:id', admin, async (req, res) => {
    const nome = req.params.tabela, t = tabela(req), antes = await registro(t, req.params.id);
    const novo = {};
    for (const c of t.campos.map(campoDe)) if (!c.ver && Object.hasOwn(req.body ?? {}, c.coluna)) novo[c.coluna] = ler(c, req.body[c.coluna]);
    await conferir(nome, antes, novo, (k) => Object.hasOwn(novo, k) && novo[k] !== antes[k]);
    const senha = novo.nova_senha;
    delete novo.nova_senha;
    if (senha) Object.assign(novo, { senha_hash: await hashSenha(senha), erros: 0, bloqueado_ate: null });
    const colunas = Object.keys(novo);
    exige(colunas.length, 'Nada foi mudado.');
    try {
      await tx(async (fn) => {
        await fn(`update ${nome} set ${colunas.map((c, i) => `${c}=$${i + 2}`).join(', ')} where id=$1`, [antes.id, ...Object.values(novo)]);
        if (senha) await fn('delete from sessoes where usuario_id=$1', [antes.id]);
        if (nome === 'reclamacoes' && Object.hasOwn(novo, 'resposta') && novo.resposta !== antes.resposta) await corrigirResposta(fn, antes.id, novo.resposta);
      });
    } catch (e) {
      const repetido = { usuarios: 'Esse celular já é de outra pessoa.', locacoes: 'Essa unidade já tem outro aluguel ou pedido em andamento.', cobrancas: 'Já existe uma conta desse tipo com esse vencimento.' }[nome];
      if (e.code === '23505') exige(false, repetido ?? 'Já existe um registro igual a esse.', 409);
      if (/^2[23]/.test(e.code ?? '')) exige(false, 'O banco não aceitou esses valores. Confira os campos.');
      throw e;
    }
    res.json({ ok: true, aviso: nome === 'usuarios' && antes.papel === 'gestor' && novo.celular && novo.celular !== antes.celular
      ? 'Mude também GESTOR_CELULAR na hospedagem, com este mesmo número. Se ela ficar com o número antigo, o app cria outro gestor quando ligar.' : null });
  });
}
