import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { api } from './api.js';
import { Carregando, Tela, ir } from './ui.jsx';
import * as P from './publico.jsx';
import * as I from './inquilino.jsx';
import * as G from './gestor.jsx';
import './estilo.css';

const ler = () => location.hash.replace(/^#\/?/, '').split('/');

function App() {
  const [rota, setRota] = useState(ler);
  const [s, setS] = useState(null);
  const [erro, setErro] = useState('');
  const buscar = useCallback(() => api('/eu').then((x) => { setS(x); setErro(''); }, (e) => setErro(e.message)), []);
  useEffect(() => { buscar(); const f = () => { setRota(ler()); scrollTo(0, 0); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, [buscar]);
  if (!s) return <Tela><Carregando erro={erro} tentar={buscar} /></Tela>;

  const { eu, dono } = s;
  const [tela, a, b] = rota;
  const sair = async () => { await api('/sair', { corpo: {} }).catch(() => {}); await buscar(); ir('#/ver'); };

  if (eu?.papel === 'gestor') {
    const telas = { unidades: <G.Unidades />, editar: <G.EditarUnidade key={a} id={a} />, locacoes: <G.Locacoes />, locacao: <G.Locacao key={a} id={a} />, mais: <G.Mais sair={sair} />, chamados: <G.Chamados />, relatorio: <G.Relatorio />, luz: <G.Luz />, dados: <G.Dados key="d" />, modelos: <G.Dados key="m" modelos /> };
    const aba = { unidades: 1, editar: 1, locacoes: 2, locacao: 2, mais: 3, chamados: 3, luz: 3, relatorio: 3, dados: 3, modelos: 3 }[tela] ?? 0;
    return <div className="com-abas">{telas[tela] ?? <G.Painel eu={eu} />}
      <nav>{[['#/', 'Início'], ['#/unidades', 'Unidades'], ['#/locacoes', 'Aluguéis'], ['#/mais', 'Mais']].map(([h, t], i) => <a key={h} href={h} aria-current={i === aba ? 'page' : undefined}>{t}</a>)}</nav></div>;
  }
  const abertas = { ver: a ? <P.Lista key={a} tipo={a} /> : <P.Escolher eu={eu} />, unidade: <P.Unidade key={a} id={a} eu={eu} />, conta: <P.Conta unidade={a} aoEntrar={buscar} />, entrar: <P.Entrar unidade={a} dono={dono} aoEntrar={buscar} /> };
  if (!eu) return abertas[tela] ?? <P.Escolher />;
  const dele = { ver: abertas.ver, unidade: abertas.unidade, pedido: <I.Pedido key={a} id={a} />, contrato: <I.Contrato key={a} id={a} dono={dono} />, lercontrato: <I.LerContrato id={a} />, pagar: <I.Pagar key={b} loc={a} id={b} dono={dono} />, pagamentos: <I.Pagamentos id={a} />, meucontrato: <I.MeuContrato id={a} dono={dono} />, reclamar: <I.Reclamar id={a} /> };
  return dele[tela] ?? <><I.Inicio eu={eu} dono={dono} /><button className="sair" onClick={sair}>Sair do app</button></>;
}

createRoot(document.getElementById('app')).render(<App />);
if ('serviceWorker' in navigator && import.meta.env.PROD) navigator.serviceWorker.register('/sw.js').catch(() => {});
