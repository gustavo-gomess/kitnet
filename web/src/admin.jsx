import { useState } from 'react';
import { api, centavos, cpfBR, dataBR, foneBR, reais, semCentavos } from './api.js';
import { Botao, Campo, Carregando, Confirmar, Erro, Tela, useAcao, useDados } from './ui.jsx';
import { CampoSenha } from './publico.jsx';

export function Inicio({ sair }) {
  const [d, r, erro] = useDados('/admin');
  if (!d) return <Tela titulo="Configurador"><Carregando erro={erro} tentar={r} /></Tela>;
  return <Tela titulo="Configurador">
    <p className="caixa atencao">Aqui você muda o banco direto. Vale na hora para todo mundo, e o app não avisa ninguém.</p>
    <a className="botao claro" href="#/gestao">Ver acompanhamento e gráficos</a>
    <h2>Registros</h2>
    <ul className="lista">{d.map((t) => <li key={t.id}><a href={`#/tabela/${t.id}`}><span>{t.nome}<small>{t.ajuda}</small></span><b>{t.total}</b></a></li>)}</ul>
    <h2>Configuração</h2>
    <a className="botao claro" href="#/unidades">Kitnets e boxes</a>
    <a className="botao claro" href="#/dados">Dados do dono e Pix</a>
    <a className="botao claro" href="#/modelos">Texto dos contratos</a>
    <a className="botao claro" href="#/guia">Aprender a usar</a>
    <Confirmar tipo="link" botao="Sair do app" pergunta="Quer sair do app?" sim="Sim, sair" acao={sair}><p>Para voltar, você vai precisar do celular e da senha.</p></Confirmar>
  </Tela>;
}

const simples = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export function Tabela({ tabela }) {
  const [d, r, erro] = useDados(`/admin/${tabela}`);
  const [busca, setBusca] = useState('');
  if (!d) return <Tela voltar="#/"><Carregando erro={erro} tentar={r} /></Tela>;
  const lista = d.linhas.filter((x) => simples(`${x.titulo} ${x.detalhe}`).includes(simples(busca.trim())));
  return <Tela titulo={d.nome} voltar="#/">
    {d.linhas.length > 8 && <Campo rotulo="Procurar" placeholder="Nome, unidade, situação" value={busca} onChange={(e) => setBusca(e.target.value)} />}
    {!lista.length && <p>{d.linhas.length ? 'Nada encontrado. Tente outra palavra.' : 'Nenhum registro ainda.'}</p>}
    {lista.length > 0 && <ul className="lista">{lista.map((x) => <li key={x.id}><a href={`#/registro/${tabela}/${x.id}`}><span>{x.titulo}<small>{x.detalhe}</small></span>{x.valor !== null && <b>{reais(x.valor)}</b>}</a></li>)}</ul>}
  </Tela>;
}

// Do banco para a tela, e de volta.
const mostrar = (c, v) => (v === null ? '' : c.tipo === 'dinheiro' ? semCentavos(v) : c.tipo === 'decimal' ? String(Number(v)).replace('.', ',') : c.tipo === 'celular' ? foneBR(v) : c.tipo === 'cpf' ? cpfBR(v) : String(v));
const ler = (c, v) => (c.tipo === 'dinheiro' && v.trim() ? centavos(v) || (centavos(v) === 0 ? 0 : 'errado') : v);
const soVer = (c, v) => (v === null ? '-' : c.tipo === 'dinheiro' ? reais(v) : c.tipo === 'data' ? dataBR(v) : c.opcoes?.[v] ?? v);
// O que foi digitado, escrito para a pessoa ler antes de salvar.
const naFrase = (c, v) => (v === '' ? 'vazio' : c.tipo === 'data' ? dataBR(v) : c.opcoes?.[v] ?? v);

export function Registro({ tabela, id }) {
  const [d, r, erro] = useDados(`/admin/${tabela}/${id}`);
  if (!d) return <Tela voltar={`#/tabela/${tabela}`}><Carregando erro={erro} tentar={r} /></Tela>;
  return <Form d={d} tabela={tabela} id={id} recarregar={r} />;
}
function Form({ d, tabela, id, recarregar }) {
  const original = Object.fromEntries(d.campos.map((c) => [c.coluna, mostrar(c, d.valores[c.coluna])]));
  const [f, setF] = useState({});
  const [salvo, setSalvo] = useState(null);
  const a = useAcao();
  const valor = (c) => f[c.coluna] ?? original[c.coluna];
  const mudados = d.campos.filter((c) => !c.ver && valor(c) !== original[c.coluna]);
  const mudar = (c, v) => { setSalvo(null); setF({ ...f, [c.coluna]: v }); };
  const campo = (c) => {
    const p = { key: c.coluna, rotulo: c.rotulo, ajuda: c.ajuda, erro: a.erroDe(c.coluna), value: valor(c) };
    if (c.tipo === 'opcao') return <label key={c.coluna} className="campo"><span>{c.rotulo}</span>{c.ajuda && <small>{c.ajuda}</small>}<select value={p.value} onChange={(e) => mudar(c, e.target.value)}>{!c.obrig && <option value="">Sem resposta</option>}{Object.entries(c.opcoes).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</select><Erro>{p.erro}</Erro></label>;
    const { key, ...resto } = p;
    if (c.tipo === 'senha') return <CampoSenha key={key} {...resto} autoComplete="new-password" mudar={(v) => mudar(c, v)} />;
    return <Campo key={key} {...resto} linhas={c.tipo === 'longo' ? 4 : undefined} type={c.tipo === 'data' ? 'date' : 'text'} autoComplete="off"
      inputMode={['inteiro', 'celular', 'cpf'].includes(c.tipo) ? 'numeric' : ['dinheiro', 'decimal'].includes(c.tipo) ? 'decimal' : undefined}
      onChange={(e) => mudar(c, c.tipo === 'celular' ? foneBR(e.target.value) : c.tipo === 'cpf' ? cpfBR(e.target.value) : e.target.value)} />;
  };
  const fixos = d.campos.filter((c) => c.ver);
  return <Tela titulo={d.titulo} voltar={`#/tabela/${tabela}`}>
    {d.aviso && <p className="caixa atencao">{d.aviso}</p>}
    {fixos.length > 0 && <ul className="lista">{fixos.map((c) => <li key={c.coluna}><span>{c.rotulo}</span><b>{soVer(c, d.valores[c.coluna])}</b></li>)}</ul>}
    <form style={{ marginTop: 18 }} onSubmit={(e) => { e.preventDefault(); if (mudados.length) a.fazer(async () => {
      const x = await api(`/admin/${tabela}/${id}`, { metodo: 'PUT', corpo: Object.fromEntries(mudados.map((c) => [c.coluna, ler(c, valor(c))])) });
      await recarregar(); setF({}); setSalvo(x);
    }); }}>
      {d.campos.filter((c) => !c.ver).map(campo)}
      {mudados.length > 0 && <div className="caixa"><b>Vai mudar:</b>{mudados.map((c) => <p key={c.coluna}>{`${c.rotulo}${c.tipo === 'senha' || c.tipo === 'longo' ? '' : `: de ${naFrase(c, original[c.coluna])} para ${naFrase(c, valor(c))}`}`}</p>)}</div>}
      {tabela === 'cobrancas' && original.situacao === 'paga' && valor({ coluna: 'situacao' }) !== 'paga' && <p className="caixa atencao">O dia, o valor e a forma do pagamento vão ser apagados.</p>}
      <Botao type="submit" ocupado={a.ocupado} disabled={a.ocupado || !mudados.length}>Salvar</Botao>
      {salvo && <p className="bom" role="status">Salvo.</p>}{salvo?.aviso && <p className="caixa atencao">{salvo.aviso}</p>}
      <Erro>{a.erroGeral}</Erro>
    </form>
  </Tela>;
}
