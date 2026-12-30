// Guia de primeiro acesso: um assunto por tela. Ensina, deixa treinar em um exemplo e leva para a tela de verdade.
import { useEffect, useState } from 'react';
import { api, dataBR, hoje } from './api.js';
import { Botao, Erro, Tela, ir, trocarPor, useAcao, useDados } from './ui.jsx';

const MENU = ['Início', 'Unidades', 'Aluguéis', 'Gestão', 'Mais'];
// O menu de baixo desenhado, com o lugar certo marcado.
const Onde = ({ aba, depois }) => <><p>Onde fica: menu <b>{MENU[aba]}</b>{depois && <>, em <b>{depois}</b></>}, embaixo da tela.</p>
  <div className="onde" aria-hidden="true">{MENU.map((m, i) => <span key={m} className={i === aba ? 'aqui' : ''}>{m}</span>)}</div></>;
const Exemplo = ({ children }) => <div className="exemplo"><small>Exemplo para treinar. Nada aqui é de verdade.</small>{children}</div>;

function TreinoPagamento() {
  const [etapa, setEtapa] = useState(0);
  return <Exemplo><div className="cartao"><b>Maria (exemplo)</b><p>Kitnet 1: aluguel de <b>R$ 800,00</b></p>
    {etapa === 0 && <><p className="caixa atencao">A pessoa disse que pagou. Confira no seu banco.</p><p>O dinheiro está no banco? Então toque no botão.</p><Botao onClick={() => setEtapa(1)}>Recebi o pagamento</Botao></>}
    {etapa === 1 && <div className="pergunta"><p><b>Confira no banco. O valor é este?</b></p><p>R$ 800,00, em {dataBR(hoje())}</p><Botao onClick={() => setEtapa(2)}>Sim, recebi</Botao></div>}
    {etapa === 2 && <><p className="bom" role="status">Isso! A conta sai da lista e entra nos seus números.</p><p>Tocou por engano? Em Aluguéis, abra a pessoa, toque em "Já recebidos" e depois em "Desfazer".</p><Botao tipo="link" onClick={() => setEtapa(0)}>Treinar de novo</Botao></>}
  </div></Exemplo>;
}
function TreinoPedido() {
  const [etapa, setEtapa] = useState(0);
  return <Exemplo><div className="cartao">
    {etapa === 0 && <><b>João (exemplo)</b><p>Kitnet 2</p><small className="selo aberta">Pedido novo: ver documentos</small><p>O pedido aparece assim no seu Início. Toque para abrir.</p><Botao onClick={() => setEtapa(1)}>Abrir o pedido do João</Botao></>}
    {etapa === 1 && <><p>Você olha os documentos e confere a data, o prazo e os valores. Está tudo certo?</p><Botao onClick={() => setEtapa(2)}>Aprovar e criar contrato</Botao></>}
    {etapa === 2 && <><p className="bom" role="status">Isso! O contrato vai para o app do João assinar.</p><p>Quando ele assinar, você confere e toca em "Começar o aluguel". Daí em diante, o app cria a cobrança de cada mês.</p><Botao tipo="link" onClick={() => setEtapa(0)}>Treinar de novo</Botao></>}
  </div></Exemplo>;
}

const Feito = ({ ok, children }) => <li className={ok ? 'feito' : 'afazer'}>{children}</li>;
const convite = () => `Oi! Veja as kitnets e os boxes para alugar e faça seu pedido por aqui: ${location.origin}`;

const PASSOS_GESTOR = [
  { titulo: (d) => (d.eu.nome === 'Gestor' ? 'Boas-vindas!' : `Boas-vindas, ${d.eu.nome.split(' ')[0]}!`), sim: 'Começar', tela: () => <>
    <p>Este guia mostra o app aos poucos, um assunto por tela. No fim, ele fica pronto para você usar.</p>
    <ol><li>Preencher seus dados e suas unidades</li><li>Treinar um pedido e um pagamento</li><li>Ver onde acompanhar tudo</li></ol>
    <p>Pode parar quando quiser. O app guarda onde você parou.</p></> },
  { titulo: () => 'Seus dados e seu Pix', tela: (d) => <>
    <p>Seu nome e CPF saem no contrato. A chave Pix é para onde o aluguel vai. O WhatsApp é por onde as pessoas falam com você.</p>
    {d.faltam.length ? <p className="caixa atencao">Falta preencher: <b>{d.faltam.join(', ')}</b>.</p> : <p className="bom">✓ Seus dados estão completos.</p>}
    <a className={`botao ${d.faltam.length ? '' : 'claro'}`} href="#/dados">{d.faltam.length ? 'Preencher meus dados' : 'Conferir meus dados'}</a>
    <Onde aba={4} depois="Meus dados e Pix" /></> },
  { titulo: () => 'Suas kitnets e boxes', tela: (d) => <>
    <p>Cada unidade tem nome, preço, caução e foto. O que estiver livre aparece para quem quer alugar.</p>
    {d.unidades.length ? <p className="bom">✓ {d.unidades.length === 1 ? 'Você já cadastrou 1 unidade.' : `Você já cadastrou ${d.unidades.length} unidades.`}</p> : <p className="caixa atencao">Você ainda não cadastrou nenhuma.</p>}
    <a className={`botao ${d.unidades.length ? 'claro' : ''}`} href="#/editar/nova">{d.unidades.length ? 'Cadastrar mais uma' : 'Cadastrar a primeira'}</a>
    <p className="miudo">Cobra a luz que passar de um limite? Escreva em "Luz incluída por mês". Se não cobra, deixe vazio.</p>
    <Onde aba={1} /></> },
  { titulo: () => 'Quando alguém quer alugar', tela: () => <>
    <p>A pessoa faz o pedido pelo celular dela. Você recebe aqui e decide.</p><TreinoPedido /><Onde aba={0} />
    <details><summary>E quem já mora aí?</summary><p>A pessoa faz o mesmo caminho, e você aprova com os dados do contrato dela.</p>
      <p>Se você colocar o início antigo, os aluguéis que já passaram aparecem como atrasados. Abra a pessoa em Aluguéis e marque cada um como recebido, no dia em que foi pago. Faça o mesmo com o caução.</p></details></> },
  { titulo: () => 'Receber o aluguel', tela: () => <>
    <p>A pessoa paga por Pix e avisa no app. O app não vê o seu banco, então <b>é você quem confirma</b>.</p><TreinoPagamento /><Onde aba={0} />
    <p>Faltando 5 dias para vencer, a conta aparece no Início, com um botão para lembrar a pessoa pelo WhatsApp.</p></> },
  { titulo: () => 'Luz e problemas', tela: () => <>
    <h2>Luz</h2><p>Uma vez por mês, anote o número de cada medidor. O app faz a conta e cobra só o que passou do limite. No dia de anotar, ele avisa no Início.</p>
    <h2>Problemas</h2><p>Torneira pingando, porta emperrada: a pessoa avisa com foto, e o aviso aparece no Início. Você responde e, quando consertar, toca em "Já resolvi".</p>
    <Onde aba={4} /></> },
  { titulo: () => 'Acompanhar o negócio', tela: () => <>
    <p>No menu Gestão ficam os números e os gráficos:</p>
    <ul className="lista"><li><span><b>Dinheiro</b><small>Quanto entrou em cada mês e quem está atrasado</small></span></li><li><span><b>Ocupação</b><small>O que está vazio e quanto isso deixa de render</small></span></li><li><span><b>Futuro</b><small>Aluguéis dos próximos meses e contratos no fim</small></span></li><li><span><b>Relatório da contadora</b><small>Tudo o que entrou no mês, em PDF ou planilha</small></span></li></ul>
    <p>Toque em uma coluna do gráfico para ver o mês.</p><Onde aba={3} /></> },
  { titulo: (d) => (d.faltam.length || !d.unidades.length ? 'Falta pouco' : 'Tudo pronto!'), tela: (d) => <>
    <ul className="lista"><Feito ok={!d.faltam.length}>{d.faltam.length ? <a href="#/dados"><span>Preencher: {d.faltam.join(', ')}</span><b>›</b></a> : 'Dados e Pix preenchidos'}</Feito>
      <Feito ok={d.unidades.length > 0}>{d.unidades.length ? 'Unidades cadastradas' : <a href="#/editar/nova"><span>Cadastrar a primeira unidade</span><b>›</b></a>}</Feito></ul>
    {!d.faltam.length && d.unidades.length > 0 && <><h2>Agora, chame as pessoas</h2><p>Mande o endereço do app para quem quer alugar e para quem já mora aí.</p>
    <a className="botao zap" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(convite())}`}>Mandar pelo WhatsApp</a></>}
    <h2>No dia a dia</h2><p>Abra o <b>Início</b>: ele mostra só o que você precisa resolver. Para ver este guia de novo, vá em <b>Mais</b> e toque em "Aprender a usar o app".</p></> },
];

const PASSOS_ADMIN = [
  { titulo: () => 'Boas-vindas ao configurador', sim: 'Começar', tela: () => <>
    <p>Este acesso é de quem cuida do app. O dono das kitnets tem outro, o de gestor, e é nele que se aprova pedido e se confirma pagamento.</p>
    <p>Em 3 telas curtas, você vê o que dá para fazer aqui.</p></> },
  { titulo: () => 'Corrigir um registro', tela: () => <>
    <ol><li>Escolha o assunto, como "Cobranças".</li><li>Toque no registro que está errado.</li><li>Mude o campo e leia o quadro "Vai mudar".</li><li>Toque em "Salvar".</li></ol>
    <p className="caixa atencao">Vale na hora, e ninguém é avisado. O contrato em PDF e as contas já criadas não mudam sozinhos.</p>
    <p>Alguém esqueceu a senha? Abra "Usuários", toque na pessoa e escreva uma senha nova.</p></> },
  { titulo: () => 'Preparar e acompanhar', tela: (d) => <>
    <p>Antes de entregar para o dono, confira:</p>
    <ul className="lista"><Feito ok={!d.faltam.length}>{d.faltam.length ? <a href="#/dados"><span>Dados do dono: falta {d.faltam.join(', ')}</span><b>›</b></a> : 'Dados do dono e Pix preenchidos'}</Feito>
      <Feito ok={d.unidades.length > 0}>{d.unidades.length ? `Unidades cadastradas: ${d.unidades.length}` : <a href="#/editar/nova"><span>Cadastrar a primeira unidade</span><b>›</b></a>}</Feito></ul>
    <p>Em "Ver acompanhamento e gráficos" ficam os mesmos números que o dono vê no menu Gestão.</p>
    <p>No primeiro acesso, o dono também recebe um guia, feito para o dia a dia dele.</p></> },
];
const passosDe = (eu) => (eu.papel === 'admin' ? PASSOS_ADMIN : PASSOS_GESTOR);

export const FaixaDoGuia = ({ eu }) => <a className="faixa" href={`#/guia/${eu.guia}`}><span>Guia: passo {eu.guia} de {passosDe(eu).length}</span><span>Continuar ›</span></a>;

const CAMPOS = [['nome', 'nome'], ['documento', 'CPF ou CNPJ'], ['whatsapp', 'WhatsApp'], ['pix_chave', 'chave Pix'], ['cidade', 'cidade']];
export function Guia({ eu, n: pedido, mudou }) {
  const passos = passosDe(eu);
  const n = Math.min(Math.max(1, pedido), passos.length), p = passos[n - 1], ultimo = n === passos.length;
  const [ajustes, r1, e1] = useDados('/ajustes');
  const [unidades, r2, e2] = useDados('/unidades');
  const a = useAcao();
  const guardar = (passo) => api('/guia', { metodo: 'PUT', corpo: { passo } });
  // Se a internet falhar aqui, a pessoa segue lendo; só o lugar onde parou fica para trás.
  useEffect(() => { if (n > 1) guardar(String(n)).then(mudou, () => {}); }, [n]);
  if (!ajustes || !unidades) return <Tela><p className="espera">{e1 || e2 || 'Carregando…'}</p>{(e1 || e2) && <Botao onClick={() => { r1(); r2(); }}>Tentar de novo</Botao>}</Tela>;
  const d = { eu, unidades, faltam: CAMPOS.filter(([k]) => !ajustes[k]).map(([, t]) => t) };
  const sair = (passo) => a.fazer(async () => { await guardar(passo); await mudou(); trocarPor('#/'); });
  return <Tela titulo={p.titulo(d)} voltar={n > 1 && `#/guia/${n - 1}`}>
    <p className="passo">Passo {n} de {passos.length}</p><div className="avanco" aria-hidden="true"><i style={{ width: `${(100 * n) / passos.length}%` }} /></div>
    {p.tela(d)}
    <Botao ocupado={a.ocupado} onClick={() => (ultimo ? sair('fim') : ir(`#/guia/${n + 1}`))}>{ultimo ? 'Terminar o guia' : p.sim ?? 'Próximo passo'}</Botao>
    {!ultimo && eu.guia !== 'fim' && <Botao tipo="link" disabled={a.ocupado} onClick={() => sair(String(n))}>Parar por agora</Botao>}
    {(n === 1 || eu.guia === 'fim') && !ultimo && <Botao tipo="link" disabled={a.ocupado} onClick={() => sair('fim')}>{eu.guia === 'fim' ? 'Fechar o guia' : 'Já sei usar, não mostrar mais'}</Botao>}
    <Erro>{a.erro}</Erro>
  </Tela>;
}
