import { useEffect, useState } from 'react';
import { api, centavos, cpfBR, dataBR, foneBR, hoje, prepararArquivo, reais, semCentavos, zap } from './api.js';
import { Botao, Campo, Carregando, Confirmar, Enviar, Erro, Foto, Tela, ir, useAcao, useDados } from './ui.jsx';

const Valor = (p) => <Campo inputMode="decimal" {...p} />;
const SITUACAO = { analise: 'Pedido novo: ver documentos', assinar: 'Esperando a pessoa assinar', conferir: 'Contrato assinado: conferir', ativa: 'Alugado', recusada: 'Não aprovado', encerrada: 'Encerrado' };
const quando = (c) => c.faltam < 0 ? `atrasado há ${-c.faltam} ${c.faltam === -1 ? 'dia' : 'dias'}` : c.faltam === 0 ? 'vence hoje' : `vence em ${c.faltam} ${c.faltam === 1 ? 'dia' : 'dias'}`;
const recado = (c) => `Oi, ${c.nome.split(' ')[0]}! ${c.descricao} (${c.unidade}), ${reais(c.valor_hoje)}, ${c.faltam < 0 ? `venceu em ${dataBR(c.vencimento)}` : c.faltam === 0 ? 'vence hoje' : `vence em ${dataBR(c.vencimento)}`}. Você pode pagar pelo app: ${location.origin}`;

function Receber({ c, feito }) {
  const [valor, setValor] = useState(semCentavos(c.valor_hoje));
  const [data, setData] = useState(hoje());
  const [forma, setForma] = useState('Pix');
  const [cobrar, setCobrar] = useState(true);
  const falta = valor.trim() ? c.valor_hoje - centavos(valor) : 0;
  return <Confirmar tipo={c.informada_em ? '' : 'claro'} botao="Recebi o pagamento" pergunta="Confira no banco. O valor é este?" sim={falta > 0 ? `Sim, recebi ${reais(centavos(valor))}` : 'Sim, recebi'}
    acao={async () => { await api(`/cobrancas/${c.id}/receber`, { corpo: { valor_centavos: centavos(valor), data, forma, cobrar_falta: falta > 0 && cobrar } }); await feito(); }}>
    <p>Cobrado: <b>{reais(c.valor_hoje)}</b></p>
    <Valor rotulo="Valor recebido (R$)" value={valor} onChange={(e) => setValor(e.target.value)} />
    {falta === 0 && <p className="bom">Igual ao que foi cobrado.</p>}
    {falta < 0 && <p className="caixa atencao">Veio {reais(-falta)} a mais. Combine com a pessoa se devolve.</p>}
    {falta > 0 && <div className="caixa atencao"><p>Faltam <b>{reais(falta)}</b>.</p><label className="marca"><input type="checkbox" checked={cobrar} onChange={(e) => setCobrar(e.target.checked)} /> Cobrar o que faltou, para daqui a 5 dias</label></div>}
    <Campo rotulo="Dia do pagamento" type="date" max={hoje()} value={data} onChange={(e) => setData(e.target.value)} />
    <label className="campo"><span>Como pagou</span><select value={forma} onChange={(e) => setForma(e.target.value)}><option>Pix</option><option>dinheiro</option><option>transferência</option><option>boleto</option></select></label>
  </Confirmar>;
}

export function Painel({ eu }) {
  const [d, recarregar, erro] = useDados('/painel', 30);
  const [aj] = useDados('/ajustes');
  if (!d) return <Tela titulo="Início"><Carregando erro={erro} tentar={recarregar} /></Tela>;
  const esperando = d.pedidos.filter((p) => p.situacao !== 'assinar');
  const cobrar = d.cobrancas.filter((c) => c.faltam <= 5 || c.informada_em);
  const chamados = d.reclamacoes.filter((r) => r.situacao !== 'resolvida');
  const nada = !d.luz && !esperando.length && !cobrar.length && !chamados.length;
  return <Tela titulo={`Olá, ${eu.nome.split(' ')[0]}`}>
    {aj && !(aj.nome && aj.documento && aj.pix_chave && aj.whatsapp) && <div className="caixa atencao"><b>Falta completar seus dados</b><p>Nome, CPF, WhatsApp e chave Pix são usados no contrato e nos pagamentos.</p><a className="botao" href="#/dados">Completar agora</a></div>}
    <div className="numeros"><div><small>Recebido neste mês</small><b>{reais(d.recebido)}</b></div><div className={d.atrasado ? 'ruim' : ''}><small>Atrasado</small><b>{reais(d.atrasado)}</b></div></div>
    {nada && <p className="bom">Tudo em dia. Nada para resolver agora.</p>}
    {esperando.length > 0 && <><h2>Pedidos para resolver</h2>{esperando.map((p) => <a key={p.id} className="cartao toque" href={`#/locacao/${p.id}`}><b>{p.inquilino}</b><p>{p.unidade}</p><small className="selo aberta">{SITUACAO[p.situacao]}</small></a>)}</>}
    {d.luz > 0 && <a className="cartao toque" href="#/luz"><b>Hora de ler a luz</b><p>{d.luz === 1 ? '1 medidor para anotar' : `${d.luz} medidores para anotar`}. Toque para começar.</p></a>}
    {cobrar.length > 0 && <><h2>Pagamentos</h2>{cobrar.map((c) => <div key={c.id} className="cartao"><b>{c.nome}</b><p>{c.unidade}: {c.descricao}</p><p><b>{reais(c.valor_hoje)}</b>, {quando(c)}</p>
      {c.informada_em ? <p className="caixa atencao">A pessoa disse que pagou. Confira no seu banco.</p>
        : <a className="botao zap" target="_blank" rel="noreferrer" href={zap(c.celular, recado(c))} onClick={() => api(`/cobrancas/${c.id}/avisada`, { corpo: {} }).then(recarregar, () => {})}>{d.zap && !c.avisada_em ? 'Avisar agora (o app também avisa sozinho)' : c.avisada_em ? `Avisar de novo (avisado em ${new Date(c.avisada_em).toLocaleDateString('pt-BR')})` : 'Avisar pelo WhatsApp'}</a>}
      <Receber c={c} feito={recarregar} /></div>)}</>}
    {chamados.length > 0 && <><h2>Problemas avisados</h2>{chamados.map((r) => <Chamado key={r.id} r={r} feito={recarregar} />)}</>}
  </Tela>;
}

function Chamado({ r, feito }) {
  const [resposta, setResposta] = useState(r.resposta ?? '');
  const a = useAcao();
  const salvar = (situacao) => a.fazer(async () => { await api(`/reclamacoes/${r.id}`, { metodo: 'PUT', corpo: { situacao, resposta } }); await feito(); });
  return <div className="cartao"><small className={`selo ${r.situacao}`}>{{ aberta: 'Novo', andamento: 'Resolvendo', resolvida: 'Resolvido' }[r.situacao]}</small>
    <p><b>{r.assunto}</b></p><p>{r.descricao}</p><p className="miudo">{r.nome}, {r.unidade}</p>
    {r.foto_id && <a href={`/api/arquivos/${r.foto_id}`} target="_blank" rel="noreferrer"><img className="previa" src={`/api/arquivos/${r.foto_id}`} alt="Foto do problema" /></a>}
    {r.situacao !== 'resolvida' ? <><Campo rotulo="Resposta para a pessoa" linhas={2} placeholder="Exemplo: vou aí amanhã de manhã" value={resposta} onChange={(e) => setResposta(e.target.value)} />
      <Botao tipo="claro" ocupado={a.ocupado} onClick={() => salvar('andamento')}>Responder</Botao><Botao ocupado={a.ocupado} onClick={() => salvar('resolvida')}>Já resolvi</Botao><Erro>{a.erro}</Erro></> : r.resposta && <p className="caixa">{r.resposta}</p>}
  </div>;
}

export function Chamados() {
  const [d, r, erro] = useDados('/painel');
  return <Tela titulo="Problemas avisados" voltar="#/mais">{!d ? <Carregando erro={erro} tentar={r} /> : d.reclamacoes.length ? d.reclamacoes.map((x) => <Chamado key={`${x.id}${x.situacao}`} r={x} feito={r} />) : <p>Ninguém avisou problema ainda.</p>}</Tela>;
}

export function Unidades() {
  const [d, r, erro] = useDados('/unidades');
  if (!d) return <Tela titulo="Kitnets e boxes"><Carregando erro={erro} tentar={r} /></Tela>;
  return <Tela titulo="Kitnets e boxes"><a className="botao" href="#/editar/nova">Cadastrar kitnet ou box</a>
    {['kitnet', 'box'].map((t) => { const l = d.filter((u) => u.tipo === t); return l.length > 0 && <div key={t}><h2>{t === 'kitnet' ? 'Kitnets' : 'Boxes'}</h2><ul className="lista">{l.map((u) => <li key={u.id}><a href={`#/editar/${u.id}`}><span>{u.nome}<small>{u.oculta ? 'Escondida' : u.livre ? 'Livre' : 'Ocupada'}</small></span><b>{reais(u.valor_centavos)}</b></a></li>)}</ul></div>; })}
  </Tela>;
}

export function EditarUnidade({ id }) {
  const [d, r, erro] = useDados('/unidades');
  if (!d) return <Tela voltar="#/unidades"><Carregando erro={erro} tentar={r} /></Tela>;
  const u = d.find((x) => x.id === Number(id));
  if (!u && id !== 'nova') return <Tela titulo="Não encontrei" voltar="#/unidades" />;
  return <FormUnidade key={id} u={u} recarregar={r} />;
}
function FormUnidade({ u, recarregar }) {
  const [f, setF] = useState({ tipo: u?.tipo ?? 'kitnet', nome: u?.nome ?? '', descricao: u?.descricao ?? '', valor: u ? semCentavos(u.valor_centavos) : '', caucao: u ? semCentavos(u.caucao_centavos) : '', oculta: u?.oculta ?? false, cota: u?.cota_kwh ?? '' });
  const a = useAcao();
  const c = (k) => ({ value: f[k], onChange: (e) => setF({ ...f, [k]: e.target.value }) });
  return <Tela titulo={u ? u.nome : 'Nova kitnet ou box'} voltar="#/unidades">
    {u && <><Foto id={u.foto_id} tipo={u.tipo} /><Enviar tipo="claro" aceita="image/*" caminho={`/unidades/${u.id}/foto`} aoEnviar={recarregar}>{u.foto_id ? 'Trocar a foto' : 'Colocar uma foto'}</Enviar></>}
    <form onSubmit={(e) => { e.preventDefault(); a.fazer(async () => {
      const corpo = { ...f, valor_centavos: centavos(f.valor), caucao_centavos: centavos(f.caucao || '0'), cota_kwh: String(f.cota).trim() === '' ? null : Number(f.cota) };
      const x = await api(u ? `/unidades/${u.id}` : '/unidades', { metodo: u ? 'PUT' : 'POST', corpo });
      ir(u ? '#/unidades' : `#/editar/${x.id}`);
    }); }}>
      <div className="duas" role="radiogroup" aria-label="Tipo">{['kitnet', 'box'].map((t) => <button type="button" role="radio" aria-checked={f.tipo === t} key={t} className={f.tipo === t ? 'ativo' : ''} onClick={() => setF({ ...f, tipo: t })}>{t === 'kitnet' ? 'Kitnet' : 'Box'}</button>)}</div>
      <Campo rotulo="Nome" placeholder="Exemplo: Kitnet 1" {...c('nome')} />
      <Campo rotulo="Como é" linhas={3} placeholder="Tamanho, andar, o que está incluso" {...c('descricao')} />
      <Valor rotulo="Aluguel por mês (R$)" placeholder="800,00" {...c('valor')} />
      <Valor rotulo="Caução (R$)" ajuda={f.tipo === 'kitnet' ? 'No máximo 3 aluguéis.' : ''} placeholder="800,00" {...c('caucao')} />
      <Campo rotulo="Luz incluída por mês (kWh)" ajuda="O que passar disso é cobrado à parte. Deixe vazio se não cobra luz." inputMode="numeric" placeholder="100" {...c('cota')} />
      <label className="marca"><input type="checkbox" checked={f.oculta} onChange={(e) => setF({ ...f, oculta: e.target.checked })} /> Esconder dos interessados (em reforma, por exemplo)</label>
      <Botao type="submit" ocupado={a.ocupado}>Salvar</Botao><Erro>{a.erro}</Erro></form>
    {!u && <p className="miudo">Depois de salvar, você pode colocar uma foto.</p>}
  </Tela>;
}

export function Locacoes() {
  const [d, r, erro] = useDados('/locacoes');
  if (!d) return <Tela titulo="Aluguéis"><Carregando erro={erro} tentar={r} /></Tela>;
  const grupo = (t, l) => l.length > 0 && <><h2>{t}</h2><ul className="lista">{l.map((x) => <li key={x.id}><a href={`#/locacao/${x.id}`}><span>{x.inquilino}<small>{x.unidade}. {SITUACAO[x.situacao]}</small></span><b>›</b></a></li>)}</ul></>;
  return <Tela titulo="Aluguéis">{!d.length && <p>Nenhum pedido ainda. Mande o endereço do app para os interessados.</p>}
    {grupo('Pedidos', d.filter((x) => ['analise', 'assinar', 'conferir'].includes(x.situacao)))}{grupo('Alugados', d.filter((x) => x.situacao === 'ativa'))}{grupo('Antigos', d.filter((x) => ['recusada', 'encerrada'].includes(x.situacao)))}</Tela>;
}

const NOME_DOC = { frente: 'Documento (frente)', verso: 'Documento (verso)', renda: 'Comprovante de renda' };
export function Locacao({ id }) {
  const [l, r, erro] = useDados(`/locacoes/${id}`);
  if (!l) return <Tela voltar="#/locacoes"><Carregando erro={erro} tentar={r} /></Tela>;
  const post = (c, corpo = {}) => api(`/locacoes/${id}/${c}`, { corpo }).then(r);
  return <Tela titulo={l.inquilino} voltar="#/locacoes">
    <p><b>{l.unidade}</b>. {SITUACAO[l.situacao]}.</p><p className="miudo">CPF {cpfBR(l.cpf ?? '')}</p>
    <a className="botao zap" target="_blank" rel="noreferrer" href={zap(l.celular, `Oi, ${l.inquilino.split(' ')[0]}!`)}>WhatsApp {foneBR(l.celular)}</a>
    {l.situacao === 'recusada' && <p className="caixa">{l.motivo}</p>}
    {l.situacao === 'analise' && <Aprovar l={l} feito={r} />}
    {l.situacao === 'assinar' && <><div className="caixa"><p>O contrato já está no app da pessoa. Avise que ela pode assinar.</p></div>
      <a className="botao zap" target="_blank" rel="noreferrer" href={zap(l.celular, `Oi, ${l.inquilino.split(' ')[0]}! Seu pedido (${l.unidade}) foi aprovado. Entre no app para assinar o contrato: ${location.origin}`)}>Avisar que foi aprovado</a>
      <a className="botao claro" href={`/api/arquivos/${l.contrato_id}`} target="_blank" rel="noreferrer">Ver o contrato</a>
      <details><summary>A pessoa assinou no papel</summary><p>Tire uma foto do contrato assinado, ou envie o PDF.</p><Enviar caminho={`/locacoes/${id}/assinado`} aoEnviar={r}>Enviar contrato assinado</Enviar></details>
      <details><summary>Mudar valor, prazo ou data</summary><Aprovar l={l} feito={r} /></details></>}
    {l.situacao === 'conferir' && <><h2>Confira o contrato</h2><ol><li>Baixe o contrato assinado pela pessoa.</li><li>Confira a assinatura no site do governo.</li><li>Assine você também no Gov.br e envie aqui.</li><li>Toque em <b>Começar o aluguel</b>.</li></ol>
      <a className="botao claro" href={`/api/arquivos/${l.assinado_id}?baixar=1`} download>1. Baixar contrato assinado</a><a className="botao claro" href="https://validar.iti.gov.br" target="_blank" rel="noreferrer">2. Conferir assinatura</a><a className="botao claro" href="https://assinador.iti.br" target="_blank" rel="noreferrer">3. Assinar também</a>
      <Enviar tipo="claro" caminho={`/locacoes/${id}/final`} aoEnviar={r}>{l.final_id ? 'Contrato com as duas assinaturas enviado. Trocar' : 'Enviar com as duas assinaturas'}</Enviar>
      <Confirmar tipo="" botao="4. Começar o aluguel" pergunta={l.final_id ? 'Contrato conferido? As cobranças vão começar.' : 'Você ainda não enviou o contrato com a sua assinatura. Começar mesmo assim?'} sim="Sim, começar" acao={() => post('ativar')} />
      <Confirmar botao="Pedir para assinar de novo" pergunta="Devolver o contrato para a pessoa?" sim="Sim, devolver" acao={() => post('devolver')} /></>}
    {['analise', 'assinar', 'conferir'].includes(l.situacao) && <Recusar post={post} />}
    {['ativa', 'encerrada'].includes(l.situacao) && <Ativa l={l} feito={r} />}
    {l.documentos.length > 0 && l.situacao !== 'analise' && <details><summary>Documentos da pessoa</summary><Docs l={l} /></details>}
    {!['recusada'].includes(l.situacao) && <Senha l={l} />}
  </Tela>;
}
const Docs = ({ l }) => l.documentos.map((d) => <a key={d.tipo} className="botao claro" href={`/api/arquivos/${d.arquivo_id}`} target="_blank" rel="noreferrer">{NOME_DOC[d.tipo]}</a>);
function Recusar({ post }) {
  const [motivo, setMotivo] = useState('');
  return <Confirmar botao="Não aprovar" pergunta="Não aprovar este pedido?" sim="Sim, não aprovar" acao={() => post('cancelar', { motivo })}><p>Os documentos da pessoa serão apagados.</p><Campo rotulo="Motivo (a pessoa vai ler)" value={motivo} onChange={(e) => setMotivo(e.target.value)} /></Confirmar>;
}
function Senha({ l }) {
  const [s, setS] = useState('');
  if (s) return <div className="caixa"><p>Senha nova de {l.inquilino.split(' ')[0]}:</p><p className="preco">{s}</p><a className="botao zap" target="_blank" rel="noreferrer" href={zap(l.celular, `Sua senha nova do app do aluguel é ${s}`)}>Mandar no WhatsApp</a></div>;
  return <Confirmar tipo="link" botao="A pessoa esqueceu a senha" pergunta="Criar uma senha nova?" sim="Sim, criar" acao={async () => setS((await api(`/locacoes/${l.id}/senha`, { corpo: {} })).senha)} />;
}

function Aprovar({ l, feito }) {
  const [f, setF] = useState({ inicio: l.inicio ?? hoje(), meses: String(l.meses ?? 6), valor: semCentavos(l.valor_centavos ?? l.unidade_valor), caucao: semCentavos(l.caucao_centavos ?? l.unidade_caucao), multa: semCentavos(l.multa_centavos ?? l.unidade_caucao) });
  const a = useAcao();
  const c = (k) => ({ value: f[k], onChange: (e) => setF({ ...f, [k]: e.target.value }) });
  return <>{l.situacao === 'analise' && <><h2>1. Veja os documentos</h2><Docs l={l} /><h2>2. Combine o contrato</h2></>}
    <form onSubmit={(e) => { e.preventDefault(); a.fazer(async () => { await api(`/locacoes/${l.id}/aprovar`, { corpo: { inicio: f.inicio, meses: Number(f.meses), valor_centavos: centavos(f.valor), caucao_centavos: centavos(f.caucao), multa_centavos: centavos(f.multa) } }); await feito(); scrollTo(0, 0); }); }}>
      <Campo rotulo="Começa em" ajuda="O aluguel vence todo mês neste mesmo dia." type="date" {...c('inicio')} />
      <Campo rotulo="Por quantos meses" inputMode="numeric" {...c('meses')} />
      <Valor rotulo="Aluguel por mês (R$)" {...c('valor')} /><Valor rotulo="Caução (R$)" {...c('caucao')} />
      <Valor rotulo="Multa cheia por sair antes (R$)" ajuda="O app cobra só a parte dos dias que faltarem." {...c('multa')} />
      <Botao type="submit" ocupado={a.ocupado}>{l.situacao === 'analise' ? 'Aprovar e criar contrato' : 'Criar o contrato de novo'}</Botao><Erro>{a.erro}</Erro></form></>;
}

function Ativa({ l, feito }) {
  const abertas = l.cobrancas.filter((c) => c.situacao === 'aberta');
  const pagas = l.cobrancas.filter((c) => c.situacao === 'paga').reverse();
  const arq = l.final_id ?? l.assinado_id;
  return <><div className="caixa"><p>De {dataBR(l.inicio)} até {dataBR(l.encerrada_em ?? l.fim)}</p><p>Aluguel: {reais(l.valor_centavos)}</p><p>Caução: {reais(l.caucao_centavos)}</p></div>
    {arq && <a className="botao claro" href={`/api/arquivos/${arq}?baixar=1`} download>Baixar o contrato</a>}
    <h2>Para receber</h2>{abertas.length ? abertas.map((c) => <div key={c.id} className="cartao"><p>{c.descricao}</p><p><b>{reais(c.valor_hoje)}</b>, {quando(c)}</p><Receber c={c} feito={feito} /></div>) : <p>Nada em aberto.</p>}
    {pagas.length > 0 && <details><summary>Já recebidos ({pagas.length})</summary><ul className="lista">{pagas.map((c) => <li key={c.id}><span>{c.descricao}<small>{dataBR(c.paga_em)}, {c.forma}</small></span><b>{reais(c.valor_pago_centavos)}</b></li>)}</ul>
      {!pagas[0].asaas_id && l.situacao === 'ativa' && <Confirmar tipo="link" botao="Marquei o último por engano" pergunta={`Desfazer: ${pagas[0].descricao}?`} sim="Sim, desfazer" acao={async () => { await api(`/cobrancas/${pagas[0].id}/desfazer`, { corpo: {} }); await feito(); }} />}</details>}
    {l.situacao === 'ativa' && <Saida l={l} feito={feito} />}</>;
}

function Saida({ l, feito }) {
  const [aberto, setAberto] = useState(false);
  const [f, setF] = useState({ data: hoje(), rendimento: '', danos: '', semMulta: false });
  const [r, setR] = useState(null);
  const a = useAcao();
  const dados = { data: f.data, rendimento: centavos(f.rendimento || '0'), danos: centavos(f.danos || '0'), semMulta: f.semMulta };
  const chave = JSON.stringify(dados);
  useEffect(() => {
    if (!aberto) return;
    let vale = true;
    api(`/locacoes/${l.id}/saida?${new URLSearchParams(dados)}`).then((x) => { if (vale) { setR(x); a.setErro(''); } }, (e) => { if (vale) { setR(null); a.setErro(e.message); } });
    return () => { vale = false; };
  }, [aberto, chave]);
  if (!aberto) return <Botao tipo="claro" onClick={() => setAberto(true)}>A pessoa vai sair</Botao>;
  return <div className="cartao"><h2>Conta da saída</h2>
    {l.cota !== null && <p className="caixa">Antes de encerrar, anote a luz até hoje em <a href="#/luz">Luz dos inquilinos</a>. Ela entra nesta conta.</p>}
    <Campo rotulo="Dia da saída" type="date" value={f.data} onChange={(e) => setF({ ...f, data: e.target.value })} />
    <Valor rotulo="Rendimento da poupança do caução (R$)" placeholder="0,00" value={f.rendimento} onChange={(e) => setF({ ...f, rendimento: e.target.value })} />
    <Valor rotulo="Consertos no imóvel (R$)" placeholder="0,00" value={f.danos} onChange={(e) => setF({ ...f, danos: e.target.value })} />
    <label className="marca"><input type="checkbox" checked={f.semMulta} onChange={(e) => setF({ ...f, semMulta: e.target.checked })} /> Não cobrar multa</label>
    <Erro>{a.erro}</Erro>
    {r && <><ul className="lista">{r.creditos.map((x) => <li key={x.texto}><span>{x.texto}</span><b>{reais(x.valor)}</b></li>)}{r.debitos.map((x) => <li key={x.texto}><span>{x.texto}</span><b className="menos">− {reais(x.valor)}</b></li>)}</ul>
      <p className="preco">{r.saldo >= 0 ? 'Devolver: ' : 'Falta receber: '}{reais(Math.abs(r.saldo))}</p>
      {r.saida > hoje() ? <p className="miudo">Isto é uma simulação. Encerre no dia em que a pessoa sair.</p>
        : <Confirmar tipo="" botao="Encerrar o aluguel" pergunta="Encerrar? Isso não pode ser desfeito." sim="Sim, encerrar" acao={async () => { await api(`/locacoes/${l.id}/encerrar`, { corpo: dados }); await feito(); }}><p>{l.unidade} volta a ficar livre no app.{r.saldo > 0 && ` Você devolve ${reais(r.saldo)} para a pessoa por fora do app.`}</p></Confirmar>}</>}
    <Botao tipo="link" onClick={() => setAberto(false)}>Fechar</Botao></div>;
}

export function Mais({ sair }) {
  return <Tela titulo="Mais"><a className="botao claro" href="#/luz">Luz dos inquilinos</a><a className="botao claro" href="#/relatorio">Relatório da contadora</a><a className="botao claro" href="#/chamados">Problemas avisados</a><a className="botao claro" href="#/dados">Meus dados e Pix</a><a className="botao claro" href="#/modelos">Texto dos contratos</a><Botao tipo="link" onClick={sair}>Sair do app</Botao></Tela>;
}

export function Luz() {
  const [d, r, erro] = useDados('/luz');
  if (!d) return <Tela titulo="Luz dos inquilinos" voltar="#/mais"><Carregando erro={erro} tentar={r} /></Tela>;
  return <Tela titulo="Luz dos inquilinos" voltar="#/mais">
    <p>Uma vez por mês, anote o número de cada medidor. O app faz a conta e cobra só o que passou.</p>
    {!d.preco && <div className="caixa atencao"><p>Falta dizer o preço do kWh.</p><a className="botao" href="#/dados">Colocar o preço</a></div>}
    {!d.lista.length && <div className="caixa"><p>Nenhum inquilino com cota de luz. A cota é definida em cada kitnet.</p><a className="botao claro" href="#/unidades">Ver unidades</a></div>}
    {[...d.lista].sort((a, b) => b.ler - a.ler).map((l) => <Medidor key={`${l.id}-${l.ultima?.id}`} l={l} preco={d.preco} feito={r} />)}
  </Tela>;
}

const mostrarAviso = (caixa) => caixa?.scrollIntoView({ block: 'center' });
function Medidor({ l, preco, feito }) {
  const [n, setN] = useState('');
  const [conta, setConta] = useState(null);
  const [troca, setTroca] = useState(false);
  const [foto, setFoto] = useState(null);
  const a = useAcao();
  const u = l.ultima;
  const anotadaHoje = u?.data === hoje();
  const trocar = (v) => { setTroca(v); setN(''); a.setErro(''); };
  const enviar = (extra) => api(`/locacoes/${l.id}/leitura`, { corpo: { medidor: n.trim() === '' ? null : Number(n), ...extra } });
  return <div className="cartao"><b>{l.unidade}</b><p>{l.inquilino}. Cota: {l.cota} kWh por mês.</p>
    {u && <p className="miudo">Última leitura: {u.medidor} em {dataBR(u.data)}.{!u.inicial && ` Usou ${u.usado} kWh.`}</p>}
    {!u && <p className="caixa">Primeira leitura. Ela só marca o começo e não cobra nada.</p>}
    {u && !l.ler && !troca && <p className="miudo">A próxima leitura é daqui a cerca de um mês. Se a pessoa for sair, anote antes.</p>}
    {conta ? <div className="pergunta"><p>Usou <b>{conta.usado} kWh</b>. Incluído: {conta.cota} kWh.</p>
      <p>{conta.extra > 0 ? <>Passou {conta.extra} kWh × R$ {String(preco).replace('.', ',')} = <b>{reais(conta.valor)}</b></> : <b>Não passou da cota. Nada a cobrar.</b>}</p>
      {foto && <img className="previa" src={foto.url} alt="Foto do medidor" />}
      <label className="botao link">{foto ? 'Trocar a foto' : 'Juntar foto do medidor (se quiser)'}<input type="file" accept="image/*" className="escondido" onChange={(e) => { const f = e.target.files[0]; if (f) a.fazer(async () => { const dados = await prepararArquivo(f); setFoto({ dados, url: URL.createObjectURL(dados) }); }); }} /></label>
      <Botao ocupado={a.ocupado} onClick={() => a.fazer(async () => { const x = await enviar({}); if (foto) await api(`/leituras/${x.id}/foto`, { arquivo: foto.dados }).catch(() => {}); await feito(); })}>{conta.valor > 0 ? 'Cobrar do inquilino' : 'Salvar a leitura'}</Botao>
      <Botao tipo="claro" onClick={() => setConta(null)}>Corrigir o número</Botao><Erro>{a.erro}</Erro></div>
      : troca ? <><div className="caixa atencao" ref={mostrarAviso}>{anotadaHoje ? <p>A última leitura é de hoje. Agora escreva o número que aparece no medidor novo.</p>
        : <><p>Se der, primeiro anote o número final do medidor velho e toque em <b>Fazer a conta</b>. Só depois marque o novo.</p><Botao tipo="claro" onClick={() => trocar(false)}>Anotar o medidor velho primeiro</Botao></>}</div>
        <Campo rotulo="Número do medidor novo" inputMode="numeric" value={n} onChange={(e) => setN(e.target.value.replace(/\D/g, ''))} />
        <Confirmar tipo="" botao="Marcar o medidor novo" pergunta={`Começar a contar do medidor novo${n && `, em ${n}`}?`} sim="Sim, marcar" acao={async () => { await enviar({ inicial: true }); await feito(); }}>
          <p>{anotadaHoje ? 'A leitura de hoje continua valendo.' : `A luz usada desde a última leitura (${dataBR(u.data)}) não será cobrada.`}</p></Confirmar></>
      : <form onSubmit={(e) => { e.preventDefault(); a.fazer(async () => { if (!u) { await enviar({ inicial: true }); await feito(); } else setConta(await enviar({ simular: true })); }); }}>
        <Campo rotulo="Número no medidor hoje" inputMode="numeric" value={n} onChange={(e) => setN(e.target.value.replace(/\D/g, ''))} />
        <Botao type="submit" tipo={l.ler ? '' : 'claro'} ocupado={a.ocupado}>{!u ? 'Marcar o começo' : 'Fazer a conta'}</Botao><Erro>{a.erro}</Erro></form>}
    {u && !conta && <details><summary>Corrigir ou trocar medidor</summary>
      <Confirmar tipo="claro" botao="Apagar a última leitura" pergunta="Apagar? A conta de luz dela também some." sim="Sim, apagar" acao={async () => { await api(`/locacoes/${l.id}/leitura/desfazer`, { corpo: {} }); await feito(); }} />
      <Botao tipo="claro" onClick={() => trocar(!troca)}>{troca ? 'Não troquei o medidor' : 'O medidor foi trocado'}</Botao></details>}
  </div>;
}

export function Relatorio() {
  const [mes, setMes] = useState(hoje().slice(0, 7));
  const [d, r, erro] = useDados(`/relatorio?mes=${mes}`);
  return <Tela titulo="Relatório da contadora" voltar="#/mais"><Campo rotulo="Mês" type="month" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} />
    {!d ? <Carregando erro={erro} tentar={r} /> : <><p className="preco">Total: {reais(d.total)}</p>{d.luz > 0 && <p>Desse total, {reais(d.luz)} são de luz a mais.</p>}
      {d.linhas.length ? <ul className="lista">{d.linhas.map((l, i) => <li key={i}><span>{l.nome}<small>{dataBR(l.paga_em)}. {l.unidade}, {l.descricao}</small></span><b>{reais(l.valor)}</b></li>)}</ul> : <p>Nenhuma receita neste mês.</p>}
      {d.caucoes.length > 0 && <p className="caixa">Caução recebido no mês: {reais(d.caucoes.reduce((t, c) => t + c.valor, 0))}. Não entra no total, porque é um dinheiro guardado.</p>}
      <a className="botao" href={`/api/relatorio?mes=${mes}&formato=pdf`} download>Baixar em PDF</a><a className="botao claro" href={`/api/relatorio?mes=${mes}&formato=csv`} download>Baixar planilha</a></>}
  </Tela>;
}

export function Dados({ modelos }) {
  const [d, r, erro] = useDados('/ajustes');
  if (!d) return <Tela voltar="#/mais"><Carregando erro={erro} tentar={r} /></Tela>;
  return modelos ? <Form d={d} titulo="Texto dos contratos" linhas={18} campos={[['modelo_kitnet', 'Contrato de kitnet', 'Os pedaços entre {{ }} são trocados sozinhos. Não apague.'], ['modelo_box', 'Contrato de box', '']]} />
    : <Form d={d} titulo="Meus dados e Pix" campos={[['nome', 'Seu nome completo', 'Aparece no contrato e no Pix.'], ['documento', 'Seu CPF ou CNPJ', ''], ['whatsapp', 'Seu WhatsApp com DDD', 'Os inquilinos falam com você por ele.'], ['pix_chave', 'Sua chave Pix', 'CPF ou CNPJ só com números, e-mail, chave aleatória, ou celular com +55 na frente.'], ['cidade', 'Sua cidade', ''], ['luz_preco', 'Preço de cada kWh a mais (R$)', 'Para cobrar a luz que passar da cota. Exemplo: 0,95. Veja o valor na conta da distribuidora.']]} />;
}
function Form({ d, titulo, campos, linhas }) {
  const [f, setF] = useState(d);
  const [ok, setOk] = useState(false);
  const a = useAcao();
  return <Tela titulo={titulo} voltar="#/mais"><form onSubmit={(e) => { e.preventDefault(); a.fazer(async () => { await api('/ajustes', { metodo: 'PUT', corpo: Object.fromEntries(campos.map(([k]) => [k, f[k]])) }); setOk(true); }); }}>
    {campos.map(([k, rotulo, ajuda]) => <Campo key={k} erro={a.erroDe(k)} rotulo={rotulo} ajuda={ajuda} linhas={linhas} value={f[k]} onChange={(e) => { setOk(false); setF({ ...f, [k]: e.target.value }); }} />)}
    <Botao type="submit" ocupado={a.ocupado}>Salvar</Botao>{ok && <p className="bom">Salvo.</p>}<Erro>{a.erroGeral}</Erro></form></Tela>;
}
