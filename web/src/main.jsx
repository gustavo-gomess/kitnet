import { useCallback, useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api } from './api.js';
import { Carregando, Confirmar, Protegido, Tela, marcarPosicao, trocarPor } from './ui.jsx';
import * as P from './publico.jsx';
import * as I from './inquilino.jsx';
import * as G from './gestor.jsx';
import * as A from './admin.jsx';
import { Etapas, Gasto, Gastos, Gestao } from './gestao.jsx';
import { FaixaDoGuia, Guia } from './guia.jsx';
import './estilo.css';

const ler = () => location.hash.replace(/^#\/?/, '').split('/');

function App() {
  const [rota, setRota] = useState(ler);
  const [s, setS] = useState(null);
  const [erro, setErro] = useState('');
  const [caiu, setCaiu] = useState(false);
  const gestor = useRef(false);
  gestor.current = ['gestor', 'admin'].includes(s?.eu?.papel);
  const buscar = useCallback(() => api('/eu').then((x) => { setS(x); setErro(''); }, (e) => setErro(e.message)), []);
  useEffect(() => { buscar(); const f = () => { marcarPosicao(gestor.current); setRota(ler()); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, [buscar]);
  // A sessão acabou (senha trocada em outro aparelho, por exemplo): sem isto, toda tela mostraria só um erro.
  useEffect(() => { const f = () => { setCaiu(true); buscar(); }; addEventListener('sessao-caiu', f); return () => removeEventListener('sessao-caiu', f); }, [buscar]);
  if (!s) return <Tela><Carregando erro={erro} tentar={buscar} /></Tela>;

  const { eu, dono } = s;
  const [tela, a, b, c] = rota;
  const sair = async () => { await api('/sair', { corpo: {} }).catch(() => {}); await buscar(); setCaiu(false); trocarPor('#/ver'); };

  // Primeiro acesso de quem cuida: o guia abre no lugar do início.
  const guia = (['gestor', 'admin'].includes(eu?.papel)) && (tela === 'guia' || (!eu.guia && !tela)) && <Guia key={a ?? 0} eu={eu} n={Number(a) || Number(eu.guia) || 1} mudou={buscar} />;
  if (guia) return guia;
  const faixa = eu?.guia && eu.guia !== 'fim' && ['', 'dados', 'unidades', 'editar'].includes(tela) && <FaixaDoGuia eu={eu} />;
  if (eu?.papel === 'gestor') {
    const telas = { unidades: <G.Unidades />, editar: <G.EditarUnidade key={a} id={a} nova={b === 'salva'} endereco={b === 'endereco'} />, locacoes: <G.Locacoes />, morador: <G.Morador />, locacao: <G.Locacao key={a} id={a} />, mais: <G.Mais sair={sair} />, chamados: <G.Chamados />, vistoria: <G.Vistoria key={a} id={a} />, relatorio: <G.Relatorio key={a} inicial={a} />, gestao: <Gestao />, etapas: <Etapas />, gastos: <Gastos />, gasto: <Gasto key={a} id={a} />, luz: <G.Luz />, dados: <G.Dados key="d" />, modelos: <G.Dados key="m" modelos />, senha: <G.TrocarSenha />, avisos: <G.Avisos />, copia: <G.Copia />, lerrenovacao: <I.LerContrato id={a} pai={`#/locacao/${a}`} renovar />, arquivo: <G.Arquivo key={a} id={a} tipo={b} conta={c} />, lercontrato: <I.LerContrato id={a} pai={`#/locacao/${a}`} /> };
    const aba = { unidades: 1, editar: 1, locacoes: 2, morador: 2, locacao: 2, gestao: 3, etapas: 3, gastos: 3, gasto: 3, relatorio: 3, mais: 4, chamados: 4, luz: 4, dados: 4, modelos: 4, senha: 4, avisos: 4, copia: 4, lercontrato: 2, lerrenovacao: 2, vistoria: 2, arquivo: ['problema', 'comprovante'].includes(b) ? 0 : 2 }[tela] ?? 0;
    return <div className="com-abas">{faixa}{telas[tela] ?? <G.Painel eu={eu} />}
      <nav>{[['#/', 'Início'], ['#/unidades', 'Unidades'], ['#/locacoes', 'Aluguéis'], ['#/gestao', 'Gestão'], ['#/mais', 'Mais']].map(([h, t], i) => <a key={h} href={h} aria-current={i === aba ? 'page' : undefined}>{t}</a>)}</nav></div>;
  }
  if (eu?.papel === 'admin') {
    const telas = { gestao: <Gestao admin />, tabela: <A.Tabela key={a} tabela={a} />, registro: <A.Registro key={`${a}-${b}`} tabela={a} id={b} />, locacao: <A.Registro key={a} tabela="locacoes" id={a} />, unidades: <G.Unidades voltar="#/" />, editar: <G.EditarUnidade key={a} id={a} nova={b === 'salva'} />, dados: <G.Dados key="d" titulo="Dados do dono e Pix" />, modelos: <G.Dados key="m" modelos /> };
    return <>{faixa}{telas[tela] ?? <A.Inicio sair={sair} />}</>;
  }
  const abertas = { ver: a ? <P.Lista key={a} tipo={a} eu={eu} /> : <P.Escolher eu={eu} />, unidade: <P.Unidade key={a} id={a} eu={eu} />, conta: <P.Conta unidade={a} aoEntrar={buscar} />, entrar: <P.Entrar unidade={a} dono={dono} aoEntrar={buscar} />, seusdados: <P.SeusDados dono={dono} /> };
  if (!eu) return abertas[tela] ?? (caiu ? <P.Entrar dono={dono} aoEntrar={buscar} caiu /> : <P.Escolher />);
  const dele = { ver: abertas.ver, unidade: abertas.unidade, seusdados: abertas.seusdados, pedido: <I.Pedido key={a} id={a} passo={b} trocar={!!c} />, contrato: <I.Contrato key={a} id={a} passo={b} dono={dono} />, renovar: <I.Contrato key={`r${a}`} id={a} passo={b} dono={dono} renovar />, lercontrato: <I.LerContrato id={a} />, lerrenovacao: <I.LerContrato id={a} renovar />, pagar: <I.Pagar key={b} loc={a} id={b} dono={dono} />, comprovante: <I.MandarComprovante key={b} id={b} />, pagamentos: <I.Pagamentos id={a} />, meucontrato: <I.MeuContrato id={a} dono={dono} />, vistoria: <I.Vistoria id={a} />, sair: <I.AvisarSaida key={`s${a}`} id={a} />, reclamar: <I.Reclamar key={a} id={a} passo={b} />, senha: <G.TrocarSenha voltar="#/" ajuda="Não lembra? Fale com o dono, e ele cria outra para você." /> };
  return dele[tela] ?? <><I.Inicio eu={eu} dono={dono} /><div className="sair"><a className="botao link" href="#/senha">Trocar minha senha</a><Confirmar tipo="link" botao="Sair do app" pergunta="Quer mesmo sair?" sim="Sim, sair" acao={sair}><p>Para entrar de novo, você vai precisar do seu celular e da sua senha. Seus pedidos e aluguéis continuam aqui.</p></Confirmar></div></>;
}

createRoot(document.getElementById('app')).render(<Protegido><App /></Protegido>);
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js').catch(() => {});
