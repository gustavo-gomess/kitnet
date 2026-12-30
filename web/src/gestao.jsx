// Gestão: o acompanhamento do negócio, com gráficos. Só mostra; nada aqui muda os aluguéis.
import { useState } from 'react';
import { dias } from '../../server/calculos.js';
import { dataBR, hoje, reais } from './api.js';
import { Carregando, Tela, useDados, useRascunho } from './ui.jsx';

const doMes = (m, f) => new Date(`${m}-15T12:00:00`).toLocaleDateString('pt-BR', f);
const mesBR = (m) => doMes(m, { month: 'long', year: 'numeric' });
const mesCurto = (m) => doMes(m, { month: 'short' }).slice(0, 3);
const soma = (l, k) => l.reduce((t, x) => t + x[k], 0);

// O topo do gráfico: o primeiro número redondo que cabe o maior valor.
export function topo(maior) {
  if (maior <= 0) return 1;
  const base = 10 ** Math.floor(Math.log10(maior));
  return [1, 2, 4, 6, 8, 10].map((n) => n * base).find((n) => n >= maior);
}
const eixo = (c) => (c >= 100_000 ? `${String(c / 100_000).replace('.', ',')} mil` : String(c / 100).replace('.', ','));

// Colunas por mês. O mês tocado aparece por extenso embaixo, no lugar da caixinha que segue o mouse.
export function Colunas({ titulo, explica, linhas, series, soma: rotuloSoma, maximo, valor = reais, noEixo = eixo, atual, rodape }) {
  const [tocado, setTocado] = useRascunho(`mes-${titulo}`, null); // abrir o relatório e voltar mantém o mês
  const [comMouse, setComMouse] = useState(null);
  const escolhido = linhas.findIndex((l) => l.mes === (comMouse ?? tocado));
  const n = escolhido >= 0 ? escolhido : atual ? linhas.length - 1 : 0;
  const total = (l) => series.reduce((t, s) => t + l[s.campo], 0);
  const alto = maximo ?? topo(Math.max(...linhas.map(total)));
  const nome = (l) => `${mesBR(l.mes)}${atual && l === linhas.at(-1) ? ', até hoje' : ''}`;
  return <section className="grafico" aria-label={titulo}><h2>{titulo}</h2>{explica && <p>{explica}</p>}{linhas.length > 1 && <p>Toque em uma coluna para ver o mês.</p>}
    {series.length > 1 && <ul className="legenda">{series.map((s) => <li key={s.campo}><i className="cor" style={{ background: s.cor }} />{s.nome}</li>)}</ul>}
    <div className="area">
      {[1, 0.5].filter((k) => !maximo || Number.isInteger(alto * k)).map((k) => <div key={k} className="linha-y" style={{ bottom: `${100 * k}%` }}><small>{noEixo(alto * k)}</small></div>)}
      <div className="colunas" onPointerLeave={() => setComMouse(null)}>{linhas.map((l, i) => <button type="button" key={l.mes} aria-pressed={i === n} aria-label={`${nome(l)}: ${series.map((s) => `${series.length > 1 ? `${s.nome} ` : ''}${valor(l[s.campo])}`).join(', ')}`}
        onClick={() => setTocado(l.mes)} onPointerEnter={(e) => e.pointerType === 'mouse' && setComMouse(l.mes)}>
        {[...series].reverse().filter((s) => l[s.campo] > 0).map((s) => <i key={s.campo} style={{ height: `${(100 * l[s.campo]) / alto}%`, background: s.cor }} />)}</button>)}</div>
    </div>
    <div className="meses" aria-hidden="true">{linhas.map((l, i) => <span key={l.mes} className={i === n ? 'este' : ''}>{(linhas.length <= 6 || (linhas.length - 1 - i) % 2 === 0) && mesCurto(l.mes)}</span>)}</div>
    <div className="detalhe" aria-live="polite"><b>{nome(linhas[n])}</b>{series.map((s) => <p key={s.campo}><span>{series.length > 1 && <i className="cor" style={{ background: s.cor }} />}{s.nome}</span><b>{valor(linhas[n][s.campo])}</b></p>)}{rotuloSoma && <p><span>{rotuloSoma}</span><b>{valor(total(linhas[n]))}</b></p>}{rodape?.(linhas[n])}</div>
    <details><summary>Ver todos os meses em números</summary><table className="tabela"><thead><tr><th>Mês</th>{series.map((s) => <th key={s.campo}>{s.nome}</th>)}</tr></thead>
      <tbody>{linhas.map((l) => <tr key={l.mes}><th scope="row">{mesCurto(l.mes)}/{l.mes.slice(2, 4)}</th>{series.map((s) => <td key={s.campo}>{valor(l[s.campo])}</td>)}</tr>)}</tbody></table></details>
  </section>;
}

const Opcoes = ({ nome, opcoes, valor, mudar }) => <div className="duas tres" role="radiogroup" aria-label={nome}>{opcoes.map(([k, t]) => <button type="button" role="radio" key={k} aria-checked={valor === k} className={valor === k ? 'ativo' : ''} onClick={() => mudar(k)}>{t}</button>)}</div>;
const Pessoas = ({ lista, lado, texto }) => <ul className="lista">{lista.map((l) => <li key={l.id}><a href={`#/locacao/${l.id}`}><span>{l.inquilino}<small>{texto(l)}</small></span><b>{lado?.(l)} ›</b></a></li>)}</ul>;

function Dinheiro({ d, admin }) {
  const fechados = d.meses.slice(0, -1);
  const media = (l) => <b>{reais(soma(l, 'recebido') / l.length)}</b>;
  const base = 'Aqui, cada conta de aluguel e luz fica no mês em que venceu, mesmo que tenha sido paga depois. Por isso os valores são diferentes do gráfico de cima.';
  const venceu = fechados.reduce((t, m) => t + m.em_dia + m.com_atraso + m.sem_pagar, 0);
  return <>
    {d.devedores.length > 0 ? <><h2>Quem está atrasado</h2><p>Os valores já têm multa e juros.</p><Pessoas lista={d.devedores} texto={(l) => `${l.unidade}${l.saiu ? '. Já saiu' : ''}`} lado={(l) => reais(l.valor)} /></> : <p className="bom">Ninguém está atrasado.</p>}
    <Colunas atual titulo="Recebido por mês" linhas={d.meses} series={[{ campo: 'recebido', nome: 'Recebido', cor: 'var(--dado)' }]}
      explica={fechados.length >= 6 ? <>Nos últimos 3 meses completos entrou, em média, {media(fechados.slice(-3))} por mês. Nos 3 anteriores, {media(fechados.slice(-6, -3))}.</> : fechados.length > 0 ? <>Média de {media(fechados)} por mês, sem contar o mês atual.</> : 'Não conta o caução, porque ele é um dinheiro guardado.'}
      rodape={(m) => !admin && <a href={`#/relatorio/${m.mes}`}>Ver quem pagou em {doMes(m.mes, { month: 'long' })}{'\u00a0'}›</a>} />
    <Colunas atual titulo="Pagam em dia?" soma="Venceu no mês" linhas={d.meses} explica={venceu > 0 ? <>Nos meses completos, <b>{Math.round((100 * soma(fechados, 'em_dia')) / venceu)}%</b> do que venceu foi pago até o dia. {base}</> : base}
      series={[{ campo: 'em_dia', nome: 'Pago em dia', cor: 'var(--dado)' }, { campo: 'com_atraso', nome: 'Pago com atraso', cor: 'var(--atraso)' }, { campo: 'sem_pagar', nome: 'Falta pagar', cor: 'var(--falta)' }]} />
    {d.caucoes > 0 && <p className="caixa">Você guarda <b>{reais(d.caucoes)}</b> de caução. Esse dinheiro volta para as pessoas quando elas saírem, então não conte com ele.</p>}
  </>;
}

function Ocupacao({ d }) {
  const maior = Math.max(1, ...d.unidades.map((u) => u.recebido));
  return <>
    {d.vazias.length > 0 ? <><h2>Sem aluguel agora</h2><p>Alugando {d.vazias.length === 1 ? 'esta' : `estas ${d.vazias.length}`}, entram mais <b>{reais(soma(d.vazias, 'valor'))}</b> por mês.</p>
      <ul className="lista">{d.vazias.map((u) => <li key={u.id}><a href={`#/editar/${u.id}`}><span>{u.nome}<small>{u.pedido ? 'Tem pedido em andamento' : !u.desde ? 'Ainda sem nenhum aluguel no app' : dias(u.desde, hoje()) < 1 ? 'Livre desde hoje' : `Livre há ${dias(u.desde, hoje())} ${dias(u.desde, hoje()) === 1 ? 'dia' : 'dias'}`}</small></span><b>{reais(u.valor)} ›</b></a></li>)}</ul></> : <p className="bom">Tudo alugado.</p>}
    <Colunas atual titulo="Alugadas por mês" explica={`Quantas das ${d.total} estavam alugadas no fim de cada mês.`} linhas={d.meses} maximo={Math.max(d.total, ...d.meses.map((m) => m.alugadas))} valor={(n) => String(n)} noEixo={String} series={[{ campo: 'alugadas', nome: 'Alugadas', cor: 'var(--dado)' }]} />
    <h2>Recebido por unidade</h2><p>{d.meses.length === 1 ? 'Neste mês.' : `Nos últimos ${d.meses.length} meses.`}</p>
    <ul className="lista">{d.unidades.map((u) => <li key={u.id}><a className="barra" href={`#/editar/${u.id}`}><span>{u.nome}<small>Alugada em {u.meses} de {d.meses.length} {d.meses.length === 1 ? 'mês' : 'meses'}</small></span><b>{reais(u.recebido)}</b>{u.recebido > 0 && <i style={{ width: `${(100 * u.recebido) / maior}%` }} />}</a></li>)}</ul>
  </>;
}

const Proximos = ({ d }) => <>
  {soma(d.proximos, 'contrato') + soma(d.proximos, 'se_renovar') > 0 && <Colunas titulo="Aluguéis dos próximos 6 meses" soma="Total, se todos continuarem" explica="O que vai vencer, se ninguém sair antes. A parte cinza depende de a pessoa continuar depois do fim do contrato." linhas={d.proximos}
    series={[{ campo: 'contrato', nome: 'Dentro do contrato', cor: 'var(--dado)' }, { campo: 'se_renovar', nome: 'Só se continuar', cor: 'var(--talvez)' }]} />}
  {d.terminam.length > 0 ? <><h2>Contratos no fim do prazo</h2><p>Já terminaram ou terminam em até 60 dias. Toque para renovar ou combinar a saída.</p><Pessoas lista={d.terminam} texto={(l) => `${l.unidade}. ${l.fim < hoje() ? 'Terminou' : 'Termina'} em ${dataBR(l.fim)}`} /></> : <p className="bom">Nenhum contrato termina nos próximos 60 dias.</p>}
</>;

export function Gestao({ admin }) {
  const [tipo, setTipo] = useRascunho('gestao-tipo', '');
  const [parte, setParte] = useRascunho('gestao-parte', 'dinheiro');
  return <Tela titulo="Gestão" voltar={admin && '#/'}>
    <Opcoes nome="O que mostrar" opcoes={[['', 'Tudo'], ['kitnet', 'Kitnets'], ['box', 'Boxes']]} valor={tipo} mudar={setTipo} />
    <Numeros key={tipo} tipo={tipo} parte={parte} setParte={setParte} admin={admin} />
    {!admin && <><h2>Guardar ou mandar</h2><a className="botao claro" href="#/relatorio">Relatório da contadora</a>
      <h2>Sobre o app</h2><a className="botao claro" href="#/etapas">O que já funciona e o que pode vir depois</a></>}
  </Tela>;
}
function Numeros({ tipo, parte, setParte, admin }) {
  const [d, r, erro] = useDados(`/evolucao${tipo && `?tipo=${tipo}`}`);
  if (!d) return <Carregando erro={erro} tentar={r} />;
  if (!d.meses.length) return <p className="caixa">Os números e os gráficos aparecem aqui quando o primeiro aluguel começar.</p>;
  const [antes, agora] = [d.meses.at(-2), d.meses.at(-1)];
  return <>
    <div className="numeros"><div><small>Recebido neste mês</small><b>{reais(agora.recebido)}</b>{antes && <small>Mês passado: {reais(antes.recebido)}</small>}</div>
      <div><small>Ainda vence neste mês</small><b>{reais(d.a_vencer)}</b></div>
      <div className={d.atrasado ? 'ruim' : ''}><small>Atrasado</small><b>{reais(d.atrasado)}</b>{d.devedores.length > 0 && <small>{d.devedores.length} {d.devedores.length === 1 ? 'pessoa' : 'pessoas'}</small>}</div>
      <div><small>Alugadas</small><b>{d.alugadas} de {d.total}</b><small>{reais(d.por_mes)} por mês</small></div></div>
    <h2>Ver gráficos de</h2><Opcoes nome="Gráficos" opcoes={[['dinheiro', 'Dinheiro'], ['ocupacao', 'Ocupação'], ['proximos', 'Futuro']]} valor={parte} mudar={setParte} />
    {parte === 'dinheiro' ? <Dinheiro d={d} admin={admin} /> : parte === 'ocupacao' ? <Ocupacao d={d} /> : <Proximos d={d} />}
    {!tipo && <a className="botao claro" href="/api/evolucao?formato=pdf" download>Baixar este acompanhamento em PDF</a>}
  </>;
}

const FUNCIONA = [
  ['Aluguel pelo celular', 'A pessoa escolhe a kitnet ou o box, manda os documentos e assina o contrato.'],
  ['Pagamentos', 'Pix com o valor certo, multa e juros por atraso, e você confirma o que recebeu.'],
  ['Luz', 'Você anota o medidor, e o app cobra só o que passar da cota.'],
  ['Problemas', 'A pessoa avisa com foto, e você responde.'],
  ['Renovação e saída', 'Contrato novo, aviso do dia da saída, multa proporcional e a conta do caução.'],
  ['Fotos da entrada e da saída', 'Mostram como a kitnet ou o box estava, para combinar os consertos.'],
  ['Gestão', 'Gráficos, quem está atrasado, contratos no fim e o relatório da contadora.'],
];
// Sem preço aqui: o valor de cada item é combinado fora do app.
const DEPOIS = [
  ['Pagamento confirmado sozinho', 'O app gera boleto e Pix, e marca como pago quando o dinheiro cai.', 'Precisa de uma conta no Asaas, uma empresa de cobrança que cobra por pagamento. O app já está preparado.', 'automatico'],
  ['Avisos sozinhos no WhatsApp', 'Conta vencendo, atraso, contrato e o seu resumo do dia, sem você tocar em nada.', 'Precisa de um chip só para isso e de uma conta na Meta, a dona do WhatsApp, que cobra por mensagem. O app já está preparado.', 'zap'],
  ['Gastos e lucro', 'Anotar consertos, água, internet e impostos, e ver quanto sobra de cada unidade.', 'Precisa ser desenvolvido.'],
  ['Assinatura dentro do app', 'A pessoa assina sem sair do app e sem baixar arquivo.', 'Precisa ser desenvolvido e usa um serviço pago de assinatura.'],
  ['Reajuste do aluguel', 'O app lembra a data e sugere o valor novo pelo índice do contrato.', 'Precisa ser desenvolvido. Antes, o advogado define a regra.'],
  ['Mais pessoas cuidando', 'Um acesso para o zelador e outro para a contadora, cada um vendo só a sua parte.', 'Precisa ser desenvolvido.'],
];
export function Etapas() {
  const [d] = useDados('/painel');
  return <Tela titulo="O que já funciona e o que pode vir depois" voltar="#/gestao">
    <h2>Já funciona: primeira etapa</h2>
    <ul className="lista">{FUNCIONA.map(([t, x]) => <li key={t}><span><b>{t}</b><small>{x}</small></span></li>)}</ul>
    <h2>Pode vir depois: próxima etapa</h2><p>Estes itens não fazem parte da primeira etapa. Cada um é combinado e tem um valor à parte.</p>
    {DEPOIS.map(([t, x, falta, chave]) => <div key={t} className="cartao"><p><b>{t}</b></p><p>{x}</p>{d?.[chave] ? <p className="bom">Já está ligado.</p> : <p className="miudo">{falta}</p>}</div>)}
    <p>Gostou de algum? Fale com quem cuida do seu app.</p>
  </Tela>;
}
