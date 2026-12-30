import { useEffect, useState } from 'react';
import { avisoCurto, diaDoVencimento, vencimentoDoMes } from '../../server/calculos.js';
import { api, cpfBR, maisNovaPrimeiro, dataBR, hoje, prepararArquivo, reais, zap } from './api.js';
import { AvisosNoCelular, Botao, Campo, Carregando, Confirmar, Enviar, Erro, Foto, FotosVistoria, LinhasDaSaida, Recibo, Renovacoes, Respostas, Tela, aoCentro, avancar, concluir, trocarPor, useAcao, useDados, voltarPara, voltarUma } from './ui.jsx';

const DOC = {
  frente: ['Foto da frente do RG ou CNH', 'Coloque o documento na mesa, em um lugar claro. É o lado da sua foto.'],
  verso: ['Foto do verso do RG ou CNH', 'Agora vire o documento e tire foto do outro lado.'],
  renda: ['Mostre quanto você ganha', 'É um papel que mostra quanto você ganha. Pode ser o contracheque ou a folha do banco com o dinheiro que entrou. Trabalha por conta? Escreva em um papel o que você faz e quanto ganha, assine e tire a foto.'],
};
const NOME_DOC = { frente: 'frente do documento', verso: 'verso do documento', renda: 'comprovante de quanto você ganha' };
function oQueFalta(l) {
  const nomes = l.documentos_pedidos.filter((t) => !l.documentos.some((d) => d.tipo === t)).map((t) => NOME_DOC[t]);
  if (!l.cpf) nomes.unshift('seu CPF');
  if (!nomes.length) return 'Seus documentos já chegaram. Falta só tocar em "Enviar meu pedido".';
  return `Falta: ${nomes.join(', ').replace(/, ([^,]*)$/, ' e $1')}.`;
}
const quando = (c) => c.faltam < 0 ? `Atrasado há ${-c.faltam} ${c.faltam === -1 ? 'dia' : 'dias'}` : c.faltam === 0 ? 'Vence hoje' : c.faltam === 1 ? 'Vence amanhã' : `Vence em ${c.faltam} dias, ${dataBR(c.vencimento)}`;
const Falar = ({ dono, msg = 'Oi! Preciso de ajuda com o app do aluguel.' }) => dono?.whatsapp ? <a className="botao zap" target="_blank" rel="noreferrer" href={zap(dono.whatsapp, msg)}>Falar com o dono ({dono.nome.split(' ')[0]})</a> : null;

export function Inicio({ eu, dono }) {
  const [d, recarregar, erro] = useDados('/locacoes', 15);
  if (!d) return <Tela><Carregando erro={erro} tentar={recarregar} /></Tela>;
  const atuais = d.filter((l) => !['encerrada', 'recusada'].includes(l.situacao));
  const vistas = atuais.length ? atuais : d.slice(0, 1);
  return <Tela titulo={`Olá, ${eu.nome.split(' ')[0]}`}>
    {!vistas.length && <p>Você ainda não tem aluguel.</p>}
    {vistas.map((l) => <Situacao key={l.id} l={l} recarregar={recarregar} />)}
    {vistas.length > 0 && <><Falar dono={dono} /><AvisosNoCelular para="É de graça. O app avisa quando uma conta vai vencer e quando o dono responder." /></>}
    <a className="botao claro" href="#/ver">{atuais.some((l) => l.situacao === 'ativa') ? 'Alugar outra kitnet ou box' : 'Ver kitnets e boxes'}</a>
  </Tela>;
}

function Situacao({ l, recarregar }) {
  const desistir = <Confirmar tipo="link" botao="Desistir do pedido" pergunta="Quer mesmo desistir?" sim="Sim, desistir" acao={async () => { await api(`/locacoes/${l.id}/cancelar`, { corpo: {} }); await recarregar(); }}>{l.documentos.length > 0 && <p>Os documentos deste pedido serão apagados.</p>}</Confirmar>;
  const abertas = l.cobrancas.filter((c) => c.situacao === 'aberta');
  const textos = {
    documentos: ['Termine seu pedido', oQueFalta(l), <Botao onClick={() => avancar(`#/pedido/${l.id}`)}>Continuar</Botao>, desistir],
    analise: !l.tem_documentos ? ['Cadastro feito', 'O dono fez seu cadastro. Agora é só esperar o contrato. Ele aparece aqui nesta tela.'] : ['Pedido enviado', 'Agora é só esperar. O dono vai olhar seus documentos. A resposta aparece aqui nesta tela. Ele também pode chamar você no WhatsApp.', desistir],
    assinar: ['Pedido aprovado!', 'Falta assinar o contrato. O app mostra como fazer.', <Botao onClick={() => avancar(`#/contrato/${l.id}`)}>Assinar o contrato</Botao>, desistir],
    conferir: ['Contrato enviado', 'Agora é só esperar o dono conferir o contrato. A resposta aparece aqui nesta tela.'],
    recusada: ['Pedido encerrado', l.motivo],
    encerrada: ['Aluguel encerrado', `Você saiu em ${dataBR(l.encerrada_em)}.${l.saldo_saida_centavos > 0 ? ` A conta da saída deu ${reais(l.saldo_saida_centavos)} para você receber de volta. ${l.devolvido_em ? `O dono marcou que devolveu em ${dataBR(l.devolvido_em)}.` : 'Se ainda não recebeu, fale com o dono.'}` : ''}`],
  };
  if (l.situacao !== 'ativa') {
    const [t, p, ...botoes] = textos[l.situacao];
    return <section className="cartao"><small>{l.unidade}</small><h2>{t}</h2><p>{p}</p>{l.conta_saida && <details><summary>Ver a conta da saída</summary><LinhasDaSaida {...l.conta_saida} /></details>}{l.vistoria.length > 0 && <VerVistoria l={l} />}{botoes.map((b, i) => <div key={i}>{b}</div>)}{l.situacao === 'encerrada' && <>{abertas.map((c) => <Conta key={c.id} c={c} l={l} />)}<a className="botao claro" href={`#/pagamentos/${l.id}`}>Meus pagamentos e recibos</a><a className="botao claro" href={`#/meucontrato/${l.id}`}>Meu contrato</a></>}</section>;
  }
  const { esperando, agora, depois } = separar(l.cobrancas);
  const novo = !l.cobrancas.some((c) => c.situacao === 'paga');
  const resposta = l.reclamacoes.find((r) => r.resposta);
  const chamados = l.reclamacoes.filter((r) => r.situacao !== 'resolvida').length;
  return <section className="cartao"><h2>{l.unidade}</h2>
    {novo && <p className="bom">Contrato conferido. Aluguel confirmado!</p>}
    {esperando.map((c) => <Conta key={c.id} c={c} l={l} />)}
    {agora.map((c) => <Conta key={c.id} c={c} l={l} />)}
    {!agora.length && !esperando.length && <p className="bom">Tudo pago. Nenhuma conta agora.</p>}
    <Proximas contas={depois} l={l} />
    <Renovacao l={l} recarregar={recarregar} />
    {resposta && <div className="caixa"><p><b>Resposta do dono</b></p><p>Sobre: {resposta.descricao}</p><p>"{resposta.resposta}"</p></div>}
    <Botao tipo="claro" onClick={() => avancar(`#/reclamar/${l.id}`)}>{l.reclamacoes.length ? 'Avisar ou ver problemas' : 'Avisar um problema'}{chamados > 0 && ` (${chamados})`}</Botao>
    <a className="botao claro" href={`#/pagamentos/${l.id}`}>Meus pagamentos</a>
    <a className="botao claro" href={`#/meucontrato/${l.id}`}>Meu contrato e como sair</a>
  </section>;
}

const AvisarAntes = () => <p>Para sair, <b>avise o dono por escrito 30 dias antes</b>. Sem esse aviso, ele pode cobrar o valor de um mês de aluguel. É o que diz a lei do aluguel (Lei 8.245, artigo 6º).</p>;

// Perto do fim do prazo, o app pergunta se a pessoa quer continuar. Depois mostra o contrato novo para assinar.
function Renovacao({ l, recarregar }) {
  const responder = async (quer) => { await api(`/locacoes/${l.id}/quer-renovar`, { metodo: 'PUT', corpo: { quer } }); await recarregar(); };
  const r = l.renovacao;
  const sair = <Confirmar tipo="link" botao="Não quero continuar" pergunta={l.fim < hoje() ? 'Você quer sair?' : 'Você quer sair no fim do contrato?'} sim="Sim, vou sair" acao={() => responder(false)}><p>O dono vai saber que você quer sair. Depois, você escolhe o dia aqui no app. Se mudar de ideia, é só responder de novo aqui.</p>{l.avisar_30 && <AvisarAntes />}</Confirmar>;
  if (r?.situacao === 'assinar') return <div className="caixa"><p><b>Seu contrato novo está pronto</b></p><p>De {dataBR(r.inicio)} até {dataBR(r.fim)}, por <b>{reais(r.valor_centavos)}</b> por mês.{r.valor_centavos !== l.valor_atual && ` Hoje você paga ${reais(l.valor_atual)}.`}</p>{r.motivo && <p>O dono pediu para assinar de novo: {r.motivo}</p>}<Botao onClick={() => avancar(`#/renovar/${l.id}`)}>Ler e assinar</Botao>{sair}</div>;
  if (r) return <p className="caixa">Você já enviou o contrato novo, de {dataBR(r.inicio)} até {dataBR(r.fim)}, por {reais(r.valor_centavos)} por mês. Agora é só esperar o dono conferir.</p>;
  if (l.saida_em) return <div className="caixa"><p><b>Você avisou que vai sair em {dataBR(l.saida_em)}</b></p><p>O dono já sabe. O último aluguel é só pelos dias que você usar.</p><a className="botao link" href={`#/meucontrato/${l.id}`}>Ver ou mudar</a></div>;
  if (l.renovado_de) return <p className="caixa">Contrato renovado até {dataBR(l.fim)}.{l.valor_atual !== l.valor_centavos && ` A partir de ${dataBR(l.renovado_de)}, o aluguel é de ${reais(l.valor_centavos)} por mês.`}</p>;
  if (!l.terminando) return null;
  const prazo = <p>{l.fim < hoje() ? 'Seu contrato terminou' : 'Seu contrato termina'} em <b>{dataBR(l.fim)}</b>.{l.fim < hoje() && ' Enquanto você e o dono não resolvem, as contas continuam no mesmo valor.'}</p>;
  if (l.quer_renovar === 'sim') return <div className="caixa">{prazo}<p>Você disse que quer continuar. O dono vai mandar o contrato novo por aqui.</p>{sair}</div>;
  if (l.quer_renovar === 'nao') return <div className="caixa">{prazo}<p>Você disse que vai sair. Agora avise o dia. O último aluguel é só pelos dias que você usar.{l.fim >= hoje() && l.multa_centavos > 0 && ` Se sair antes de ${dataBR(l.fim)}, tem multa.`}</p>{l.avisar_30 && <AvisarAntes />}<a className="botao" href={`#/sair/${l.id}`}>Avisar o dia da saída</a><Quero responder={responder} tipo="link">Mudei de ideia, quero continuar</Quero></div>;
  return <div className="caixa atencao">{prazo}<p>Quer continuar {l.tipo === 'box' ? 'usando' : 'morando'} aqui ({l.unidade})? O dono manda o contrato novo, e você só assina se concordar.</p><Quero responder={responder}>Quero continuar</Quero>{sair}</div>;
}
function Quero({ responder, tipo, children }) {
  const a = useAcao();
  return <><Botao tipo={tipo} ocupado={a.ocupado} onClick={() => a.fazer(() => responder(true))}>{children}</Botao><Erro>{a.erro}</Erro></>;
}

// Conta para daqui a mais de 5 dias não fica em destaque, para ninguém achar que precisa pagar de novo.
// Só quem ainda não pagou nada vê a primeira conta em destaque, mesmo que falte mais tempo.
function separar(cobrancas) {
  const abertas = cobrancas.filter((c) => c.situacao === 'aberta');
  const esperando = abertas.filter((c) => c.informada_em);
  const pagar = abertas.filter((c) => !c.informada_em);
  const jaPagou = esperando.length > 0 || cobrancas.some((c) => c.situacao === 'paga');
  const agora = pagar.filter((c, i) => c.faltam <= 5 || c.nao_caiu_em || (i === 0 && !jaPagou));
  return { esperando, agora, depois: pagar.filter((c) => !agora.includes(c)) };
}
const Proximas = ({ contas, l }) => contas.length > 0 && <><p><b>{contas.length > 1 ? 'Próximas contas' : 'Próxima conta'}</b><br />Ainda não precisa pagar. Se quiser pagar antes, toque na conta.</p>
  <ul className="lista">{contas.map((c) => <li key={c.id}><a href={`#/pagar/${l.id}/${c.id}`}><span>{c.descricao}<small>{quando(c)}</small></span><b>{reais(c.valor_hoje)}</b></a></li>)}</ul></>;

const kwh = (p) => `R$ ${p.toFixed(Math.round(p * 10000) % 100 ? 4 : 2).replace('.', ',')}`;
const ContaLuz = ({ luz }) => <div className="porque"><p>Seu aluguel já inclui <b>{luz.cota} kWh</b> de luz por mês. kWh é o número do relógio de luz.</p>
  <p>Você usou {luz.usado}. Passou {luz.usado - luz.cota}.</p><p>{luz.usado - luz.cota} × {kwh(luz.preco)} = <b>{reais(Math.round((luz.usado - luz.cota) * luz.preco * 100))}</b></p>
  {luz.foto_id && <details><summary>Ver a foto do relógio</summary><img className="previa" src={`/api/arquivos/${luz.foto_id}`} alt="Foto do relógio de luz" /></details>}</div>;
const NOME = { aluguel: 'o aluguel', luz: 'a luz', caucao: 'o caução', acerto: 'o que faltou' };

const linkComprovante = (c, l) => `#/comprovante/${l.id}/${c.id}`;
const Conta = ({ c, l }) => c.informada_em ? <div className="cartao"><b>{c.descricao}: {reais(c.valor_hoje)}</b><p>Você já avisou que pagou. Não precisa pagar de novo. Falta só o dono confirmar.</p><a className="botao link" href={linkComprovante(c, l)}>{c.comprovante_id ? 'Ver ou trocar o comprovante' : 'Mandar o comprovante (se quiser)'}</a></div> : <div className={`conta ${c.faltam < 0 ? 'ruim' : c.faltam <= 5 ? 'perto' : ''}`}>
  <span><b>{c.descricao}</b></span><strong>{reais(c.valor_hoje)}</strong>
  <span>{quando(c)}{c.valor_hoje > c.valor_centavos && ' (com multa e juros)'}</span>{c.luz && <ContaLuz luz={c.luz} />}
  {c.nao_caiu_em ? <><p><b>O dono não achou este pagamento.</b> Confira no seu banco. Se você já pagou, mande o comprovante.</p>
    <a className="botao" href={linkComprovante(c, l)}>Já paguei, mandar o comprovante</a><a className="botao claro" href={`#/pagar/${l.id}/${c.id}`}>Ainda não paguei</a></>
    : <a className={`botao ${c.faltam > 5 ? 'claro' : ''}`} href={`#/pagar/${l.id}/${c.id}`}>Pagar {NOME[c.tipo]}</a>}
</div>;

function useLocacao(id) {
  return useDados(`/locacoes/${id}`);
}

// O passo fica no endereço (#/pedido/5/verso) para o botão voltar do celular ir ao passo anterior.
// Com "trocar", a pessoa veio de "Tudo pronto?" corrigir uma coisa só e volta para lá.
export function Pedido({ id, passo, trocar }) {
  const [l, recarregar, erro] = useLocacao(id);
  const [digitado, setCpf] = useState(null);
  const [escolhida, setFoto] = useState(null);
  const a = useAcao();
  const jaFoi = l && l.situacao !== 'documentos' && passo !== 'enviado';
  useEffect(() => { if (jaFoi) trocarPor('#/'); }, [jaFoi]);
  if (!l || jaFoi) return <Tela voltar="#/"><Carregando erro={erro} tentar={recarregar} /></Tela>;
  if (l.situacao !== 'documentos') return <Tela titulo="Pedido enviado!" voltar="#/"><p className="bom">Recebemos seu pedido: {l.unidade}.</p><p>O dono vai olhar seus documentos. A resposta aparece na tela de início. Ele também pode chamar você no WhatsApp.</p><Botao onClick={voltarUma}>Ir para o início</Botao></Tela>;
  const total = l.documentos_pedidos.length + 1;
  const pendentes = l.documentos_pedidos.filter((t) => !l.documentos.some((d) => d.tipo === t));
  const falta = l.documentos_pedidos.includes(passo) ? passo : pendentes[0];
  const foto = escolhida?.tipo === falta ? escolhida : null;
  const cpf = digitado ?? cpfBR(l.cpf ?? '');
  const continuar = () => {
    if (trocar) return voltarUma();
    history.replaceState(history.state, '', `#/pedido/${id}/${falta}`);
    avancar(`#/pedido/${id}/${pendentes.find((t) => t !== falta) ?? 'fim'}`);
  };
  // O CPF é sempre o passo 1, mesmo de quem já tem CPF no app: só confere e continua.
  if (!l.cpf || passo === 'cpf' || (!passo && !l.documentos.length)) return <Tela titulo={l.cpf ? 'Seu CPF está certo?' : 'Qual é o seu CPF?'} voltar="#/">{!trocar && <p className="passo">Passo 1 de {total}</p>}
    <form onSubmit={(e) => { e.preventDefault(); a.fazer(async () => { await api(`/locacoes/${id}/cpf`, { metodo: 'PUT', corpo: { cpf } }); await recarregar(); setCpf(null); if (trocar) return voltarUma(); history.replaceState(history.state, '', `#/pedido/${id}/cpf`); avancar(`#/pedido/${id}/${pendentes[0] ?? 'fim'}`); }); }}>
      <Campo rotulo="CPF" inputMode="numeric" placeholder="000.000.000-00" value={cpf} onChange={(e) => setCpf(cpfBR(e.target.value))} />
      <Botao type="submit" ocupado={a.ocupado}>Continuar</Botao><Erro>{a.erro}</Erro></form>
    <p className="miudo">Só o dono abre seus documentos. <a href="#/seusdados">O que fazemos com seus dados</a></p></Tela>;
  if (falta) {
    const [t, ajuda] = DOC[falta];
    const enviado = l.documentos.find((d) => d.tipo === falta);
    return <Tela titulo={t} voltar="#/">{!trocar && <p className="passo">Passo {l.documentos_pedidos.indexOf(falta) + 2} de {total}</p>}<p>{ajuda}</p>
      {enviado && !foto && <><p className="bom">Você já enviou esta foto.</p><Foto id={enviado.arquivo_id} /><Botao onClick={continuar}>Está certa, continuar</Botao><p>Ou troque por outra:</p></>}
      {!foto ? <Escolher tipo={enviado ? 'claro' : ''} aoEscolher={(x) => setFoto({ tipo: falta, ...x })} /> : <>
        {foto.pdf ? <p className="caixa">Arquivo escolhido: {foto.nome}</p> : <img className="previa" src={foto.url} alt="Foto do documento" />}
        <p><b>{foto.pdf ? 'É este arquivo?' : 'Dá para ler tudo na foto?'}</b></p>
        <Botao ocupado={a.ocupado} onClick={() => a.fazer(async () => { await api(`/locacoes/${id}/documentos/${falta}`, { arquivo: foto.dados }); await recarregar(); setFoto(null); continuar(); })}>Sim, enviar</Botao>
        <Botao tipo="claro" onClick={() => setFoto(null)}>{foto.pdf ? 'Não, escolher outro' : 'Não, tirar outra'}</Botao><Erro>{a.erro}</Erro></>}
    </Tela>;
  }
  return <Tela titulo="Tudo pronto?" voltar="#/">
    <div className="caixa"><p>Você quer alugar:</p><h2>{l.unidade}</h2><p className="preco">{reais(l.unidade_valor)} <small>por mês</small></p>{l.unidade_caucao > 0 && <p>Caução na entrada: {reais(l.unidade_caucao)}</p>}<p>Seu CPF: <b>{cpfBR(l.cpf)}</b></p></div>
    <p>Está quase! Falta só tocar no botão abaixo. Você ainda não paga nada agora.</p>
    <Botao ocupado={a.ocupado} onClick={() => a.fazer(async () => { await api(`/locacoes/${id}/enviar`, { corpo: {} }); concluir(`#/pedido/${id}/enviado`); await recarregar(); })}>Enviar meu pedido</Botao><Erro>{a.erro}</Erro>
    <details><summary>Corrigir alguma coisa</summary>{['cpf', ...l.documentos_pedidos].map((p) => <Botao key={p} tipo="claro" onClick={() => avancar(`#/pedido/${id}/${p}/trocar`)}>Trocar {NOME_DOC[p] ?? 'o CPF'}</Botao>)}</details>
  </Tela>;
}

function Escolher({ aoEscolher, tipo }) {
  const a = useAcao();
  const pegar = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) a.fazer(async () => { const dados = await prepararArquivo(f); aoEscolher({ dados, nome: f.name, pdf: dados === f, url: URL.createObjectURL(dados) }); }); };
  return <>
    <label className={`botao ${tipo}`}>{a.ocupado ? 'Aguarde…' : 'Tirar foto'}<input type="file" accept="image/*" capture="environment" className="escondido" onChange={pegar} /></label>
    <label className="botao claro">Escolher do celular<input type="file" accept="image/*,application/pdf" className="escondido" onChange={pegar} /></label>
    <Erro>{a.erro}</Erro></>;
}

// O passo fica no endereço (#/contrato/5/2), como no pedido: o voltar vai ao passo anterior.
// Serve também para a renovação (#/renovar/5/2), que se assina do mesmo jeito.
export function Contrato({ id, passo: noEndereco, dono, renovar }) {
  const [aluguel, recarregar, erro] = useLocacao(id);
  const l = aluguel && (renovar ? aluguel.renovacao ?? { situacao: 'nenhuma' } : aluguel);
  const base = renovar ? 'renovar' : 'contrato';
  const arquivo = renovar ? `contrato-renovacao-${l?.unidade}` : `contrato-${l?.unidade}`;
  const [baixou, setBaixou] = useState(false);
  const enviado = noEndereco === 'enviado';
  const ajuda = noEndereco === 'ajuda';
  const passo = ajuda ? 2 : Number(noEndereco) || 1;
  const vai = (n) => avancar(`#/${base}/${id}/${n}`);
  const jaFoi = l && l.situacao !== 'assinar' && !enviado;
  useEffect(() => { if (jaFoi) trocarPor('#/'); }, [jaFoi]); // o início conta como o aluguel está
  if (!l || jaFoi || (enviado && l.situacao === 'assinar')) return <Tela voltar="#/"><Carregando erro={erro} tentar={recarregar} /></Tela>;
  if (l.situacao !== 'assinar') return <Tela titulo="Contrato enviado!" voltar="#/"><p className="bom">Deu certo. O contrato assinado chegou.</p><p>Agora o dono confere. A resposta aparece na tela de início.</p><Botao onClick={voltarUma}>Ir para o início</Botao></Tela>;
  return <Tela titulo={renovar ? 'Renovar o contrato' : 'Assinar o contrato'} voltar="#/">
    {l.motivo && <p className="caixa atencao">O dono pediu para assinar de novo: {l.motivo}</p>}
    <p className="passo">Passo {passo} de 3</p>
    {passo === 1 && <><h2>Leia e guarde o contrato</h2>
      <div className="caixa"><p><b>{l.unidade}</b></p><p>Aluguel: {reais(l.valor_centavos)} por mês</p>{!renovar && <p>Para pagar todo dia {diaDoVencimento(l)}. O primeiro vence em {dataBR(vencimentoDoMes(l.inicio, 1, l.dia_vencimento))}</p>}{l.caucao_centavos > 0 && <p>Caução: {reais(l.caucao_centavos)}, para pagar depois que o dono conferir o contrato</p>}<p>De {dataBR(l.inicio)} até {dataBR(l.fim)}</p></div>
      {baixou ? <><p className="bom">Contrato guardado no seu celular. O nome dele é "{arquivo}".</p><Botao onClick={() => vai(2)}>Continuar</Botao></>
        : <a className="botao claro" href={`#/${renovar ? 'lerrenovacao' : 'lercontrato'}/${id}`}>Ler o contrato aqui</a>}
      <a className={`botao ${baixou ? 'link' : ''}`} href={`/api/arquivos/${l.contrato_id}?baixar=1`} download onClick={() => setBaixou(true)}>{baixou ? 'Guardar de novo' : 'Guardar no celular'}</a>
      {!baixou && <Botao tipo="link" onClick={() => vai(2)}>Já guardei, continuar</Botao>}</>}
    {passo === 2 && !ajuda && <><h2>Assine no site do Gov.br</h2>
      <p>É de graça. Você precisa da senha do Gov.br, a mesma do INSS e da carteira de trabalho no celular.</p>
      <a className="botao" href="https://assinador.iti.br" target="_blank" rel="noreferrer">Tenho a senha, abrir o site</a>
      <Botao tipo="claro" onClick={() => vai('ajuda')}>Não tenho ou não consegui</Botao>
      <p>Lá no site:</p>
      <ol><li>Escolha o contrato que você guardou.</li><li>Toque no fim da última página e em <b>Assinar</b>.</li><li>Baixe o arquivo assinado e <b>volte para cá</b>.</li></ol>
      <Botao onClick={() => vai(3)} tipo="claro">Já assinei</Botao></>}
    {passo === 2 && ajuda && <><h2>Sem problema</h2>
      <p>Você pode assinar no papel com o dono. Mande uma mensagem para ele.</p>
      <Falar dono={dono} msg="Oi! Não consegui assinar o contrato pelo Gov.br. Podemos assinar no papel?" />
      <p>Se quiser tentar de novo: se o site falar em conta <b>bronze</b>, falta confirmar quem você é. Abra o aplicativo <b>gov.br</b> e siga o pedido de mostrar o rosto para a câmera.</p>
      <Botao tipo="claro" onClick={voltarUma}>Tentar de novo</Botao></>}
    {passo === 3 && <><h2>Envie o contrato assinado</h2><p>Escolha o arquivo que você baixou do Gov.br. O nome dele costuma terminar com <b>assinado</b>.</p>
      <Enviar caminho={`/locacoes/${id}${renovar ? '/renovacao' : ''}/assinado`} aceita="application/pdf" aoEnviar={async () => { concluir(`#/${base}/${id}/enviado`); await recarregar(); }}>Escolher o arquivo</Enviar></>}
  </Tela>;
}

const SemContrato = () => <Tela titulo="Contrato" voltar="#/"><p>Não tem contrato para mostrar aqui.</p><a className="botao" href="#/">Ir para o início</a></Tela>;
export function LerContrato({ id, pai = '#/', renovar }) {
  const [l, r, erro] = useLocacao(id);
  if (!l) return <Tela titulo="Contrato" voltar={pai}><Carregando erro={erro} tentar={r} /></Tela>;
  const texto = (renovar ? l.renovacao : l)?.contrato_texto;
  if (!texto) return <SemContrato />;
  return <Tela titulo="Contrato" voltar={pai}><div className="contrato">{texto}</div><Botao onClick={() => voltarPara(pai)}>Terminei de ler</Botao></Tela>;
}

// O comprovante é opcional: sem ele, o dono confere no banco como sempre.
// Se o dono disse que não achou o dinheiro, o comprovante de antes não conta mais: é preciso mandar outro.
const mandou = (c) => c.comprovante_id && !c.nao_caiu_em;
function Comprovante({ c, feito }) {
  const [trocou, setTrocou] = useState(false);
  return <>{mandou(c) && <><p className="bom" role="status">{trocou ? 'Comprovante trocado. O dono já pode ver o novo.' : 'Comprovante enviado. O dono já pode ver.'}</p><a className="botao link" href={`/api/arquivos/${c.comprovante_id}?baixar=1`} download>Baixar o que você mandou</a></>}
    <Enviar tipo="claro" caminho={`/cobrancas/${c.id}/comprovante`} aoEnviar={async () => { setTrocou(Boolean(mandou(c))); await feito(); }}>{mandou(c) ? 'Trocar o comprovante' : 'Mandar o comprovante'}</Enviar></>;
}
export function MandarComprovante({ id }) {
  const [d, r, erro] = useDados(`/cobrancas/${id}/pagar`);
  if (!d) return <Tela titulo="Comprovante" voltar="#/"><Carregando erro={erro} tentar={r} /></Tela>;
  const c = d.cobranca;
  if (c.situacao === 'paga') return <Tela titulo="Conta paga" voltar="#/"><p className="bom">{c.descricao}: o dono já confirmou o pagamento.</p><p>Não precisa mandar o comprovante.</p></Tela>;
  if (!c.informada_em && !c.nao_caiu_em) return <Tela titulo="Comprovante" voltar="#/"><p>Primeiro pague a conta e avise o dono.</p><a className="botao" href={`#/pagar/${c.locacao_id}/${id}`}>Ir para a conta</a></Tela>;
  return <Tela titulo="Comprovante" voltar="#/"><p>{c.descricao}: <b>{reais(c.valor_hoje)}</b>.</p>
    {!mandou(c) && <p>É a tela que o banco mostra depois do Pix. Tire uma foto ou um print dela e escolha aqui.</p>}
    {c.nao_caiu_em && <p className="caixa">{c.comprovante_id && 'O dono já viu o que você mandou antes e não achou o dinheiro. Confira se era desta conta e mande outra vez. '}Quando você mandar, o dono fica sabendo de novo que você pagou.</p>}
    <Comprovante c={c} feito={r} />
    {mandou(c) && <Botao onClick={voltarUma}>Pronto</Botao>}</Tela>;
}

export function Pagar({ id, loc, dono }) {
  const [avisado, setAvisado] = useState(false);
  const [d, recarregar, erro] = useDados(`/cobrancas/${id}/pagar`);
  const [copiado, setCopiado] = useState(false);
  if (!d) return <Tela titulo="Pagar" voltar="#/"><Carregando erro={erro} tentar={recarregar} /></Tela>;
  if (d.cobranca.situacao === 'paga') return <Tela titulo="Conta paga" voltar="#/"><p className="bom">{d.cobranca.descricao}: o dono já confirmou o pagamento.</p><a className="botao claro" href={`#/pagamentos/${loc}`}>Ver meus pagamentos</a></Tela>;
  if (avisado || d.cobranca.informada_em) return <Tela titulo="Aviso enviado!" voltar="#/"><p className="bom">Não precisa pagar de novo.</p><p>Agora o dono confere e confirma no app.</p><p>Se quiser ajudar o dono a achar o pagamento, mande a foto ou o print do comprovante. Não é obrigatório.</p><Comprovante c={d.cobranca} feito={recarregar} /><Botao onClick={() => trocarPor('#/')}>Ir para o início</Botao></Tela>;
  const copiar = async () => {
    try { await navigator.clipboard.writeText(d.pix); } catch {
      // sem https (teste no Wi-Fi) o navegador não deixa usar a área de transferência nova
      const t = document.createElement('textarea'); t.value = d.pix; document.body.append(t); t.select(); document.execCommand('copy'); t.remove();
    }
    setCopiado(true);
  };
  return <Tela titulo={`Pagar ${reais(d.cobranca.valor_hoje)}`} voltar="#/"><p>{d.cobranca.descricao}. {quando(d.cobranca)}.</p>{d.luz && <ContaLuz luz={d.luz} />}
    {d.pix ? <>
      <h2>Pagar com Pix</h2>
      {copiado ? <><p className="bom">Código copiado. Agora saia daqui e abra o aplicativo do seu banco.</p><Botao tipo="link" onClick={copiar}>Copiar de novo</Botao></> : <Botao onClick={copiar}>Copiar código Pix</Botao>}
      <ol><li>Toque em <b>Copiar código Pix</b>.</li><li>Abra o aplicativo do seu banco.</li><li>Entre em <b>Pix</b> e escolha <b>Pix copia e cola</b>.</li><li>Cole o código e confirme.</li>{!d.automatico && <li>Volte aqui e toque em <b>Já paguei, avisar o dono</b>.</li>}</ol>
      {!d.automatico && dono?.nome && <p className="caixa">O dinheiro vai para <b>{dono.nome}</b>. Confira o nome no banco. Se for outro, fale com o dono antes de pagar.</p>}
      <details><summary>Pagar usando outro celular</summary><p>No outro celular, abra o aplicativo do banco, entre em Pix e aponte a câmera para este desenho.</p><img className="qr" src={d.qr} alt="Código para o outro celular ler" /></details>
    </> : <div className="caixa"><p>O Pix ainda não está pronto. Combine o pagamento com o dono.</p><Falar dono={dono} msg="Oi! Quero pagar o aluguel. Qual é a chave Pix?" /></div>}
    {d.boleto_url && <a className="botao claro" href={d.boleto_url} target="_blank" rel="noreferrer">Ver o boleto</a>}
    {d.automatico ? <p className="caixa">Depois de pagar, o app dá baixa sozinho. Pode levar alguns minutos no Pix e até 2 dias úteis no boleto.</p>
      : <><h2>Já pagou?</h2><Confirmar botao="Já paguei, avisar o dono" pergunta="O banco mostrou que o Pix foi feito?" sim="Sim, já paguei" acao={async () => { await api(`/cobrancas/${id}/informar`, { corpo: {} }); setAvisado(true); }} /></>}
    <a className="botao link" href={`#/pagamentos/${loc}`}>Ver meus pagamentos</a>
  </Tela>;
}

export function Pagamentos({ id }) {
  const [l, r, erro] = useLocacao(id);
  if (!l) return <Tela titulo="Meus pagamentos" voltar="#/"><Carregando erro={erro} tentar={r} /></Tela>;
  const lista = l.cobrancas.filter((c) => c.situacao !== 'cancelada');
  const { esperando, agora, depois } = separar(lista);
  const pagas = lista.filter((c) => c.situacao === 'paga').sort(maisNovaPrimeiro);
  return <Tela titulo="Meus pagamentos" voltar="#/">
    {agora.length > 0 && <><h2>Para pagar</h2>{agora.map((c) => <Conta key={c.id} c={c} l={l} />)}</>}
    {!agora.length && !esperando.length && <p className="bom">Nenhuma conta agora.</p>}
    {esperando.length > 0 && <><h2>Esperando o dono confirmar</h2>{esperando.map((c) => <Conta key={c.id} c={c} l={l} />)}</>}
    <Proximas contas={depois} l={l} />
    {l.leituras[0] && !l.leituras[0].inicial && l.leituras[0].usado <= l.leituras[0].cota && <p className="caixa">Luz de {dataBR(l.leituras[1]?.data ?? l.inicio)} a {dataBR(l.leituras[0].data)}: você usou {l.leituras[0].usado} kWh e o aluguel inclui {l.leituras[0].cota}. Não passou, então não tem conta a mais.</p>}
    <h2>Já pagos</h2>{pagas.length ? <ul className="lista">{pagas.map((c) => <li key={c.id} className="recebido"><span>{c.forma === 'descontado do caução' ? 'Caução usado na conta da saída' : c.descricao}<small>{c.forma === 'descontado do caução' ? 'Em' : 'Pago em'} {dataBR(c.paga_em)}{c.valor_pago_centavos !== c.valor_centavos && `. A conta era de ${reais(c.valor_centavos)}`}</small></span><b>{reais(c.valor_pago_centavos)}</b><Recibo c={c} /></li>)}</ul> : <p>Nenhum pagamento ainda.</p>}
  </Tela>;
}

export function MeuContrato({ id, dono }) {
  const [l, r, erro] = useLocacao(id);
  const [desistiu, setDesistiu] = useState(false);
  if (!l) return <Tela titulo="Meu contrato" voltar="#/"><Carregando erro={erro} tentar={r} /></Tela>;
  if (!l.inicio) return <SemContrato />;
  const arq = l.final_id ?? l.assinado_id ?? l.contrato_id;
  return <Tela titulo="Meu contrato" voltar="#/">
    <div className="caixa"><p><b>{l.unidade}</b></p><p>Aluguel: {reais(l.valor_atual)} por mês, para pagar todo dia {diaDoVencimento(l)}</p>{l.renovado_de && <p>Contrato renovado. A partir de {dataBR(l.renovado_de)}: {reais(l.valor_centavos)} por mês</p>}{l.caucao_centavos > 0 && <p>Caução: {reais(l.caucao_centavos)}.{l.situacao !== 'encerrada' && ' Fica guardado para a sua saída.'}</p>}{l.cota !== null && <p>Luz incluída: {l.cota} kWh por mês</p>}<p>De {dataBR(l.inicio)} até {dataBR(l.fim)}</p></div>
    {l.contrato_texto && <a className="botao claro" href={`#/lercontrato/${id}`}>Ler o contrato</a>}
    {arq && <a className="botao claro" href={`/api/arquivos/${arq}?baixar=1`} download>Baixar o contrato</a>}
    <Renovacoes l={l} />{l.vistoria.length > 0 && <VerVistoria l={l} />}
    {l.situacao === 'ativa' && l.saida_em && <><h2>Sua saída</h2>
      <p className="bom">Em {dataBR(l.aviso_saida_em)}, você avisou que vai sair em {dataBR(l.saida_em)}.</p>
      {avisoCurto(l, l.saida_em, l.aviso_saida_em) && <div className="caixa atencao"><p>São menos de 30 dias entre o aviso e a saída.</p><AvisarAntes /></div>}
      <p>As contas continuam até o dono encerrar o aluguel. Combine com ele a entrega da chave.</p>
      <a className="botao claro" href={`#/sair/${id}`}>Mudar o dia ou ver a conta</a>
      <Confirmar tipo="link" botao="Não vou mais sair" pergunta="Quer continuar no aluguel?" sim="Sim, não vou mais sair" acao={async () => { await api(`/locacoes/${id}/aviso-saida`, { metodo: 'PUT', corpo: { data: null } }); setDesistiu(true); await r(); }}><p>O aviso some da tela do dono, mas ele não recebe mensagem. Se vocês já combinaram a saída, fale com ele.</p></Confirmar>
      <Falar dono={dono} msg={`Oi! Quero conversar sobre a minha saída (${l.unidade}).`} /></>}
    {l.situacao === 'ativa' && !l.saida_em && <>{desistiu && <p className="bom" role="status" ref={aoCentro}>Seu aviso foi apagado. O aluguel continua.</p>}<h2>Quer sair?</h2>
      <p>{l.saida_hoje > 0 ? <>Se você sair hoje, a multa é de <b>{reais(l.saida_hoje)}</b>. Ela diminui a cada dia.</> : l.fim > hoje() ? 'Você pode sair antes do fim do contrato sem multa.' : `Seu prazo ${l.fim < hoje() ? 'já terminou' : 'termina hoje'}. Não tem multa do contrato.`}</p>
      {l.avisar_30 ? <div className="caixa atencao"><AvisarAntes /></div>
        : <p>{l.saida_hoje > 0 && l.caucao_centavos > 0 && 'A multa pode ser descontada do seu caução. '}{l.tipo === 'box' ? 'Combine o dia com o dono antes de sair.' : 'Avise o dono antes de sair.'}</p>}
      <a className="botao" href={`#/sair/${id}`}>Avisar o dia da saída</a>
      <Falar dono={dono} msg={`Oi! Quero conversar sobre a minha saída (${l.unidade}).`} /></>}
  </Tela>;
}

const VerVistoria = ({ l }) => <a className="botao claro" href={`#/vistoria/${l.id}`}>Ver as fotos da entrada e da saída</a>;
export function Vistoria({ id }) {
  const [l, r, erro] = useLocacao(id);
  if (!l) return <Tela titulo="Fotos da entrada e da saída" voltar="#/"><Carregando erro={erro} tentar={r} /></Tela>;
  return <Tela titulo="Fotos da entrada e da saída" voltar="#/"><p>O dono tirou estas fotos para mostrar como estava ({l.unidade}). Se alguma não estiver certa, fale com ele.</p>
    {!l.vistoria.length && <p>Nenhuma foto ainda.</p>}
    {[['entrada', 'Na entrada'], ['saida', 'Na saída']].map(([m, t]) => l.vistoria.some((f) => f.momento === m) && <div key={m}><h2>{t}</h2><FotosVistoria l={l} momento={m} /></div>)}
  </Tela>;
}

// Escolhe o dia, vê a conta daquele dia e confirma. O aluguel só termina quando o dono encerra.
export function AvisarSaida({ id }) {
  const [l, r, erro] = useLocacao(id);
  const [escolhido, setDia] = useState();
  const [pronto, setPronto] = useState(false);
  const dia = escolhido ?? l?.saida_em ?? '';
  const vale = dia >= hoje(); // vazio também não vale
  const [conta, contar, erroConta] = useDados(vale ? `/locacoes/${id}/saida?data=${dia}` : `/locacoes/${id}`);
  if (!l) return <Tela titulo="Avisar a saída" voltar="#/"><Carregando erro={erro} tentar={r} /></Tela>;
  if (l.situacao !== 'ativa') return <Tela titulo="Avisar a saída" voltar="#/"><p>Este aluguel não está em andamento.</p><a className="botao" href="#/">Ir para o início</a></Tela>;
  if (pronto) return <Tela titulo="Aviso guardado!" voltar="#/"><p className="bom">O dono já pode ver que você vai sair em {dataBR(dia)}.</p><p>Combine com ele a entrega da chave. Se mudar de ideia, toque em "Meu contrato e como sair".</p><Botao onClick={() => trocarPor('#/')}>Ir para o início</Botao></Tela>;
  const certa = vale && conta?.saida === dia ? conta : null; // a conta do dia anterior não aparece enquanto a nova não chega
  return <Tela titulo="Que dia você vai sair?" voltar={`#/meucontrato/${id}`}>
    <Campo rotulo="Dia da saída" ajuda="O dia em que você entrega a chave." type="date" min={hoje()} value={dia} onChange={(e) => setDia(e.target.value)} />
    {dia && !vale && <Erro>Esse dia já passou. Escolha de hoje em diante.</Erro>}
    {vale && !certa && <Carregando erro={erroConta} tentar={contar} />}
    {certa && <><div className="caixa">{certa.multa > 0 ? <p>Saindo em {dataBR(dia)}, a multa é de <b>{reais(certa.multa)}</b>, porque o contrato vai até {dataBR(l.fim)}.</p> : <p>Saindo em {dataBR(dia)}, <b>não tem multa</b> do contrato.</p>}
        <p>{certa.saldo === 0 ? 'No total, você não teria nada a pagar nem a receber.' : <>No total, você {certa.saldo < 0 ? 'pagaria' : 'receberia de volta'} cerca de <b className="preco">{reais(Math.abs(certa.saldo))}</b>.</>}</p>
        <p>A conta já inclui os aluguéis até lá{l.cobrancas.some((c) => c.tipo === 'caucao' && c.situacao === 'paga') && ' e o seu caução'}. É uma estimativa. Luz, consertos e pagamentos feitos até lá mudam o valor.{l.tipo === 'kitnet' && l.cobrancas.some((c) => c.tipo === 'caucao' && c.situacao === 'paga') && ' O rendimento da poupança do caução não está incluído.'}</p></div>
      <details><summary>Ver a conta toda</summary><LinhasDaSaida {...certa} /><p><b>{certa.saldo >= 0 ? 'Para você receber: ' : 'Para você pagar: '}{reais(Math.abs(certa.saldo))}</b></p></details>
      {avisoCurto(l, dia) && <div className="caixa atencao"><p>Faltam menos de 30 dias para essa saída.</p><AvisarAntes /></div>}
      <Confirmar tipo="" botao="Avisar o dono" pergunta={`Avisar que você vai sair em ${dataBR(dia)}?`} sim="Sim, avisar" acao={async () => { await api(`/locacoes/${id}/aviso-saida`, { metodo: 'PUT', corpo: { data: dia } }); setPronto(true); }}><p>Você pode mudar o dia ou desistir depois.</p>{l.renovacao && <p>O contrato novo que está esperando assinatura é cancelado.</p>}</Confirmar></>}
  </Tela>;
}

const PROBLEMAS = ['Água ou vazamento', 'Luz ou tomada', 'Porta, janela ou fechadura', 'Barulho ou vizinho', 'Outro problema'];
const SIT = { aberta: 'Enviado', andamento: 'Sendo resolvido', resolvida: 'Resolvido' };
export function Reclamar({ id, passo }) {
  const [l, recarregar, erro] = useLocacao(id);
  const [descricao, setDescricao] = useState('');
  const [foto, setFoto] = useState(null);
  const [semFoto, setSemFoto] = useState(false);
  const a = useAcao();
  if (!l) return <Tela titulo="Avisar um problema" voltar="#/"><Carregando erro={erro} tentar={recarregar} /></Tela>;
  const assunto = PROBLEMAS[passo];
  if (passo === 'enviado') return <Tela titulo="Problema enviado!" voltar="#/"><p className="bom">O dono já pode ver seu aviso.</p>{semFoto && <p className="caixa atencao">A foto não foi enviada, mas o aviso foi.</p>}<p>A resposta dele aparece na tela de início.</p><Botao onClick={voltarUma}>Ir para o início</Botao></Tela>;
  if (assunto) return <Tela titulo={assunto} voltar={`#/reclamar/${id}`}>
    <Campo rotulo="O que está acontecendo?" linhas={4} placeholder="Diga o que é e em que lugar" value={descricao} onChange={(e) => { setDescricao(e.target.value); a.setErro(''); }} />
    {foto && <img className="previa" src={foto.url} alt="Foto do problema" />}
    <label className="botao claro">{foto ? 'Trocar a foto' : 'Colocar uma foto (se quiser)'}<input type="file" accept="image/*" className="escondido" onChange={(e) => { const f = e.target.files[0]; if (f) a.fazer(async () => { const dados = await prepararArquivo(f); setFoto({ dados, url: URL.createObjectURL(dados) }); }); }} /></label>
    <Botao ocupado={a.ocupado} onClick={() => a.fazer(async () => {
      const r = await api(`/locacoes/${id}/reclamacoes`, { corpo: { assunto, descricao } });
      if (foto) await api(`/reclamacoes/${r.id}/foto`, { arquivo: foto.dados }).catch(() => setSemFoto(true));
      concluir(`#/reclamar/${id}/enviado`);
    })}>Enviar</Botao><Erro>{a.erro}</Erro></Tela>;
  return <Tela titulo="Qual é o problema?" voltar="#/">
    {PROBLEMAS.map((p, i) => <Botao key={p} tipo="claro" onClick={() => avancar(`#/reclamar/${id}/${i}`)}>{p}</Botao>)}
    {l.reclamacoes.length > 0 && <><h2>Avisos que você já enviou</h2>{l.reclamacoes.map((r) => <div key={r.id} className="cartao"><small className={`selo ${r.situacao}`}>{SIT[r.situacao]}</small><p><b>{r.assunto}</b></p><p>{r.descricao}</p>{r.foto_id && <img className="previa" src={`/api/arquivos/${r.foto_id}`} alt="Foto que você mandou" />}<Respostas r={r} /></div>)}</>}
  </Tela>;
}
