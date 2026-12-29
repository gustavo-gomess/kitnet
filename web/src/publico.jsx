import { useState } from 'react';
import { api, foneBR, reais, zap } from './api.js';
import { Botao, Campo, Carregando, Erro, Foto, Tela, ir, useAcao, useDados } from './ui.jsx';

export function Escolher({ eu }) {
  return <Tela titulo="O que você quer alugar?">
    <a className="escolha" href="#/ver/kitnet"><Foto tipo="kitnet" /><span><b>Kitnet</b>Para morar</span></a>
    <a className="escolha" href="#/ver/box"><Foto tipo="box" /><span><b>Box</b>Para guardar coisas</span></a>
    {!eu && <><p className="ou">Já alugou ou já fez o pedido?</p><a className="botao claro" href="#/entrar">Entrar</a></>}
    {eu && <a className="botao claro" href="#/">Voltar para o início</a>}
  </Tela>;
}

// Quem já pediu ou já mora não pode ler "já foi alugada" e achar que perdeu o lugar.
function useMinhas(eu) {
  const [l] = useDados(eu ? '/locacoes' : '/eu');
  const carregou = !eu || Boolean(l);
  return [carregou, (u) => (eu && l ? l.find((x) => x.unidade_id === u.id && !['recusada', 'encerrada'].includes(x.situacao)) : undefined)];
}

export function Lista({ tipo, eu }) {
  const [d, r, erro] = useDados('/unidades');
  const [carregou, minha] = useMinhas(eu);
  if (!d || !carregou) return <Tela voltar="#/ver"><Carregando erro={erro} tentar={r} /></Tela>;
  const lista = d.filter((u) => u.tipo === tipo).sort((a, b) => b.livre - a.livre || a.valor_centavos - b.valor_centavos);
  const livres = lista.filter((u) => u.livre).length;
  return <Tela titulo={tipo === 'box' ? 'Boxes' : 'Kitnets'} voltar="#/ver">
    <p>{livres === 0 ? 'Tudo alugado no momento. Volte outro dia.' : `${livres} ${livres === 1 ? 'livre' : 'livres'} para alugar. Toque para ver.`}</p>
    {lista.map((u) => u.livre
      ? <a key={u.id} className="cartao unidade" href={`#/unidade/${u.id}`}>{u.foto_id && <Foto id={u.foto_id} />}<h2>{u.nome}</h2><p>{u.descricao}</p><p className="preco">{reais(u.valor_centavos)} <small>por mês</small></p></a>
      : minha(u) && minha(u).situacao !== 'documentos' ? <a key={u.id} className="cartao" href={`#/unidade/${u.id}`}><h2>{u.nome}</h2><p><b>{minha(u).situacao === 'ativa' ? 'Você já aluga' : 'Você já pediu'}</b></p></a>
      : <div key={u.id} className="cartao apagado"><h2>{u.nome}</h2><p>Já alugado</p></div>)}
  </Tela>;
}

export function Unidade({ id, eu }) {
  const [d, r, erro] = useDados('/unidades');
  const [carregou, daPessoa] = useMinhas(eu);
  const a = useAcao();
  if (!d) return <Tela voltar="#/ver"><Carregando erro={erro} tentar={r} /></Tela>;
  const u = d.find((x) => x.id === Number(id));
  if (!u) return <Tela titulo="Não encontrei essa unidade" voltar="#/ver" />;
  const minha = daPessoa(u);
  return <Tela titulo={u.nome} voltar={`#/ver/${u.tipo}`}>
    {u.foto_id && <Foto id={u.foto_id} />}
    <p className="preco grande">{reais(u.valor_centavos)} <small>por mês</small></p>
    <p>{u.descricao}</p>
    {u.cota_kwh !== null && <div className="caixa"><b>Luz incluída até {u.cota_kwh} kWh por mês</b><p>Se usar mais do que isso, você paga só o que passou.</p></div>}
    {u.caucao_centavos > 0 && <div className="caixa"><b>Caução: {reais(u.caucao_centavos)}</b><p>É um valor que você paga na entrada. Ele fica guardado e volta para você quando você sair.</p><p>Se você sair <b>antes do fim do contrato</b>, tem uma multa. Ela pode ser descontada desse valor.</p></div>}
    {u.livre ? <Botao ocupado={a.ocupado} onClick={() => a.fazer(async () => {
      if (!eu) return ir(`#/conta/${u.id}`);
      const { id: loc } = await api('/locacoes', { corpo: { unidade_id: u.id } });
      ir(`#/pedido/${loc}`);
    })}>{minha ? 'Continuar meu pedido' : 'Quero alugar'}</Botao> : !carregou ? null : minha && minha.situacao !== 'documentos'
      ? <><p className="caixa">{minha.situacao === 'ativa' ? 'Você já aluga esta unidade.' : 'Você já pediu esta unidade. Veja no início como está o pedido.'}</p><a className="botao" href="#/">Ir para o início</a></>
      : <p className="caixa">Essa unidade já foi alugada.</p>}
    <Erro>{a.erro}</Erro>
  </Tela>;
}

const CampoFone = (p) => <Campo rotulo="Seu celular com DDD" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="(11) 99999-9999" {...p} value={foneBR(p.value)} />;
export const CampoSenha = (p) => <Campo type="text" inputMode="numeric" maxLength={6} placeholder="6 números" className="senha" {...p} onChange={(e) => p.mudar(e.target.value.replace(/\D/g, ''))} mudar={undefined} />;

export function Conta({ unidade, aoEntrar }) {
  const [f, setF] = useState({ nome: '', celular: '', senha: '' });
  const a = useAcao();
  return <Tela titulo="Faça seu cadastro" voltar={`#/unidade/${unidade}`}>
    <p>É rápido. São só 3 informações. A resposta do seu pedido aparece aqui no app, na tela de início. O dono também pode chamar você no WhatsApp deste celular.</p>
    <form onSubmit={(e) => { e.preventDefault(); a.fazer(async () => {
      await api('/conta', { corpo: f });
      const { id } = await api('/locacoes', { corpo: { unidade_id: Number(unidade) } });
      await aoEntrar(); ir(`#/pedido/${id}`);
    }); }}>
      <Campo rotulo="Seu nome completo" autoComplete="name" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} erro={a.erroDe('nome')} />
      <CampoFone erro={a.erroDe('celular')} value={f.celular} onChange={(e) => setF({ ...f, celular: e.target.value })} />
      <CampoSenha rotulo="Invente uma senha de 6 números" ajuda="Anote em um lugar seguro. Você vai usar para entrar de novo." autoComplete="new-password" erro={a.erroDe('senha')} value={f.senha} mudar={(senha) => setF({ ...f, senha })} />
      <Botao type="submit" ocupado={a.ocupado}>Continuar</Botao><Erro>{a.erroGeral}</Erro>
    </form>
    <a className="botao claro" href={`#/entrar/${unidade}`}>Já tenho cadastro</a>
  </Tela>;
}

export function Entrar({ unidade, dono, aoEntrar }) {
  const [f, setF] = useState({ celular: '', senha: '' });
  const [esqueci, setEsqueci] = useState(false);
  const a = useAcao();
  return <Tela titulo="Entrar" voltar={unidade ? `#/conta/${unidade}` : '#/ver'}>
    <form onSubmit={(e) => { e.preventDefault(); a.fazer(async () => {
      await api('/entrar', { corpo: f }); await aoEntrar(); ir(unidade ? `#/unidade/${unidade}` : '#/');
    }); }}>
      <CampoFone value={f.celular} onChange={(e) => setF({ ...f, celular: e.target.value })} />
      <CampoSenha rotulo="Sua senha de 6 números" autoComplete="current-password" value={f.senha} mudar={(senha) => setF({ ...f, senha })} />
      <Botao type="submit" ocupado={a.ocupado}>Entrar</Botao><Erro>{a.erro}</Erro>
    </form>
    <Botao tipo="claro" onClick={() => setEsqueci(true)}>Esqueci a senha</Botao>
    {esqueci && <div className="caixa"><p>Peça uma senha nova para {dono?.nome || 'o dono'}. Ele cria na hora.</p>
      {dono?.whatsapp && <a className="botao zap" href={zap(dono.whatsapp, 'Oi! Esqueci minha senha do app do aluguel. Pode criar uma nova?')}>Chamar no WhatsApp</a>}</div>}
  </Tela>;
}
