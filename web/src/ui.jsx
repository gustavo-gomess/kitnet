import { useCallback, useEffect, useRef, useState } from 'react';
import { api, prepararArquivo } from './api.js';

export const ir = (r) => { location.hash = r; };
// Para tarefas em passos: "n" conta quantos passos foram abertos, para sair de todos de uma vez no fim.
export const avancar = (r) => { history.pushState({ n: (history.state?.n ?? 0) + 1 }, '', r); dispatchEvent(new Event('hashchange')); };
export const voltarUma = () => { if (history.length > 1) history.back(); else ir('#/'); };
// Troca os passos já feitos pelo início e abre a tela final: voltar dela cai no início.
export const concluir = (r) => {
  const fim = () => { history.replaceState(null, '', '#/'); avancar(r); };
  const n = history.state?.n ?? 0;
  if (!n) return fim();
  addEventListener('popstate', fim, { once: true });
  history.go(-n);
};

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

export const Erro = ({ children }) => (children ? <p className="erro" role="alert">{children}</p> : null);
export const Carregando = ({ erro, tentar }) => erro ? <><Erro>{erro}</Erro><button className="botao" onClick={tentar}>Tentar de novo</button></> : <p className="espera">Carregando…</p>;

export function Tela({ titulo, voltar, aoVoltar, children }) {
  useEffect(() => { scrollTo(0, 0); }, [titulo]);
  return <main>
    {aoVoltar ? <button className="voltar" onClick={aoVoltar}>‹ Voltar</button> : voltar && <a className="voltar" href={voltar}>‹ Voltar</a>}
    {titulo && <h1>{titulo}</h1>}
    {children}
  </main>;
}

export function Campo({ rotulo, ajuda, erro, ...p }) {
  const caixa = useRef();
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

// Pergunta antes de fazer algo que não tem volta.
export function Confirmar({ botao, pergunta, sim, tipo = 'claro', acao, children }) {
  const [aberto, setAberto] = useState(false);
  const a = useAcao();
  const caixa = useRef();
  useEffect(() => { if (aberto) caixa.current.scrollIntoView({ block: 'center' }); }, [aberto]);
  // O erro sai embaixo dos botões: sem rolar, a barra do menu esconde.
  useEffect(() => { if (a.erro) caixa.current?.lastElementChild.scrollIntoView({ block: 'center' }); }, [a.erro]);
  if (!aberto) return <Botao tipo={tipo} onClick={() => setAberto(true)}>{botao}</Botao>;
  return <div className="pergunta" ref={caixa}><p><b>{pergunta}</b></p>{children}
    <Botao ocupado={a.ocupado} onClick={() => a.fazer(async () => { await acao(); setAberto(false); })}>{sim}</Botao>
    <Botao tipo="claro" onClick={() => setAberto(false)}>Não, voltar</Botao><Erro>{a.erro}</Erro></div>;
}

export const Foto = ({ id, tipo }) => id ? <img className="foto" src={`/api/arquivos/${id}`} alt="" />
  : <div className="foto vazia" aria-hidden="true"><svg viewBox="0 0 48 48" width="56">{tipo === 'box'
    ? <path d="M6 42V16l18-9 18 9v26M12 42V22h24v20M12 28h24M12 35h24" /> : <path d="M6 23 24 8l18 15M11 20v21h26V20M20 41V29h8v12" />}</svg></div>;
