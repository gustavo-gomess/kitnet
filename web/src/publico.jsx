import { useState } from 'react';
import { api, foneBR, reais, zap } from './api.js';
import { Botao, Campo, Carregando, Erro, Foto, Tela, esquecer, ir, trocarPor, useAcao, useDados, useRascunho } from './ui.jsx';

export function Escolher({ eu }) {
  return <Tela titulo="O que você quer alugar?" voltar={eu && '#/'}>
    <a className="escolha" href="#/ver/kitnet"><Foto tipo="kitnet" /><span><b>Kitnet</b>Para morar</span></a>
    <a className="escolha" href="#/ver/box"><Foto tipo="box" /><span><b>Box</b>Para guardar coisas</span></a>
    {!eu && <><p className="ou">Já alugou ou já fez o pedido?</p><a className="botao claro" href="#/entrar">Entrar</a></>}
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
  const outro = tipo === 'box' ? 'kitnet' : 'box';
  return <Tela titulo={tipo === 'box' ? 'Boxes' : 'Kitnets'} voltar="#/ver">
    <p>{!lista.length ? `Ainda não tem ${tipo === 'box' ? 'box' : 'kitnet'} para mostrar aqui.` : livres === 0 ? 'Tudo alugado no momento. Volte outro dia.' : `${livres} ${livres === 1 ? 'livre' : 'livres'} para alugar. Toque para ver.`}</p>
    {!livres && d.some((u) => u.tipo === outro && u.livre) && <a className="botao claro" href={`#/ver/${outro}`}>{outro === 'box' ? 'Ver os boxes livres' : 'Ver as kitnets livres'}</a>}
    {lista.map((u) => u.livre
      ? <a key={u.id} className="cartao unidade" href={`#/unidade/${u.id}`}>{u.foto_id && <Foto id={u.foto_id} />}<h2>{u.nome}</h2><p>{u.descricao}</p><p className="preco">{reais(u.valor_centavos)} <small>por mês</small></p></a>
      : minha(u) && minha(u).situacao !== 'documentos' ? <a key={u.id} className="cartao" href={`#/unidade/${u.id}`}><h2>{u.nome}</h2><p><b>{minha(u).situacao === 'ativa' ? 'Você já aluga' : 'Você já pediu'}</b></p></a> : null)}
  </Tela>;
}

export function Unidade({ id, eu }) {
  const [d, r, erro] = useDados('/unidades');
  const [carregou, daPessoa] = useMinhas(eu);
  const a = useAcao();
  if (!d) return <Tela voltar="#/ver"><Carregando erro={erro} tentar={r} /></Tela>;
  const u = d.find((x) => x.id === Number(id));
  if (!u) return <Tela titulo="Não encontrei essa unidade" voltar="#/ver"><p>Ela pode ter saído da lista.</p><a className="botao" href="#/ver">Ver kitnets e boxes</a></Tela>;
  const minha = daPessoa(u);
  return <Tela titulo={u.nome} voltar={`#/ver/${u.tipo}`}>
    {u.fotos.length > 1 ? <><div className="fotos" tabIndex={0} role="group" aria-label="Fotos">{u.fotos.map((f, i) => <Foto key={f} id={f} alt={`Foto ${i + 1} de ${u.fotos.length}`} />)}</div><p className="miudo">São {u.fotos.length} fotos. Arraste para o lado para ver todas.</p></> : u.foto_id && <Foto id={u.foto_id} />}
    <p className="preco grande">{reais(u.valor_centavos)} <small>por mês</small></p>
    <p>{u.descricao}</p>
    {u.cota_kwh !== null && <div className="caixa"><b>Luz incluída até {u.cota_kwh} kWh por mês</b><p>kWh é a medida que vem na conta de luz. Se usar mais do que isso, você paga só o que passou.</p></div>}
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

export const CampoFone = (p) => <Campo rotulo="Seu celular com DDD" type="tel" inputMode="numeric" autoComplete="tel-national" placeholder="(11) 99999-9999" {...p} value={foneBR(p.value)} />;
export const CampoSenha = (p) => <Campo type="text" inputMode="numeric" maxLength={6} placeholder="6 números" className="senha" {...p} onChange={(e) => p.mudar(e.target.value.replace(/\D/g, ''))} mudar={undefined} />;

export function Conta({ unidade, aoEntrar }) {
  const [f, setF] = useRascunho('conta', { nome: '', celular: '', senha: '' }); // abrir "seus dados" e voltar não apaga
  const a = useAcao();
  return <Tela titulo="Faça seu cadastro" voltar={`#/unidade/${unidade}`}>
    <p>São só 3 informações. Use um celular com WhatsApp: o dono pode chamar você por ele.</p>
    <form onSubmit={(e) => { e.preventDefault(); a.fazer(async () => {
      await api('/conta', { corpo: f });
      esquecer('conta');
      const { id } = await api('/locacoes', { corpo: { unidade_id: Number(unidade) } });
      await aoEntrar(); trocarPor(`#/pedido/${id}`);
    }); }}>
      <Campo rotulo="Seu nome completo" autoComplete="name" value={f.nome} onChange={(e) => setF({ ...f, nome: e.target.value })} erro={a.erroDe('nome')} />
      <CampoFone erro={a.erroDe('celular')} value={f.celular} onChange={(e) => setF({ ...f, celular: e.target.value })} />
      <CampoSenha rotulo="Invente uma senha de 6 números" ajuda="Anote em um lugar seguro. Você vai usar para entrar de novo." autoComplete="new-password" erro={a.erroDe('senha')} value={f.senha} mudar={(senha) => setF({ ...f, senha })} />
      <Botao type="submit" ocupado={a.ocupado}>Continuar</Botao><Erro>{a.erroGeral}</Erro>
    </form>
    <a className="botao claro" href={`#/entrar/${unidade}`}>Já tenho cadastro</a>
    <a className="botao link" href="#/seusdados">O que fazemos com seus dados</a>
  </Tela>;
}

// Conta o que o app faz de verdade com os dados. Se isso mudar no servidor, mude aqui.
export function SeusDados({ dono }) {
  return <Tela titulo="O que fazemos com seus dados" voltar="#/">
    <h2>O que você envia</h2><p>Se você já morava aqui antes do app, o dono pode ter feito seu cadastro com seu nome, celular e CPF.</p><p>Nome, celular, CPF e fotos dos documentos. Depois, o contrato assinado, os pagamentos, os comprovantes que você quiser mandar, os problemas que você avisar e o dia em que você avisar que vai sair. O dono também pode guardar fotos de como a kitnet ou o box estava na sua entrada e na sua saída. Você vê essas fotos no app.</p><p>Se você ligar os avisos no celular, o app guarda o endereço que o navegador cria para esse aparelho. O aviso passa pela empresa do navegador (Google, Apple, Mozilla ou Microsoft) e não leva nome nem valor. Quando você desliga os avisos ou sai do app, esse endereço é apagado.</p>
    <h2>Para que serve</h2><p>Para o dono analisar seu pedido, fazer o contrato, cobrar o aluguel e falar com você.</p>
    <h2>Quem vê</h2><p>O dono vê tudo. Quem cuida do app vê seu cadastro e suas contas, mas não abre seus documentos pelo app. Se o banco se perder, essa pessoa pode precisar da cópia de segurança do dono, que tem tudo. Outros inquilinos não veem nada seu. O contador do dono pode receber seu nome, CPF e os valores que você pagou.</p>
    <h2>Por quanto tempo</h2><p>Se você desistir ou o pedido não for aprovado, as fotos dos documentos são apagadas na hora. Se você alugar, elas ficam guardadas junto com o contrato. Depois que você sair, o dono pode apagar as fotos dos documentos. O contrato, os pagamentos e as fotos da entrada e da saída continuam guardados.</p><p>Uma vez por mês, o dono pode baixar uma cópia de tudo, para nada se perder. O que foi apagado no app pode continuar em uma cópia antiga, até o dono apagar essa cópia.</p>
    <h2>Quer corrigir, ver ou apagar?</h2><p>Fale com {dono?.nome || 'o dono'}.</p>
    {dono?.whatsapp && <a className="botao zap" target="_blank" rel="noreferrer" href={zap(dono.whatsapp, 'Oi! Quero falar sobre os meus dados no app do aluguel.')}>Chamar no WhatsApp</a>}
  </Tela>;
}

export function Entrar({ unidade, dono, aoEntrar, caiu }) {
  const [f, setF] = useState({ celular: '', senha: '' });
  const [esqueci, setEsqueci] = useState(false);
  const a = useAcao();
  return <Tela titulo="Entrar" voltar={unidade ? `#/conta/${unidade}` : '#/ver'}>
    {caiu && <p className="caixa atencao">Você saiu do app neste aparelho. Entre de novo para continuar.</p>}
    <form onSubmit={(e) => { e.preventDefault(); a.fazer(async () => {
      await api('/entrar', { corpo: f }); await aoEntrar(); trocarPor(unidade ? `#/unidade/${unidade}` : '#/');
    }); }}>
      <CampoFone value={f.celular} onChange={(e) => setF({ ...f, celular: e.target.value })} />
      <CampoSenha rotulo="Sua senha de 6 números" autoComplete="current-password" value={f.senha} mudar={(senha) => setF({ ...f, senha })} />
      <Botao type="submit" ocupado={a.ocupado}>Entrar</Botao><Erro>{a.erro}</Erro>
    </form>
    <Botao tipo="claro" onClick={() => setEsqueci(true)}>Esqueci a senha</Botao>
    {esqueci && <div className="caixa"><p>Fale com {dono?.nome || 'o dono'} e peça uma senha nova para você.</p>
      {dono?.whatsapp && <a className="botao zap" target="_blank" rel="noreferrer" href={zap(dono.whatsapp, 'Oi! Esqueci minha senha do app do aluguel. Pode criar uma nova?')}>Chamar no WhatsApp</a>}</div>}
  </Tela>;
}
