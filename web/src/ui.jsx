import { Component, useCallback, useEffect, useRef, useState } from 'react';
import { api, dataBR, prepararArquivo, reais } from './api.js';

export const ir = (r) => { location.hash = r; };
// Troca a tela atual por outra: a que já terminou não aparece de novo no voltar.
export const trocarPor = (r) => location.replace(r);
// "i" é a posição da tela no histórico do app. Zero é a primeira: antes dela não há para onde voltar.
history.scrollRestoration = 'manual'; // toda tela abre do começo, também ao voltar
let posicao = history.state?.i ?? 0;
history.replaceState({ ...history.state, i: posicao }, '');
const alturas = {};
// Chamada a cada troca de tela. Com "lembrar", voltar abre a tela na altura em que ela estava.
export const marcarPosicao = (lembrar) => {
  const antes = posicao;
  alturas[antes] = scrollY;
  posicao = history.state?.i ?? posicao + 1;
  history.replaceState({ ...history.state, i: posicao }, '');
  scrollTo(0, 0);
  if (!lembrar || posicao >= antes || !alturas[posicao]) return;
  const nesta = posicao, ate = Date.now() + 1500; // os dados ainda vão chegar: espera a tela ficar comprida
  const tentar = () => {
    if (posicao !== nesta || scrollY > 0 || Date.now() > ate) return;
    if (document.documentElement.scrollHeight - innerHeight >= alturas[nesta] - 1) scrollTo(0, alturas[nesta]); else requestAnimationFrame(tentar);
  };
  requestAnimationFrame(tentar);
};
// Volta de verdade, igual ao botão do celular. Sem tela anterior (link aberto direto), vai para "pai".
// Com "doTopo", a tela de antes abre do começo, para mostrar um recado.
export const voltarPara = (pai, doTopo) => { if (doTopo) delete alturas[posicao - 1]; if (history.state?.i > 0) history.back(); else trocarPor(pai); };
// Para tarefas em passos: "n" conta quantos passos foram abertos, para sair de todos de uma vez no fim.
export const avancar = (r) => { history.pushState({ n: (history.state?.n ?? 0) + 1 }, '', r); dispatchEvent(new Event('hashchange')); };
export const voltarUma = () => voltarPara('#/');
// Troca os passos já feitos pelo início e abre a tela final: voltar dela cai no início.
export const concluir = (r) => {
  const fim = () => { history.replaceState({ i: history.state?.i ?? 0 }, '', '#/'); avancar(r); };
  const n = history.state?.n ?? 0;
  if (!n) return fim();
  addEventListener('popstate', fim, { once: true });
  history.go(-n);
};

// Guarda o que foi digitado enquanto o app está aberto: sair da tela e voltar não apaga.
const rascunhos = new Map();
export const esquecer = (chave) => rascunhos.delete(chave);
export const lembrar = (chave, v) => rascunhos.set(chave, v);
export function useRascunho(chave, inicial) {
  const [v, setV] = useState(() => rascunhos.get(chave) ?? inicial);
  return [v, (x) => { rascunhos.set(chave, x); setV(x); }];
}

// "cada": de quantos em quantos segundos olhar de novo se algo mudou.
export function useDados(caminho, cada) {
  const [d, setD] = useState(null);
  const [erro, setErro] = useState('');
  const recarregar = useCallback(() => api(caminho).then((x) => { setD(x); setErro(''); }, (e) => setErro(e.message)), [caminho]);
  useEffect(() => {
    recarregar();
    const v = () => document.visibilityState === 'visible' && recarregar();
    document.addEventListener('visibilitychange', v);
    const t = cada && setInterval(v, cada * 1000);
    return () => { document.removeEventListener('visibilitychange', v); clearInterval(t); };
  }, [recarregar, cada]);
  return [d, recarregar, erro];
}

// Em "ref", traz para o meio da tela o que acabou de aparecer.
export const aoCentro = (caixa) => caixa?.scrollIntoView({ block: 'center' });

// Faz uma ação com botão travado e mostra o erro em português simples.
export function useAcao() {
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState('');
  const [campo, setCampo] = useState();
  const fazer = async (fn) => {
    if (ocupado) return;
    setOcupado(true); setErro(''); setCampo();
    try { await fn(); } catch (e) { setErro(e.message); setCampo(e.campo); } finally { setOcupado(false); }
  };
  // erroDe('celular') mostra o erro junto do campo certo; erroGeral, o que não é de um campo só.
  return { ocupado, erro, setErro, fazer, erroDe: (c) => (c === campo ? erro : ''), erroGeral: campo ? '' : erro };
}

// Um defeito em uma tela não pode deixar o app em branco.
export class Protegido extends Component {
  state = { quebrou: false };
  static getDerivedStateFromError() { return { quebrou: true }; }
  componentDidCatch(e) { console.error(e); }
  render() {
    if (!this.state.quebrou) return this.props.children;
    return <main><h1>Esta tela não abriu</h1><p>O que você já salvou continua guardado. Abra o app de novo. Se acontecer outra vez, avise quem cuida do app e diga qual tela era.</p>
      <button type="button" className="botao" onClick={() => { location.hash = '#/'; location.reload(); }}>Abrir o app de novo</button></main>;
  }
}

export const Erro = ({ children }) => (children ? <p className="erro" role="alert">{children}</p> : null);
export const Carregando = ({ erro, tentar }) => erro ? <><Erro>{erro}</Erro><button className="botao" onClick={tentar}>Tentar de novo</button></> : <p className="espera">Carregando…</p>;

// "voltar" é para onde ir quando não há tela anterior.
export function Tela({ titulo, voltar, children }) {
  useEffect(() => { scrollTo(0, 0); }, [titulo]);
  return <main>
    {voltar && <button type="button" className="voltar" onClick={() => voltarPara(voltar)}>‹ Voltar</button>}
    {titulo && <h1>{titulo}</h1>}
    {children}
  </main>;
}

// "foco": a tela abre já neste campo. Espera um instante, porque toda tela começa do topo.
export function Campo({ rotulo, ajuda, erro, foco, ...p }) {
  const caixa = useRef();
  useEffect(() => { if (foco) setTimeout(() => { caixa.current?.scrollIntoView({ block: 'center' }); caixa.current?.querySelector('input, textarea').focus({ preventScroll: true }); }); }, []);
  useEffect(() => { if (erro) caixa.current.scrollIntoView({ block: 'center' }); }, [erro]);
  return <label ref={caixa} className={`campo ${erro ? 'errado' : ''}`}><span>{rotulo}</span>{ajuda && <small>{ajuda}</small>}
    {p.linhas ? <textarea rows={p.linhas} {...p} linhas={undefined} /> : <input {...p} />}<Erro>{erro}</Erro></label>;
}

export function Botao({ ocupado, tipo = '', children, ...p }) {
  return <button type="button" className={`botao ${tipo}`} disabled={ocupado} {...p}>{ocupado ? 'Aguarde…' : children}</button>;
}

// Botão que abre a câmera ou os arquivos e já envia.
export function Enviar({ caminho, aceita = 'image/*,application/pdf', children, tipo = '', aoEnviar }) {
  const campo = useRef();
  const a = useAcao();
  return <>
    <input ref={campo} type="file" accept={aceita} hidden onChange={(e) => {
      const f = e.target.files[0];
      e.target.value = '';
      if (f) a.fazer(async () => { await api(caminho, { arquivo: await prepararArquivo(f) }); await aoEnviar?.(); });
    }} />
    <button type="button" className={`botao ${tipo}`} disabled={a.ocupado} onClick={() => campo.current.click()}>{a.ocupado ? 'Enviando…' : children}</button>
    <Erro>{a.erro}</Erro>
  </>;
}

// Uma pergunta dentro da tela. Ela entra no histórico: o voltar do celular só fecha ela.
export function usePergunta(aoFechar) {
  const [nivel, setNivel] = useState(0); // 0 é fechada
  const abrir = () => { const p = (history.state?.pergunta ?? 0) + 1; history.pushState({ ...history.state, pergunta: p }, ''); setNivel(p); };
  const fechar = () => { if (history.state?.pergunta === nivel) history.back(); setNivel(0); };
  useEffect(() => {
    if (!nivel) return;
    const f = () => { if ((history.state?.pergunta ?? 0) < nivel) { setNivel(0); aoFechar(); } };
    addEventListener('popstate', f);
    return () => removeEventListener('popstate', f);
  }, [nivel]);
  return [nivel > 0, abrir, fechar];
}

// Pergunta antes de fazer algo que não tem volta. "children" pode ser função, para apagar o erro quando a pessoa corrige.
export function Confirmar({ botao, pergunta, sim, tipo = 'claro', acao, children }) {
  const a = useAcao();
  const caixa = useRef();
  const [aberto, abrir, fechar] = usePergunta(() => a.setErro(''));
  useEffect(() => { if (aberto) caixa.current.scrollIntoView({ block: 'center' }); }, [aberto]);
  // O erro sai embaixo dos botões: sem rolar, a barra do menu esconde.
  useEffect(() => { if (a.erro) caixa.current?.lastElementChild.scrollIntoView({ block: 'center' }); }, [a.erro]);
  if (!aberto) return <Botao tipo={tipo} onClick={abrir}>{botao}</Botao>;
  return <div className="pergunta" ref={caixa}><p><b>{pergunta}</b></p>{typeof children === 'function' ? children(a) : children}
    <Botao ocupado={a.ocupado} onClick={() => a.fazer(async () => { await acao(); fechar(); })}>{sim}</Botao>
    <Botao tipo="claro" onClick={() => { a.setErro(''); fechar(); }}>Não, voltar</Botao><Erro>{a.erro}</Erro></div>;
}

// As linhas do acerto de saída: o que a pessoa tem a receber e o que é descontado.
export const LinhasDaSaida = ({ creditos, debitos }) => <ul className="lista">{creditos.map((x, i) => <li key={i}><span>{x.texto}</span><b>{reais(x.valor)}</b></li>)}{debitos.map((x, i) => <li key={i}><span>{x.texto}</span><b className="menos">− {reais(x.valor)}</b></li>)}</ul>;

// Os termos de renovação já assinados, para baixar.
export const Renovacoes = ({ l }) => l.renovacoes.map((r) => r.assinado_id && <a key={r.id} className="botao claro" href={`/api/arquivos/${r.assinado_id}?baixar=1`} download>Baixar a renovação de {dataBR(r.inicio)}</a>);

// Tudo o que o dono respondeu sobre um problema, da primeira para a última. As mais antigas não têm dia guardado.
export const Respostas = ({ r, nome = 'Resposta' }) => r.respostas.map((x) => <p key={x.id} className="caixa"><b>{nome}{x.criado_em && ` em ${new Date(x.criado_em).toLocaleDateString('pt-BR')}`}:</b> {x.texto}</p>);

// Fotos de como a unidade estava. "acoes" é o que o gestor pode fazer em cada foto; o inquilino só olha.
export const FotosVistoria = ({ l, momento, acoes }) => l.vistoria.filter((f) => f.momento === momento).map((f, i) => <div key={f.id} className="cartao">
  <img className="inteira" src={`/api/arquivos/${f.arquivo_id}`} alt={f.observacao || `Foto ${i + 1} da ${momento === 'entrada' ? 'entrada' : 'saída'}`} />
  <p className="miudo">Colocada em {new Date(f.criado_em).toLocaleDateString('pt-BR')}</p>{acoes ? acoes(f) : f.observacao && <p>{f.observacao}</p>}</div>);

export function Recibo({ c }) {
  const [baixou, setBaixou] = useState(false);
  return <><a className="botao link" href={`/api/cobrancas/${c.id}/recibo`} download aria-label={`Recibo: ${c.descricao}`} onClick={() => setBaixou(true)}>Recibo</a>
    {baixou && <small className="baixando" role="status">Baixando o recibo. Ele fica nos arquivos baixados.</small>}</>;
}

export const Foto = ({ id, tipo, alt = '' }) => id ? <img className="foto" src={`/api/arquivos/${id}`} alt={alt} />
  : <div className="foto vazia" aria-hidden="true"><svg viewBox="0 0 48 48" width="56">{tipo === 'box'
    ? <path d="M6 42V16l18-9 18 9v26M12 42V22h24v20M12 28h24M12 35h24" /> : <path d="M6 23 24 8l18 15M11 20v21h26V20M20 41V29h8v12" />}</svg></div>;

// Avisos no celular. A permissão só é pedida no toque. No iPhone, só funciona com o app na Tela de Início.
const APARELHO = navigator.userAgent, IPHONE = /iPhone|iPad|iPod/.test(APARELHO) || (/Macintosh/.test(APARELHO) && navigator.maxTouchPoints > 1);
const ONDE = IPHONE || /Android|Mobile/.test(APARELHO) ? 'celular' : 'computador';
const INSTALADO = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const SERVE = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const BLOQUEADO = `Os avisos estão desligados neste ${ONDE}.`;
const TUDO_BEM = 'Sem os avisos, o app funciona igual.';
export function AvisosNoCelular({ para }) {
  const [d, r] = useDados(SERVE ? '/push' : '/eu');
  const a = useAcao();
  if (!SERVE) return IPHONE ? <details><summary>Receber avisos neste iPhone</summary>{INSTALADO ? <p>Este iPhone precisa ser atualizado para receber avisos. Abra Ajustes, Geral e Atualização de Software.</p>
    : <><p>Primeiro, coloque o app na tela do seu iPhone:</p><ol><li>Abra esta página no <b>Safari</b>.</li><li>Toque em <b>Compartilhar</b>, o quadrado com uma seta para cima.</li><li>Toque em <b>Adicionar à Tela de Início</b>.</li><li>Abra o app pelo desenho novo e volte aqui para ligar os avisos.</li></ol></>}</details> : null;
  if (!d) return null; // é um extra: sem resposta, a tela segue sem ele
  if (Notification.permission === 'denied') return <details open={Boolean(a.erro)}><summary>Receber avisos neste {ONDE}</summary><p>{BLOQUEADO} Para ligar:</p><ol><li>Abra os <b>Ajustes</b> do {ONDE}.</li><li>Entre em <b>Notificações</b>, que são os avisos.</li><li>Procure este app. Se não achar, procure o programa que você usa para abrir a internet.</li><li>Ligue e volte aqui.</li></ol><p>{TUDO_BEM}</p></details>;
  const ligar = async () => {
    const pode = await Notification.requestPermission();
    if (pode !== 'granted') throw new Error(pode === 'denied' ? BLOQUEADO : 'Para receber, toque de novo e escolha "Permitir".');
    let s;
    try {
      await navigator.serviceWorker.register('/sw.js');
      const { pushManager } = await navigator.serviceWorker.ready;
      await (await pushManager.getSubscription())?.unsubscribe(); // pode ser de antes, com outra chave
      s = await pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: d.chave });
    } catch (e) { console.error(e); throw new Error(`Não deu para ligar os avisos neste ${ONDE}. Confira a internet e tente mais tarde. ${TUDO_BEM}`); }
    await api('/push', { metodo: 'PUT', corpo: s.toJSON() });
    await r();
  };
  if (d.ligado && Notification.permission === 'granted') return <details><summary>Este {ONDE} recebe avisos</summary><p>{para}</p>
    <Botao tipo="claro" ocupado={a.ocupado} onClick={() => a.fazer(async () => { await api('/push', { metodo: 'DELETE' }); await r(); })}>Parar de receber</Botao><Erro>{a.erro}</Erro></details>;
  return <><Botao tipo="claro" ocupado={a.ocupado} onClick={() => a.fazer(ligar)}>Receber avisos neste {ONDE}</Botao><p className="miudo">{para}</p><Erro>{a.erro}</Erro></>;
}
