import { avisoCurto, diaDoVencimento, dias, mesesDeAluguel, somaDias, somaMeses, vencimentoDoMes } from '../../server/calculos.js';
import { useEffect, useRef, useState } from 'react';
import { valorHoje } from '../../server/calculos.js';
import { api, centavos, maisNovaPrimeiro, cpfBR, dataBR, foneBR, hoje, prepararArquivo, reais, semCentavos, zap } from './api.js';
import { AvisosNoCelular, Botao, Campo, Carregando, Confirmar, Enviar, Erro, Foto, FotosVistoria, LinhasDaSaida, Recibo, Renovacoes, Respostas, Tela, aoCentro, esquecer, trocarPor, useAcao, useDados, usePergunta, useRascunho, voltarPara } from './ui.jsx';
import { CampoFone, CampoSenha } from './publico.jsx';

const Valor = (p) => <Campo inputMode="decimal" {...p} />;
const SITUACAO = { documentos: 'A pessoa ainda está enviando os documentos', analise: 'Pedido novo: ver documentos', assinar: 'Esperando a pessoa assinar', conferir: 'Contrato assinado: conferir', ativa: 'Alugado', recusada: 'Não aprovado', encerrada: 'Encerrado' };
const noBrasil = (t) => new Date(t).toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' }); // o dia de um horário guardado
// O motivo é escrito para o inquilino ("Você desistiu"). Para o gestor, quem desistiu foi a pessoa.
const desistiu = (l) => l.situacao === 'recusada' && l.motivo?.startsWith('Você desistiu');
const nomeSituacao = (l) => desistiu(l) ? 'A pessoa desistiu' : l.situacao === 'recusada' && l.pela_metade ? 'Pedido encerrado' : l.situacao === 'analise' && !l.tem_documentos ? 'Cadastro feito por você: criar o contrato' : SITUACAO[l.situacao];
const quando = (c) => c.faltam < 0 ? `atrasado há ${-c.faltam} ${c.faltam === -1 ? 'dia' : 'dias'}${c.valor_hoje > c.valor_centavos ? ` (${reais(c.valor_centavos)} mais multa e juros)` : ''}` : c.faltam === 0 ? 'vence hoje' : `vence em ${c.faltam} ${c.faltam === 1 ? 'dia' : 'dias'}`;
const recado = (c) => `Oi, ${c.nome.split(' ')[0]}! ${c.nao_caiu_em ? 'Não achei este pagamento no meu banco. Se já pagou, me mande o comprovante. ' : ''}${c.descricao} (${c.unidade}), ${reais(c.valor_hoje)}, ${c.faltam < 0 ? `venceu em ${dataBR(c.vencimento)}` : c.faltam === 0 ? 'vence hoje' : `vence em ${dataBR(c.vencimento)}`}. Você pode pagar pelo app: ${location.origin}`;

function Receber({ c, nome = c.nome, feito }) {
  // Sem escolha do gestor, vale o dia em que a pessoa avisou, e o valor cobrado naquele dia.
  const [dia, setDia] = useState();
  const [digitado, setDigitado] = useState();
  const data = dia ?? (c.informada_em ? noBrasil(c.informada_em) : hoje());
  const cobrado = valorHoje(c, data || hoje());
  const valor = digitado ?? semCentavos(cobrado);
  const [forma, setForma] = useState('Pix');
  const [cobrar, setCobrar] = useState(true);
  const falta = cobrado - centavos(valor);
  return <Confirmar tipo={c.informada_em ? '' : 'claro'} botao="Recebi o pagamento" pergunta={`${nome ? `${nome}. ` : ''}Confira no banco. O valor é este?`} sim={falta > 0 ? `Sim, recebi ${reais(centavos(valor))}` : 'Sim, recebi'}
    acao={async () => { await api(`/cobrancas/${c.id}/receber`, { corpo: { valor_centavos: centavos(valor), data, forma, cobrar_falta: falta > 0 && cobrar } }); await feito(); }}>
    <Campo rotulo="Dia do pagamento" ajuda="Use o dia que aparece no banco." type="date" max={hoje()} value={data} onChange={(e) => setDia(e.target.value)} />
    <p>Cobrado: <b>{reais(cobrado)}</b>{cobrado > c.valor_centavos && ` (${reais(c.valor_centavos)} mais multa e juros)`}</p>
    <Valor rotulo="Valor recebido (R$)" value={valor} onChange={(e) => setDigitado(e.target.value)} />
    {falta === 0 && <p className="bom">Igual ao que foi cobrado.</p>}
    {falta < 0 && <p className="caixa atencao">Veio {reais(-falta)} a mais. Combine com a pessoa se devolve.</p>}
    {falta > 0 && <div className="caixa atencao"><p>Faltam <b>{reais(falta)}</b>.</p><label className="marca"><input type="checkbox" checked={cobrar} onChange={(e) => setCobrar(e.target.checked)} /> Cobrar o que faltou, para daqui a 5 dias</label></div>}
    <label className="campo"><span>Como pagou</span><select value={forma} onChange={(e) => setForma(e.target.value)}><option>Pix</option><option>dinheiro</option><option>transferência</option><option>boleto</option></select></label>
  </Confirmar>;
}

const VerComprovante = ({ c, tipo = 'claro' }) => c.comprovante_id && <a className={`botao ${tipo}`} href={`#/arquivo/${c.comprovante_id}/comprovante/${c.id}`}>Ver o comprovante</a>;
const DisseQuePagou = ({ c }) => <><p className="caixa atencao">A pessoa disse que pagou. Confira no seu banco.</p><VerComprovante c={c} /></>;
const Esperando = ({ c }) => c.nao_caiu_em && <p className="caixa">Você marcou que não caiu em {dataBR(noBrasil(c.nao_caiu_em)).slice(0, 5)}. Agora falta a pessoa responder.</p>;
const NaoCaiu = ({ c, feito }) => <Confirmar botao="Não caiu na conta" pergunta="O dinheiro não chegou no seu banco?" sim="Sim, não chegou" acao={async () => { await api(`/cobrancas/${c.id}/nao-caiu`, { corpo: {} }); await feito(); setTimeout(() => aoCentro(document.getElementById(`conta-${c.id}`)), 50); }}>
  <p>{c.descricao}: {reais(c.valor_hoje)}. A conta volta a ficar em aberto, e o app pede para a pessoa conferir e mandar o comprovante.</p></Confirmar>;

export function Painel({ eu }) {
  const [d, recarregar, erro] = useDados('/painel', 30);
  const [aj] = useDados('/ajustes');
  if (!d) return <Tela titulo="Início"><Carregando erro={erro} tentar={recarregar} /></Tela>;
  const esperando = d.pedidos.filter((p) => p.situacao !== 'assinar');
  const cobrar = d.cobrancas.filter((c) => c.faltam <= 5 || c.informada_em || c.nao_caiu_em);
  const chamados = d.reclamacoes.filter((r) => r.situacao !== 'resolvida');
  const nada = !d.copia.lembrar && !d.luz && !d.renovar.length && !d.saidas.length && !d.devolver.length && !esperando.length && !cobrar.length && !chamados.length;
  return <Tela titulo={`Olá, ${eu.nome.split(' ')[0]}`}>
    {aj && !(aj.nome && aj.documento && aj.pix_chave && aj.whatsapp) && <div className="caixa atencao"><b>Falta completar seus dados</b><p>Nome, CPF, WhatsApp e chave Pix são usados no contrato e nos pagamentos.</p><a className="botao" href="#/dados">Completar agora</a></div>}
    <div className="numeros"><div><small>Recebido neste mês</small><b>{reais(d.recebido)}</b></div><div className={d.atrasado ? 'ruim' : ''}><small>Atrasado</small><b>{reais(d.atrasado)}</b></div></div>
    {nada && <p className="bom">Tudo em dia. Nada para resolver agora.</p>}
    {esperando.length > 0 && <><h2>Pedidos para resolver</h2>{esperando.map((p) => <a key={p.id} className="cartao toque" href={`#/locacao/${p.id}`}><b>{p.inquilino}</b><p>{p.unidade}</p><small className="selo aberta">{nomeSituacao(p)}</small></a>)}</>}
    {d.renovar.length > 0 && <><h2>Contratos no fim do prazo</h2>{d.renovar.map((l) => <a key={l.id} className="cartao toque" href={`#/locacao/${l.id}`}><b>{l.inquilino}</b><p>{l.unidade}. {l.fim < hoje() ? 'Terminou' : 'Termina'} em {dataBR(l.fim)}</p><small className={`selo ${l.renovacao === 'conferir' || (!l.renovacao && l.quer_renovar === 'sim') ? 'aberta' : 'andamento'}`}>{l.renovacao ? { assinar: 'Renovação enviada: esperando a pessoa assinar', conferir: 'Renovação assinada: conferir' }[l.renovacao] : { sim: 'Quer renovar: mandar o contrato', nao: 'Vai sair: combinar o dia' }[l.quer_renovar] ?? 'Ainda não respondeu se quer renovar'}</small></a>)}</>}
    {d.saidas.length > 0 && <><h2>Vão sair</h2>{d.saidas.map((l) => <a key={l.id} className="cartao toque" href={`#/locacao/${l.id}`}><b>{l.inquilino}</b><p>{l.unidade}. {l.saida_em < hoje() ? `Avisou que saía em ${dataBR(l.saida_em)}` : l.saida_em === hoje() ? 'Sai hoje' : `Sai em ${dataBR(l.saida_em)}`}</p><small className={`selo ${l.saida_em <= hoje() ? 'aberta' : 'andamento'}`}>{l.saida_em <= hoje() ? 'Fazer a conta e encerrar' : `Avisou em ${dataBR(l.aviso_saida_em)}`}</small></a>)}</>}
    {d.devolver.length > 0 && <><h2>Dinheiro para devolver</h2>{d.devolver.map((l) => <a key={l.id} className="cartao toque" href={`#/locacao/${l.id}`}><b>Devolver {reais(l.saldo_saida_centavos)} para {l.inquilino}</b><p>{l.unidade}. Saiu em {dataBR(l.encerrada_em)}. Já devolveu? Toque para marcar.</p></a>)}</>}
    {(d.luz > 0 || d.copia.lembrar) && <h2>Lembretes</h2>}
    {d.luz > 0 && <a className="cartao toque" href="#/luz"><b>Hora de ler a luz</b><p>{d.luz === 1 ? '1 medidor para anotar' : `${d.luz} medidores para anotar`}. Toque para começar.</p></a>}
    {d.copia.lembrar && <a className="cartao toque" href="#/copia"><b>Hora de guardar uma cópia de segurança do app</b><p>{d.copia.ultima ? `A última foi em ${dataBR(d.copia.ultima)}.` : 'Você ainda não guardou nenhuma.'} Toque para baixar.</p></a>}
    {cobrar.length > 0 && <><h2>Pagamentos</h2>{cobrar.map((c) => <div key={c.id} id={`conta-${c.id}`} className="cartao"><b>{c.nome}</b><p>{c.unidade}: {c.descricao}</p><p><b>{reais(c.valor_hoje)}</b>, {quando(c)}</p><Esperando c={c} />
      {c.informada_em ? <DisseQuePagou c={c} />
        : <a className="botao zap" target="_blank" rel="noreferrer" href={zap(c.celular, recado(c))} onClick={() => api(`/cobrancas/${c.id}/avisada`, { corpo: {} }).then(recarregar, () => {})}>{d.zap && !c.avisada_em ? 'Avisar agora (o app também avisa sozinho)' : c.avisada_em ? `Avisar de novo (avisado em ${new Date(c.avisada_em).toLocaleDateString('pt-BR')})` : 'Avisar pelo WhatsApp'}</a>}
      <Receber c={c} feito={recarregar} />{c.informada_em && <NaoCaiu c={c} feito={recarregar} />}</div>)}</>}
    {chamados.length > 0 && <><h2>Problemas avisados</h2>{chamados.map((r) => <Chamado key={r.id} r={r} feito={recarregar} />)}</>}
  </Tela>;
}

function Chamado({ r, feito }) {
  const [resposta, setResposta] = useRascunho(`resposta-${r.id}`, '');
  const [enviada, setEnviada] = useState(false);
  const a = useAcao();
  // Aberto de novo, o problema sobe na lista. A tela vai junto, para a resposta não ir para a pessoa errada.
  const caixa = useRef(), reabriu = useRef(false);
  useEffect(() => { if (r.situacao === 'resolvida' || !reabriu.current) return; reabriu.current = false; caixa.current.focus({ preventScroll: true }); caixa.current.scrollIntoView(); }, [r.situacao]);
  const salvar = async (situacao) => { await api(`/reclamacoes/${r.id}`, { metodo: 'PUT', corpo: { situacao, resposta } }); setEnviada(Boolean(resposta.trim())); setResposta(''); esquecer(`resposta-${r.id}`); await feito(); };
  return <div className="cartao" ref={caixa} tabIndex={-1}><small className={`selo ${r.situacao}`}>{{ aberta: 'Novo', andamento: 'Resolvendo', resolvida: 'Resolvido' }[r.situacao]}</small>
    <p><b>{r.assunto}</b></p><p>{r.descricao}</p><p className="miudo">{r.nome}, {r.unidade}</p>
    {r.foto_id && <a href={`#/arquivo/${r.foto_id}/problema`}><img className="previa" src={`/api/arquivos/${r.foto_id}`} alt="Foto do problema" /></a>}
    <Respostas r={r} nome="Você respondeu" />
    {r.situacao !== 'resolvida' ? <><Campo rotulo={`${r.respostas.length ? 'Outra resposta' : 'Resposta'} para ${r.nome.split(' ')[0]}, ${r.unidade}`} linhas={2} placeholder="Exemplo: vou aí amanhã de manhã" maxLength={1000} value={resposta} erro={a.erroDe('resposta')} onChange={(e) => { setEnviada(false); setResposta(e.target.value); }} />
      {enviada && <p className="bom" role="status">Resposta enviada.</p>}
      <Botao tipo="claro" ocupado={a.ocupado} onClick={() => a.fazer(() => salvar('andamento'))}>Responder</Botao>
      <Confirmar tipo="" botao="Já resolvi" pergunta="O problema foi resolvido?" sim="Sim, já resolvi" acao={() => salvar('resolvida')}>{resposta.trim() && <p>A resposta que você escreveu vai junto.</p>}</Confirmar></>
      : <Botao tipo="claro" ocupado={a.ocupado} onClick={() => a.fazer(() => { reabriu.current = true; return salvar(r.resposta ? 'andamento' : 'aberta'); })}>Abrir de novo</Botao>}
    <Erro>{a.erroGeral}</Erro>
  </div>;
}

export function Chamados() {
  const [d, r, erro] = useDados('/painel');
  return <Tela titulo="Problemas avisados" voltar="#/mais">{!d ? <Carregando erro={erro} tentar={r} /> : d.reclamacoes.length ? d.reclamacoes.map((x) => <Chamado key={x.id} r={x} feito={r} />) : <p>Ninguém avisou problema ainda.</p>}</Tela>;
}

// Quem está na unidade agora: aluguel ou pedido em andamento. Pedido pela metade ainda não segura a unidade.
const noLugar = (locacoes, u) => locacoes?.find((l) => l.unidade_id === u.id && !['documentos', 'recusada', 'encerrada'].includes(l.situacao));
const ocupada = (l) => !l ? 'Ocupada' : l.situacao === 'ativa' ? `Alugada para ${l.inquilino}` : `Pedido de ${l.inquilino}`;
export function Unidades({ voltar }) {
  const [d, r, erro] = useDados('/unidades');
  const [locacoes] = useDados('/locacoes');
  if (!d) return <Tela titulo="Kitnets e boxes" voltar={voltar}><Carregando erro={erro} tentar={r} /></Tela>;
  return <Tela titulo="Kitnets e boxes" voltar={voltar}><a className="botao" href="#/editar/nova">Cadastrar kitnet ou box</a>{!d.length && <p>Nenhuma kitnet ou box ainda. Cadastre a primeira para ela aparecer para os interessados.</p>}
    {['kitnet', 'box'].map((t) => { const l = d.filter((u) => u.tipo === t); return l.length > 0 && <div key={t}><h2>{t === 'kitnet' ? 'Kitnets' : 'Boxes'}</h2><ul className="lista">{l.map((u) => <li key={u.id}><a href={`#/editar/${u.id}`}><span>{u.nome}<small>{!u.livre ? ocupada(noLugar(locacoes, u)) : u.oculta ? 'Escondida' : 'Livre'}</small></span><b>{reais(u.valor_centavos)}</b></a></li>)}</ul></div>; })}
  </Tela>;
}

export function EditarUnidade({ id, nova, endereco }) {
  const [d, r, erro] = useDados('/unidades');
  if (!d) return <Tela voltar="#/unidades"><Carregando erro={erro} tentar={r} /></Tela>;
  const u = d.find((x) => x.id === Number(id));
  if (!u && id !== 'nova') return <Tela titulo="Não encontrei" voltar="#/unidades"><p>Essa unidade não existe no app.</p><a className="botao" href="#/unidades">Ver kitnets e boxes</a></Tela>;
  return <FormUnidade key={id} u={u} nova={nova} endereco={endereco} recarregar={r} />;
}
const MAX_FOTOS = 6; // o mesmo limite do servidor
function FormUnidade({ u, nova, endereco, recarregar }) {
  const [principal, setPrincipal] = useState(); // a foto que acabou de virar a principal
  const [f, setF] = useState({ tipo: u?.tipo ?? 'kitnet', nome: u?.nome ?? '', descricao: u?.descricao ?? '', endereco: u?.endereco ?? '', valor: u ? semCentavos(u.valor_centavos) : '', caucao: u ? semCentavos(u.caucao_centavos) : '', oculta: u?.oculta ?? false, cota: u?.cota_kwh ?? '' });
  const [locacoes] = useDados('/locacoes');
  const l = u && noLugar(locacoes, u);
  const a = useAcao();
  const c = (k) => ({ value: f[k], onChange: (e) => setF({ ...f, [k]: e.target.value }) });
  return <Tela titulo={u ? u.nome : 'Nova kitnet ou box'} voltar="#/unidades">
    {nova && <p className="bom">Salva. Agora coloque fotos, se quiser.</p>}
    {l && <><p>{ocupada(l)}.</p><a className="botao claro" href={`#/locacao/${l.id}`}>{l.situacao === 'ativa' ? 'Ver o aluguel' : 'Ver o pedido'}</a></>}
    {u && <><Foto id={u.foto_id} tipo={u.tipo} />
      {u.fotos.length < MAX_FOTOS ? <Enviar tipo="claro" aceita="image/*" caminho={`/unidades/${u.id}/fotos`} aoEnviar={recarregar}>{u.foto_id ? `Colocar mais uma foto (tem ${u.fotos.length} de ${MAX_FOTOS})` : 'Colocar uma foto'}</Enviar> : <p className="miudo">Já tem {MAX_FOTOS} fotos, que é o máximo.</p>}
      {u.foto_id && <details><summary>Ver, trocar ou apagar fotos</summary>{u.fotos.map((f, i) => <div key={f} className="cartao"><p><b>{i === 0 ? 'Foto principal' : `Foto ${i + 1}`}</b></p><Foto id={f} alt={`Foto ${i + 1}`} />{i === 0 && principal === f && <p className="bom" role="status" ref={aoCentro}>Esta agora é a foto principal.</p>}
        {i === 0 && <Enviar tipo="claro" aceita="image/*" caminho={`/unidades/${u.id}/foto`} aoEnviar={recarregar}>Trocar a foto principal</Enviar>}{i > 0 && <Principal u={u} foto={f} feito={async () => { setPrincipal(f); await recarregar(); }} />}
        <Confirmar tipo="link" botao="Apagar esta foto" pergunta="Apagar esta foto?" sim="Sim, apagar" acao={async () => { await api(`/unidades/${u.id}/fotos/${f}`, { metodo: 'DELETE' }); await recarregar(); }}>{i === 0 && u.fotos.length > 1 && <p>A foto 2 passa a ser a principal.</p>}</Confirmar></div>)}</details>}</>}
    <form onSubmit={(e) => { e.preventDefault(); a.fazer(async () => {
      const corpo = { ...f, valor_centavos: centavos(f.valor), caucao_centavos: centavos(f.caucao || '0'), cota_kwh: f.cota };
      const x = await api(u ? `/unidades/${u.id}` : '/unidades', { metodo: u ? 'PUT' : 'POST', corpo });
      if (u) voltarPara('#/unidades'); else trocarPor(`#/editar/${x.id}/salva`);
    }); }}>
      <div className="duas" role="radiogroup" aria-label="Tipo">{['kitnet', 'box'].map((t) => <button type="button" role="radio" aria-checked={f.tipo === t} key={t} className={f.tipo === t ? 'ativo' : ''} onClick={() => setF({ ...f, tipo: t })}>{t === 'kitnet' ? 'Kitnet' : 'Box'}</button>)}</div>
      <Campo rotulo="Nome" placeholder="Exemplo: Kitnet 1" {...c('nome')} />
      <Campo rotulo="Como é" linhas={3} placeholder="Tamanho, andar, o que está incluso" {...c('descricao')} />
      <Campo rotulo="Endereço completo" ajuda="Aparece no contrato, não no anúncio. Mudar aqui não altera contratos já feitos." placeholder="Rua, número, bairro e cidade" maxLength={200} foco={endereco} {...c('endereco')} />
      <Valor rotulo="Aluguel por mês (R$)" placeholder="800,00" {...c('valor')} />
      <Valor rotulo="Caução (R$)" ajuda={`Dinheiro que você guarda e devolve quando a pessoa sair.${f.tipo === 'kitnet' ? ' No máximo 3 aluguéis.' : ''} Deixe vazio se não cobra.`} placeholder="Sem caução" {...c('caucao')} />
      <Campo rotulo="Luz incluída por mês (kWh)" ajuda="O que passar disso é cobrado à parte. Deixe vazio se não cobra luz. Mudar aqui não altera contratos já feitos." inputMode="numeric" placeholder="100" {...c('cota')} />
      <label className="marca"><input type="checkbox" checked={f.oculta} onChange={(e) => setF({ ...f, oculta: e.target.checked })} /> Esconder dos interessados (em reforma, por exemplo)</label>
      <Botao type="submit" ocupado={a.ocupado}>Salvar</Botao><Erro>{a.erro}</Erro></form>
    {!u && <p className="miudo">Depois de salvar, você pode colocar até {MAX_FOTOS} fotos.</p>}
  </Tela>;
}

function Principal({ u, foto, feito }) {
  const a = useAcao();
  return <><Botao tipo="claro" ocupado={a.ocupado} onClick={() => a.fazer(async () => { await api(`/unidades/${u.id}/fotos/${foto}/principal`, { metodo: 'PUT' }); await feito(); })}>Usar como principal</Botao><Erro>{a.erro}</Erro></>;
}

const comecou = (l) => { const n = dias(noBrasil(l.criado_em), hoje()); return n < 1 ? 'Começou hoje' : n === 1 ? 'Começou ontem' : `Começou há ${n} dias`; };
export function Locacoes() {
  const [d, r, erro] = useDados('/locacoes');
  if (!d) return <Tela titulo="Aluguéis"><Carregando erro={erro} tentar={r} /></Tela>;
  const metade = d.filter((x) => x.situacao === 'documentos');
  const grupo = (t, l, junto) => l.length > 0 && <><h2>{t}</h2>{l === metade && <p>A pessoa começou e ainda não enviou. A unidade continua livre para os outros.</p>}<ul className="lista">{l.map((x) => <li key={x.id}><a href={`#/locacao/${x.id}`}><span>{x.inquilino}<small>{x.unidade}{!junto && `. ${l === metade ? comecou(x) : nomeSituacao(x)}`}</small></span><b>›</b></a></li>)}</ul></>;
  return <Tela titulo="Aluguéis">{!d.length && <><p>Nenhum pedido ainda. Mande o endereço do app para os interessados.</p><Convidar /></>}
    <a className="botao claro" href="#/morador">Cadastrar quem já mora</a>
    {grupo('Pedidos', d.filter((x) => ['analise', 'assinar', 'conferir'].includes(x.situacao)))}{grupo('Pedidos pela metade', metade)}{grupo('Alugados', d.filter((x) => x.situacao === 'ativa'), true)}{grupo('Antigos', d.filter((x) => ['recusada', 'encerrada'].includes(x.situacao)))}</Tela>;
}

// Para quem já mora lá e não vai fazer o pedido sozinho. A senha aparece só uma vez.
export function Morador() {
  const [d, r, erro] = useDados('/unidades');
  const [f, setF] = useRascunho('morador', { unidade_id: '', nome: '', celular: '', cpf: '' });
  const [pronto, setPronto] = useState();
  const a = useAcao();
  if (!d) return <Tela titulo="Cadastrar quem já mora" voltar="#/locacoes"><Carregando erro={erro} tentar={r} /></Tela>;
  if (pronto) return <Tela titulo="Cadastro feito" voltar="#/locacoes">
    <MostrarSenha titulo={`Senha de ${pronto.nome.split(' ')[0]} para entrar no app:`} celular={pronto.celular} senha={pronto.senha} msg={`Oi, ${pronto.nome.split(' ')[0]}! Fiz seu cadastro no app do aluguel. Entre em ${location.origin} com este celular e a senha ${pronto.senha}`} />
    <p>Mande agora: esta senha não aparece de novo. Se perder, abra o aluguel da pessoa e crie outra.</p>
    <a className="botao" href={`#/locacao/${pronto.id}`}>Fazer o contrato</a></Tela>;
  const livres = d.filter((u) => u.livre);
  if (!livres.length) return <Tela titulo="Cadastrar quem já mora" voltar="#/locacoes"><p>Não há kitnet nem box livre no app. Cadastre primeiro a unidade onde a pessoa mora.</p><a className="botao" href="#/editar/nova">Cadastrar kitnet ou box</a></Tela>;
  const c = (k) => ({ value: f[k], erro: a.erroDe(k), onChange: (e) => setF({ ...f, [k]: e.target.value }) });
  return <Tela titulo="Cadastrar quem já mora" voltar="#/locacoes">
    <p>O app cria o acesso da pessoa. Ela não precisa mandar documentos. Depois, você faz o contrato com a data em que ela entrou.</p>
    <form onSubmit={(e) => { e.preventDefault(); a.fazer(async () => { const x = await api('/moradores', { corpo: { ...f, unidade_id: Number(f.unidade_id) } }); setPronto({ ...f, ...x }); esquecer('morador'); scrollTo(0, 0); }); }}>
      <label className="campo"><span>Onde a pessoa mora</span><select value={f.unidade_id} onChange={(e) => setF({ ...f, unidade_id: e.target.value })}><option value="">Escolha</option>{livres.map((u) => <option key={u.id} value={u.id}>{u.nome}</option>)}</select><Erro>{a.erroDe('unidade_id')}</Erro></label>
      <Campo rotulo="Nome completo da pessoa" maxLength={100} {...c('nome')} />
      <CampoFone rotulo="Celular da pessoa, com DDD" autoComplete="off" {...c('celular')} />
      <Campo rotulo="CPF da pessoa" inputMode="numeric" placeholder="000.000.000-00" {...c('cpf')} value={cpfBR(f.cpf)} />
      <Botao type="submit" ocupado={a.ocupado}>Cadastrar</Botao><Erro>{a.erroGeral}</Erro></form>
  </Tela>;
}

export const Convidar = () => <a className="botao zap" target="_blank" rel="noreferrer" href={`https://wa.me/?text=${encodeURIComponent(`Oi! Veja as kitnets e os boxes para alugar e faça seu pedido por aqui: ${location.origin}`)}`}>Mandar pelo WhatsApp</a>;

// Contrato com início antigo (quem já mora lá) nasce com aluguéis vencidos. Avisa antes de criar.
const quantosVencidos = (l) => mesesDeAluguel(l.inicio, somaDias(hoje(), -1), l.dia_vencimento).length;
function Vencidos({ l, morador }) {
  const n = quantosVencidos(l), { inicio } = l;
  if (n > 0 && morador) return <p className="caixa">O início é {dataBR(inicio)}, e {n === 1 ? '1 aluguel já venceu. No fim, você diz se esse aluguel já foi pago.' : `${n} aluguéis já venceram. No fim, você diz se esses aluguéis já foram pagos.`}</p>;
  return n > 0 && <p className="caixa atencao">O início é {dataBR(inicio)}. {n === 1 ? '1 aluguel já venceu e vai aparecer como atrasado' : `${n} aluguéis já venceram e vão aparecer como atrasados`} quando o aluguel começar.</p>;
}
// Sem opção marcada: quem começa um aluguel antigo precisa dizer se ele já foi pago.
function JaPagou({ l, valor, mudar }) {
  const n = quantosVencidos(l), contas = `${l.caucao_centavos > 0 ? 'o caução e ' : ''}${n === 1 ? 'o aluguel que já venceu' : `os ${n} aluguéis que já venceram`}`;
  return <fieldset><legend>A pessoa já pagou {contas}?</legend>
    {[[true, 'Sim, já pagou'], [false, 'Não, ainda não pagou']].map(([v, t]) => <label key={t} className="marca"><input type="radio" name="ja-pagou" checked={valor === v} onChange={() => mudar(v)} /> {t}</label>)}
    {valor === true && <p>O app marca tudo como recebido no dia do vencimento. Isso muda os meses passados do relatório da contadora.</p>}
    {valor === false && <p>As contas aparecem como atrasadas. Se alguma já foi paga, marque depois em "Para receber".</p>}</fieldset>;
}
// Sem endereço o contrato também sai, então só avisa. O que foi preenchido na tela fica guardado.
const SemEndereco = ({ l }) => !l.unidade_endereco && <div className="caixa atencao"><p>Falta o endereço completo ({l.unidade}). Sem ele, o contrato sai só com o nome da unidade.</p><a className="botao claro" href={`#/editar/${l.unidade_id}/endereco`}>Colocar o endereço</a></div>;
const NOME_DOC = { frente: 'Documento (frente)', verso: 'Documento (verso)', renda: 'Comprovante de renda' };
export function Locacao({ id }) {
  const [l, r, erro] = useDados(`/locacoes/${id}`);
  const [jaPagos, setJaPagos] = useState(null);
  const [apagou, setApagou] = useState(false);
  if (!l) return <Tela voltar="#/locacoes"><Carregando erro={erro} tentar={r} /></Tela>;
  const post = (c, corpo = {}) => api(`/locacoes/${id}/${c}`, { corpo }).then(r);
  return <Tela titulo={l.inquilino} voltar="#/locacoes">
    <p><b>{l.unidade}</b>. {nomeSituacao(l)}.</p>{l.cpf && <p className="miudo">CPF {cpfBR(l.cpf)}</p>}
    <a className="botao zap" target="_blank" rel="noreferrer" href={zap(l.celular, `Oi, ${l.inquilino.split(' ')[0]}!`)}>WhatsApp {foneBR(l.celular)}</a>
    {l.situacao === 'recusada' && !desistiu(l) && l.motivo && <p className="caixa">Motivo: {l.motivo}</p>}
    {l.situacao === 'documentos' && <><p className="caixa">{comecou(l)}. {l.unidade} continua livre para os outros até a pessoa enviar o pedido.</p><Recusar post={post} metade /></>}
    {l.situacao === 'analise' && <Aprovar l={l} feito={r} />}
    {l.situacao === 'assinar' && <><div className="caixa">{l.motivo ? <><p>Você pediu para assinar de novo. Avise a pessoa.</p><p>Motivo: {l.motivo}</p></> : <p>O contrato já está no app da pessoa. Avise que ela pode assinar.</p>}</div>
      <a className="botao zap" target="_blank" rel="noreferrer" href={zap(l.celular, `Oi, ${l.inquilino.split(' ')[0]}! ${l.motivo ? `Você precisa assinar o contrato (${l.unidade}) de novo. Motivo: ${l.motivo}\nEntre no app para assinar` : `Seu pedido (${l.unidade}) foi aprovado. Entre no app para assinar o contrato`}: ${location.origin}`)}>{l.motivo ? 'Avisar para assinar de novo' : 'Avisar que foi aprovado'}</a>
      <a className="botao claro" href={`#/lercontrato/${id}`}>Ler o contrato</a>
      <details><summary>A pessoa assinou no papel</summary><p>Tire uma foto do contrato assinado, ou envie o PDF.</p><Enviar caminho={`/locacoes/${id}/assinado`} aoEnviar={r}>Enviar contrato assinado</Enviar></details>
      <details><summary>Mudar valor, prazo ou data</summary><Aprovar l={l} feito={r} /></details></>}
    {l.situacao === 'conferir' && <><h2>Confira o contrato</h2>{l.assinado_papel ? <><p>A pessoa assinou no papel. Confira a foto e comece o aluguel.</p><a className="botao claro" href={`#/arquivo/${l.assinado_id}/papel`}>Ver a foto do contrato</a></> : <>
      <a className="botao claro" href={`/api/arquivos/${l.assinado_id}?baixar=1`} download>1. Baixar contrato assinado</a><a className="botao claro" href="https://validar.iti.gov.br" target="_blank" rel="noreferrer">2. Conferir no site do Gov.br</a><a className="botao claro" href="https://assinador.iti.br" target="_blank" rel="noreferrer">3. Assinar também no Gov.br</a>
      <Enviar tipo="claro" caminho={`/locacoes/${id}/final`} aoEnviar={r}>{l.final_id ? '4. Contrato final enviado. Trocar' : '4. Enviar com as duas assinaturas'}</Enviar></>}
      <Confirmar tipo="" botao={l.assinado_papel ? 'Começar o aluguel' : '5. Começar o aluguel'} pergunta={l.final_id || l.assinado_papel ? 'Contrato conferido? As cobranças vão começar.' : 'Você ainda não enviou o contrato com a sua assinatura. Começar mesmo assim?'} sim="Sim, começar" acao={() => { if (quantosVencidos(l) > 0 && jaPagos === null) throw new Error('Falta escolher: a pessoa já pagou ou ainda não pagou?'); return post('ativar', { ja_pagos: jaPagos === true }); }}>{(a) => quantosVencidos(l) > 0 && <JaPagou l={l} valor={jaPagos} mudar={(v) => { a.setErro(''); setJaPagos(v); }} />}</Confirmar>
      <Devolver post={post} /></>}
    {['analise', 'assinar', 'conferir'].includes(l.situacao) && <Recusar post={post} semDocs={!l.tem_documentos} />}
    {['ativa', 'encerrada'].includes(l.situacao) && <Ativa l={l} feito={r} />}
    {['conferir', 'ativa', 'encerrada'].includes(l.situacao) && <a className="botao claro" href={`#/vistoria/${id}`}>Fotos da entrada e da saída{l.vistoria.length > 0 && ` (${l.vistoria.length})`}</a>}
    {l.documentos.length > 0 && !['documentos', 'analise'].includes(l.situacao) && <details><summary>Documentos da pessoa</summary><Docs l={l} /></details>}
    {l.documentos.length > 0 && l.situacao === 'encerrada' && <Confirmar botao="Apagar os documentos da pessoa" pergunta={`Apagar os documentos de ${l.inquilino}?`} sim="Sim, apagar" acao={async () => { await api(`/locacoes/${id}/documentos`, { metodo: 'DELETE' }); setApagou(true); await r(); }}><p>Não tem volta. As fotos do RG ou CNH{l.tipo === 'kitnet' && ' e o comprovante de renda'} são apagadas. O contrato e os pagamentos continuam guardados.</p></Confirmar>}
    {apagou && !l.documentos.length && <p className="bom" role="status">Documentos apagados.</p>}
    {!['recusada'].includes(l.situacao) && <Senha l={l} />}
  </Tela>;
}
const Docs = ({ l }) => l.documentos.map((d) => <a key={d.tipo} className="botao claro" href={`#/arquivo/${d.arquivo_id}/${d.tipo}`}>{NOME_DOC[d.tipo]}</a>);
// Mostra o arquivo dentro do app: aberto sozinho, no app instalado, ele não tem botão de voltar.
// Com "conta", mostra de quem é o comprovante, e sempre o último que a pessoa mandou.
export function Arquivo({ id, tipo, conta }) {
  const [c, r, erro] = useDados(conta ? `/cobrancas/${conta}` : '/eu');
  const [semImagem, setSemImagem] = useState(false);
  if (conta && !c) return <Tela titulo="Comprovante" voltar="#/"><Carregando erro={erro} tentar={r} /></Tela>;
  if (conta && c.comprovante_id) id = c.comprovante_id;
  return <Tela titulo={NOME_DOC[tipo] ?? ({ papel: 'Contrato assinado', comprovante: 'Comprovante' }[tipo] ?? 'Foto do problema')} voltar="#/">
    {conta && <p><b>{c.nome}</b>, {c.unidade}<br />{c.descricao}: <b>{reais(c.situacao === 'paga' ? c.valor_pago_centavos : c.valor_hoje)}</b></p>}
    {semImagem ? <p className="caixa">Não dá para mostrar este arquivo aqui. Se for um PDF, baixe para abrir.</p>
      : <img className="inteira" src={`/api/arquivos/${id}`} alt="" onError={() => setSemImagem(true)} />}
    <a className="botao claro" href={`/api/arquivos/${id}?baixar=1`} download>Baixar</a>
  </Tela>;
}
function Recusar({ post, metade, semDocs }) {
  const [motivo, setMotivo] = useState('');
  return <Confirmar botao={metade ? 'Encerrar este pedido' : 'Não aprovar'} pergunta={metade ? 'Encerrar este pedido?' : 'Não aprovar este pedido?'} sim={metade ? 'Sim, encerrar' : 'Sim, não aprovar'} acao={() => post('cancelar', { motivo })}><p>{semDocs ? 'O cadastro da pessoa continua, e a unidade fica livre.' : metade ? 'Os documentos que a pessoa já mandou serão apagados.' : 'Os documentos da pessoa serão apagados.'}</p><Campo rotulo="Motivo (a pessoa vai ler)" value={motivo} onChange={(e) => setMotivo(e.target.value)} /></Confirmar>;
}
function Devolver({ post }) {
  const [motivo, setMotivo] = useState('');
  return <Confirmar botao="Pedir para assinar de novo" pergunta="Devolver o contrato para a pessoa?" sim="Sim, devolver" acao={async () => { if (!motivo.trim()) throw new Error('Escreva o motivo, para a pessoa saber o que corrigir.'); await post('devolver', { motivo }); }}><Campo rotulo="Motivo (a pessoa vai ler)" maxLength={300} value={motivo} onChange={(e) => setMotivo(e.target.value)} /></Confirmar>;
}
const MostrarSenha = ({ titulo, celular, senha, msg }) => <div className="caixa"><p>{titulo}</p><p className="preco">{senha}</p><a className="botao zap" target="_blank" rel="noreferrer" href={zap(celular.replace(/\D/g, ''), msg)}>Mandar no WhatsApp</a></div>;
function Senha({ l }) {
  const [s, setS] = useState('');
  if (s) return <MostrarSenha titulo={`Senha nova de ${l.inquilino.split(' ')[0]}:`} celular={l.celular} senha={s} msg={`Sua senha nova do app do aluguel é ${s}`} />;
  return <Confirmar tipo="link" botao="A pessoa esqueceu a senha" pergunta="Criar uma senha nova?" sim="Sim, criar" acao={async () => setS((await api(`/locacoes/${l.id}/senha`, { corpo: {} })).senha)} />;
}

// Como a unidade estava quando a pessoa entrou e quando saiu. Ajuda a combinar os consertos.
export function Vistoria({ id }) {
  const [l, r, erro] = useDados(`/locacoes/${id}`);
  if (!l) return <Tela titulo="Fotos da entrada e da saída" voltar={`#/locacao/${id}`}><Carregando erro={erro} tentar={r} /></Tela>;
  const pode = ['conferir', 'ativa', 'encerrada'].includes(l.situacao);
  return <Tela titulo="Fotos da entrada e da saída" voltar={`#/locacao/${id}`}>
    <p>{l.unidade}, {l.inquilino}. Fotografe paredes, piso, portas, pia e banheiro. A pessoa também vê estas fotos, mas não pode mudar.</p>
    {!pode && <p className="caixa">As fotos podem ser colocadas depois que a pessoa assinar o contrato.</p>}
    {[['entrada', 'Na entrada'], ['saida', 'Na saída']].map(([m, t]) => <div key={m}><h2>{t}</h2>
      {!l.vistoria.some((f) => f.momento === m) && <p>Nenhuma foto ainda.</p>}
      <FotosVistoria l={l} momento={m} acoes={(f) => <AcoesDaFoto f={f} feito={r} />} />
      {pode && <Enviar tipo="claro" aceita="image/*" caminho={`/locacoes/${id}/vistoria/${m}`} aoEnviar={r}>Colocar foto da {m === 'entrada' ? 'entrada' : 'saída'}</Enviar>}</div>)}
  </Tela>;
}
function AcoesDaFoto({ f, feito }) {
  const [obs, setObs] = useRascunho(`vistoria-${f.id}`, f.observacao);
  const [salvo, setSalvo] = useState(false);
  const a = useAcao();
  return <><Campo rotulo="Observação (se quiser)" placeholder="Exemplo: risco na porta do banheiro" maxLength={300} value={obs} onChange={(e) => { setSalvo(false); setObs(e.target.value); }} />
    {obs.trim() !== f.observacao && <Botao tipo="claro" ocupado={a.ocupado} onClick={() => a.fazer(async () => { await api(`/vistoria/${f.id}`, { metodo: 'PUT', corpo: { observacao: obs } }); await feito(); setSalvo(true); })}>Salvar a observação</Botao>}{salvo && <p className="bom" role="status">Salvo.</p>}<Erro>{a.erro}</Erro>
    <Confirmar tipo="link" botao="Apagar esta foto" pergunta="Apagar esta foto?" sim="Sim, apagar" acao={async () => { await api(`/vistoria/${f.id}`, { metodo: 'DELETE' }); await feito(); }}><p>Não tem volta. A observação dela também some.</p></Confirmar></>;
}

function Aprovar({ l, feito }) {
  const chave = `contrato-${l.id}-${l.situacao}`;
  const [f, setF] = useRascunho(chave, { inicio: l.inicio ?? hoje(), dia: String(l.dia_vencimento ?? ''), meses: String(l.meses ?? 6), valor: semCentavos(l.valor_centavos ?? l.unidade_valor), caucao: semCentavos(l.caucao_centavos ?? l.unidade_caucao), multa: semCentavos(l.multa_centavos ?? l.unidade_caucao) });
  const [resumo, setResumo] = useState();
  const a = useAcao();
  const [conferindo, conferir, fechar] = usePergunta(() => a.setErro(''));
  const c = (k) => ({ value: f[k], onChange: (e) => setF({ ...f, [k]: e.target.value }) });
  const aprovar = (corpo) => api(`/locacoes/${l.id}/aprovar`, { corpo });
  if (conferindo) return <div className="pergunta" ref={aoCentro}><p><b>Confira antes de criar o contrato</b></p>
    <p>{l.unidade}, para {l.inquilino}</p><p>De {dataBR(resumo.inicio)} até {dataBR(somaMeses(resumo.inicio, resumo.meses))} ({resumo.meses} {resumo.meses === 1 ? 'mês' : 'meses'})</p>
    <p>Aluguel por mês: <b>{reais(resumo.valor_centavos)}</b></p><p>Vence todo dia <b>{diaDoVencimento(resumo)}</b>. O primeiro, de {dataBR(resumo.inicio)} a {dataBR(somaMeses(resumo.inicio, 1))}, vence em <b>{dataBR(vencimentoDoMes(resumo.inicio, 1, resumo.dia_vencimento))}</b></p><p>Caução: <b>{reais(resumo.caucao_centavos)}</b></p><p>Multa cheia por sair antes: <b>{reais(resumo.multa_centavos)}</b></p>
    {l.unidade_cota !== null && <p>Luz incluída: <b>{l.unidade_cota} kWh por mês</b></p>}
    <Vencidos l={resumo} morador={!l.tem_documentos} /><SemEndereco l={l} /><p>Ao confirmar, a pessoa já pode assinar.</p>
    <Botao ocupado={a.ocupado} onClick={() => a.fazer(async () => { await aprovar(resumo); esquecer(chave); await feito(); fechar(); scrollTo(0, 0); })}>Confirmar</Botao>
    <Botao tipo="claro" disabled={a.ocupado} onClick={() => { a.setErro(''); fechar(); }}>Voltar e corrigir</Botao><Erro>{a.erro}</Erro></div>;
  return <>{l.situacao === 'analise' && (l.tem_documentos ? <><h2>1. Veja os documentos</h2><Docs l={l} /><h2>2. Combine o contrato</h2></> : <><h2>Faça o contrato</h2><p>Você cadastrou esta pessoa, sem documentos. Use em "Começa em" a data em que ela entrou. No fim, ao começar o aluguel, você diz se os aluguéis antigos já foram pagos.</p></>)}
    <form onSubmit={(e) => { e.preventDefault(); a.fazer(async () => { const corpo = { inicio: f.inicio, dia_vencimento: f.dia ? Number(f.dia) : null, meses: Number(f.meses), valor_centavos: centavos(f.valor), caucao_centavos: centavos(f.caucao), multa_centavos: centavos(f.multa) }; await aprovar({ ...corpo, so_conferir: true }); setResumo(corpo); conferir(); }); }}>
      <Campo rotulo="Começa em" type="date" {...c('inicio')} />
      <label className="campo"><span>Dia de pagar o aluguel</span><small>A pessoa sempre paga depois do mês usado.</small><select {...c('dia')}><option value="">O mesmo dia em que começa</option>{Array.from({ length: 28 }, (_, i) => <option key={i} value={i + 1}>Todo dia {i + 1}</option>)}</select></label>
      <Campo rotulo="Por quantos meses" inputMode="numeric" {...c('meses')} />
      <Valor rotulo="Aluguel por mês (R$)" {...c('valor')} /><Valor rotulo="Caução (R$)" {...c('caucao')} />
      <Valor rotulo="Multa cheia por sair antes (R$)" ajuda="O app cobra só a parte dos dias que faltarem. Exemplo: multa de 800,00 e metade do prazo pela frente, cobra 400,00." {...c('multa')} />
      <Botao type="submit" ocupado={a.ocupado}>{l.situacao === 'analise' ? 'Aprovar e criar contrato' : 'Criar o contrato de novo'}</Botao><Erro>{a.erro}</Erro></form></>;
}

const Desfazer = ({ c, feito }) => <Confirmar tipo="link" botao="Desfazer" pergunta={`Desfazer o recebido de ${reais(c.valor_pago_centavos)}?`} sim="Sim, desfazer" acao={async () => { await api(`/cobrancas/${c.id}/desfazer`, { corpo: {} }); await feito(); }}>
  <p>{c.descricao}. Use se você marcou por engano. A conta volta para "Para receber".</p></Confirmar>;

function Ativa({ l, feito }) {
  // o mesmo que o servidor aceita desfazer
  const podeDesfazer = (c) => !c.asaas_id && c.forma !== 'descontado do caução' && (l.situacao === 'ativa' || c.tipo === 'acerto');
  const abertas = l.cobrancas.filter((c) => c.situacao === 'aberta');
  const pagas = l.cobrancas.filter((c) => c.situacao === 'paga').sort(maisNovaPrimeiro);
  const arq = l.final_id ?? l.assinado_id;
  const [contaAberta, abrirConta] = useRascunho(`saida-${l.id}`, false);
  const caixaDaConta = useRef();
  const verConta = () => { abrirConta(true); setTimeout(() => caixaDaConta.current?.scrollIntoView()); };
  return <><div className="caixa"><p>De {dataBR(l.inicio)} até {dataBR(l.encerrada_em ?? l.fim)}</p><p>Aluguel: {reais(l.valor_atual)}, todo dia {diaDoVencimento(l)}</p>{l.caucao_centavos > 0 && <p>Caução do contrato: {reais(l.caucao_centavos)}</p>}</div>
    {l.conta_saida && <><h2>Conta da saída</h2><LinhasDaSaida {...l.conta_saida} /></>}
    {l.saldo_saida_centavos !== null && <p className="preco">{l.saldo_saida_centavos >= 0 ? 'Para devolver: ' : 'Faltou receber: '}{reais(Math.abs(l.saldo_saida_centavos))}</p>}
    {l.saldo_saida_centavos > 0 && <Devolvi l={l} feito={feito} />}
    {l.situacao === 'ativa' && l.saida_em && <div className="caixa atencao"><p><b>{l.inquilino.split(' ')[0]} vai sair em {dataBR(l.saida_em)}.</b></p><p>Avisou pelo app em {dataBR(l.aviso_saida_em)}. O aluguel só termina quando você encerrar.</p>
      {avisoCurto(l, l.saida_em, l.aviso_saida_em) && <p>São menos de 30 dias entre o aviso e a saída, e o prazo do contrato já terá acabado. Pela lei (Lei 8.245, artigo 6º), sem o aviso por escrito de 30 dias, o dono pode cobrar um mês de aluguel. O app não cobra isso sozinho.</p>}
      <Botao tipo="claro" onClick={verConta}>Ver a conta da saída</Botao></div>}
    {l.situacao === 'ativa' && <Renovar l={l} feito={feito} />}
    {arq && <a className="botao claro" href={`/api/arquivos/${arq}?baixar=1`} download>Baixar o contrato</a>}<Renovacoes l={l} />
    <h2>Para receber</h2>{abertas.length ? abertas.map((c) => <div key={c.id} id={`conta-${c.id}`} className="cartao"><p>{c.descricao}</p><p><b>{reais(c.valor_hoje)}</b>, {quando(c)}</p><Esperando c={c} />{c.informada_em && <DisseQuePagou c={c} />}<Receber c={c} nome={l.inquilino} feito={feito} />{c.informada_em && <NaoCaiu c={c} feito={feito} />}</div>) : <p>Nada em aberto.</p>}
    {pagas.length > 0 && <details><summary>Já recebidos ({pagas.length})</summary><ul className="lista">{pagas.map((c) => <li key={c.id} className="recebido"><span>{c.descricao}<small>{dataBR(c.paga_em)}, {c.forma}{c.valor_pago_centavos !== c.valor_centavos && `. A conta era de ${reais(c.valor_centavos)}`}</small></span><b>{reais(c.valor_pago_centavos)}</b><Recibo c={c} /><VerComprovante c={c} tipo="link" />{podeDesfazer(c) && <Desfazer c={c} feito={feito} />}</li>)}</ul></details>}
    {l.situacao === 'ativa' && <div ref={caixaDaConta}><Saida key={l.saida_em} l={l} feito={feito} aberto={contaAberta} setAberto={abrirConta} /></div>}</>;
}

const Devolvi = ({ l, feito }) => {
  const marcar = async (corpo) => { await api(`/locacoes/${l.id}/devolvi`, { corpo }); await feito(); };
  return l.devolvido_em ? <><p className="bom">Você devolveu em {dataBR(l.devolvido_em)}.</p><Confirmar tipo="link" botao="Marquei por engano" pergunta="Voltar para &quot;falta devolver&quot;?" sim="Sim, voltar" acao={() => marcar({ desfazer: true })} /></>
    : <Confirmar botao="Já devolvi" pergunta={`Você já devolveu ${reais(l.saldo_saida_centavos)} para ${l.inquilino}?`} sim="Sim, já devolvi" acao={() => marcar({})} />;
};

// Renovação: a pessoa diz se quer continuar, o gestor manda o contrato novo, ela assina e o gestor confirma.
function Renovar({ l, feito }) {
  const chave = `renovar-${l.id}`;
  const [f, setF] = useRascunho(chave, { meses: '12', valor: semCentavos(l.valor_centavos), multa: semCentavos(l.multa_centavos) });
  const [resumo, setResumo] = useState();
  const a = useAcao();
  const [conferindo, conferir, fechar] = usePergunta(() => a.setErro(''));
  const c = (k) => ({ value: f[k], onChange: (e) => setF({ ...f, [k]: e.target.value }) });
  const post = (etapa, corpo = {}) => api(`/locacoes/${l.id}/renovacao/${etapa}`, { corpo }).then(feito);
  const oi = `Oi, ${l.inquilino.split(' ')[0]}!`;
  const r = l.renovacao;
  const termos = r && <p>De {dataBR(r.inicio)} até {dataBR(r.fim)}, por <b>{reais(r.valor_centavos)}</b> por mês.</p>;
  const cancelar = r && <Confirmar tipo="link" botao="Cancelar a renovação" pergunta="Cancelar a renovação?" sim="Sim, cancelar" acao={async () => { await post('cancelar'); }}><p>O contrato novo é apagado. O aluguel continua como está hoje.</p></Confirmar>;
  if (r?.situacao === 'assinar') return <div className="cartao"><h2>Renovação enviada</h2>{termos}<p>{r.motivo ? `Você pediu para assinar de novo: ${r.motivo}` : 'Esperando a pessoa assinar.'}</p>
    <a className="botao zap" target="_blank" rel="noreferrer" href={zap(l.celular, `${oi} A renovação do contrato (${l.unidade}) está pronta${r.motivo ? ` para assinar de novo. Motivo: ${r.motivo}` : `, por ${reais(r.valor_centavos)} por mês`}. Entre no app para ler e assinar: ${location.origin}`)}>Avisar pelo WhatsApp</a>
    <a className="botao claro" href={`#/lerrenovacao/${l.id}`}>Ler o contrato novo</a>
    <details><summary>A pessoa assinou no papel</summary><p>Tire uma foto do contrato assinado, ou envie o PDF.</p><Enviar caminho={`/locacoes/${l.id}/renovacao/assinado`} aoEnviar={feito}>Enviar contrato assinado</Enviar></details>{cancelar}</div>;
  if (r) return <div className="cartao"><h2>Confira a renovação</h2>{termos}
    {r.assinado_papel ? <a className="botao claro" href={`#/arquivo/${r.assinado_id}/papel`}>Ver a foto do contrato</a> : <>
      <a className="botao claro" href={`/api/arquivos/${r.assinado_id}?baixar=1`} download>1. Baixar contrato assinado</a><a className="botao claro" href="https://validar.iti.gov.br" target="_blank" rel="noreferrer">2. Conferir no site do Gov.br</a><a className="botao claro" href="https://assinador.iti.br" target="_blank" rel="noreferrer">3. Assinar também no Gov.br</a>
      <Enviar tipo="claro" caminho={`/locacoes/${l.id}/renovacao/assinado`} aoEnviar={feito}>{r.dono_assinou ? '4. Contrato final enviado. Trocar' : '4. Enviar com as duas assinaturas'}</Enviar></>}
    <Confirmar tipo="" botao={r.assinado_papel ? 'Confirmar a renovação' : '5. Confirmar a renovação'} pergunta={r.dono_assinou || r.assinado_papel ? 'Contrato conferido?' : 'Você ainda não enviou o contrato com a sua assinatura. Renovar mesmo assim?'} sim="Sim, renovar" acao={() => post('concluir')}><p>Os aluguéis a partir de {dataBR(r.inicio)} passam a ser de {reais(r.valor_centavos)}.</p>{r.inicio > hoje() && r.multa_centavos > 0 && <p>Se a pessoa sair antes de {dataBR(r.inicio)}, a multa é a cheia do contrato novo: {reais(r.multa_centavos)}.</p>}</Confirmar>
    <Devolver post={post} />{cancelar}</div>;
  if (l.renovado_de) return <p className="caixa">Contrato renovado até {dataBR(l.fim)}. A partir de {dataBR(l.renovado_de)}, o aluguel é de {reais(l.valor_centavos)}.</p>;
  if (conferindo) return <div className="pergunta" ref={aoCentro}><p><b>Confira antes de mandar a renovação</b></p>
    <p>{l.unidade}, para {l.inquilino}</p><p>De {dataBR(resumo.inicio)} até {dataBR(resumo.fim)}</p><p>Aluguel por mês: <b>{reais(resumo.valor_centavos)}</b>{resumo.valor_centavos !== l.valor_centavos && ` (hoje é ${reais(l.valor_centavos)})`}</p><p>Multa cheia por sair antes: <b>{reais(resumo.multa_centavos)}</b></p><SemEndereco l={l} /><p>Ao confirmar, a pessoa já pode assinar.</p>
    <Botao ocupado={a.ocupado} onClick={() => a.fazer(async () => { await api(`/locacoes/${l.id}/renovar`, { corpo: resumo }); esquecer(chave); await feito(); fechar(); })}>Confirmar</Botao>
    <Botao tipo="claro" disabled={a.ocupado} onClick={() => { a.setErro(''); fechar(); }}>Voltar e corrigir</Botao><Erro>{a.erro}</Erro></div>;
  const form = <form onSubmit={(e) => { e.preventDefault(); a.fazer(async () => { const corpo = { meses: Number(f.meses), valor_centavos: centavos(f.valor), multa_centavos: centavos(f.multa) }; setResumo({ ...corpo, ...await api(`/locacoes/${l.id}/renovar`, { corpo: { ...corpo, so_conferir: true } }) }); conferir(); }); }}>
    <p>O novo prazo começa em {dataBR(l.renovar_de)}.{l.fim < hoje() && ` O mês que já começou continua por ${reais(l.valor_centavos)}.`}</p>
    <Campo rotulo="Por mais quantos meses" inputMode="numeric" {...c('meses')} /><Valor rotulo="Aluguel por mês (R$)" {...c('valor')} />
    <Valor rotulo="Multa cheia por sair antes (R$)" ajuda="O app cobra só a parte dos dias que faltarem." {...c('multa')} />
    <Botao type="submit" ocupado={a.ocupado}>Criar a renovação</Botao><Erro>{a.erro}</Erro></form>;
  if (!l.terminando) return <details><summary>Renovar o contrato</summary>{form}</details>;
  return <div className="cartao"><h2>{l.fim < hoje() ? 'O contrato terminou' : 'O contrato está terminando'}</h2><p>{l.fim < hoje() ? `O prazo acabou em ${dataBR(l.fim)}. O app continua criando os aluguéis até você renovar ou encerrar.` : `O prazo acaba em ${dataBR(l.fim)}.`}</p>
    <p className={l.quer_renovar === 'sim' ? 'bom' : 'caixa'}>{{ sim: 'A pessoa quer continuar.', nao: l.saida_em ? 'A pessoa já avisou o dia da saída.' : 'A pessoa disse que vai sair. Combine o dia com ela.' }[l.quer_renovar] ?? 'A pessoa ainda não respondeu se quer continuar.'}</p>
    {!l.quer_renovar && <a className="botao zap" target="_blank" rel="noreferrer" href={zap(l.celular, `${oi} Seu contrato (${l.unidade}) ${l.fim < hoje() ? 'terminou' : 'termina'} em ${dataBR(l.fim)}. Você quer continuar? Responda no app: ${location.origin}`)}>Perguntar pelo WhatsApp</a>}
    {l.quer_renovar === 'nao' ? <details><summary>Renovar mesmo assim</summary>{form}</details> : form}</div>;
}

// Espera a tela terminar de abrir, porque ela sempre começa do topo.
const aoTopo = (caixa) => { if (caixa) setTimeout(() => caixa.scrollIntoView()); };
function Saida({ l, feito, aberto, setAberto }) {
  const [f, setF] = useRascunho(`conta-${l.id}-${l.saida_em}`, { data: l.saida_em ?? hoje(), rendimento: '', danos: '', semMulta: false });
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
  return <div className="cartao" ref={aoTopo}><h2>Conta da saída</h2>
    {l.cota !== null && <p className="caixa">Antes de encerrar, anote a luz até hoje em <a href="#/luz">Luz dos inquilinos</a>. Ela entra nesta conta.</p>}
    <Campo rotulo="Dia da saída" type="date" value={f.data} onChange={(e) => setF({ ...f, data: e.target.value })} />
    <Valor rotulo="Rendimento da poupança do caução (R$)" placeholder="0,00" value={f.rendimento} onChange={(e) => setF({ ...f, rendimento: e.target.value })} />
    <a className="botao link" href={`#/vistoria/${l.id}`}>{l.vistoria.some((v) => v.momento === 'entrada') ? 'Ver as fotos da entrada' : 'Sem fotos da entrada. Colocar as da saída'}</a>
    <Valor rotulo="Consertos no imóvel (R$)" placeholder="0,00" value={f.danos} onChange={(e) => setF({ ...f, danos: e.target.value })} />
    <label className="marca"><input type="checkbox" checked={f.semMulta} onChange={(e) => setF({ ...f, semMulta: e.target.checked })} /> Não cobrar multa</label>
    <Erro>{a.erro}</Erro>
    {r && <><LinhasDaSaida creditos={r.creditos} debitos={r.debitos} />
      <p className="preco">{r.saldo >= 0 ? 'Devolver: ' : 'Falta receber: '}{reais(Math.abs(r.saldo))}</p>
      {r.saida > hoje() ? <p className="miudo">Isto é uma simulação. Encerre no dia em que a pessoa sair.</p>
        : <Confirmar tipo="" botao="Encerrar o aluguel" pergunta="Encerrar? Isso não pode ser desfeito." sim="Sim, encerrar" acao={async () => { await api(`/locacoes/${l.id}/encerrar`, { corpo: dados }); await feito(); }}><p>{l.unidade} volta a ficar livre no app.{r.saldo > 0 && ` Você devolve ${reais(r.saldo)} para a pessoa por fora do app.`}</p></Confirmar>}</>}
    <Botao tipo="link" onClick={() => setAberto(false)}>Fechar</Botao></div>;
}

export function Mais({ sair }) {
  return <Tela titulo="Mais"><AvisosNoCelular para="É de graça. O app avisa na hora quando chega pedido, pagamento, problema ou aviso de saída." /><a className="botao claro" href="#/guia">Aprender a usar o app</a><a className="botao claro" href="#/luz">Luz dos inquilinos</a><a className="botao claro" href="#/chamados">Problemas avisados</a><a className="botao claro" href="#/dados">Meus dados e Pix</a><a className="botao claro" href="#/avisos">Avisos pelo WhatsApp</a><a className="botao claro" href="#/modelos">Texto dos contratos</a><a className="botao claro" href="#/copia">Cópia de segurança</a><a className="botao claro" href="#/senha">Trocar minha senha</a><Confirmar tipo="link" botao="Sair do app" pergunta="Quer sair do app?" sim="Sim, sair" acao={sair}><p>Para voltar, você vai precisar do celular e da senha.</p></Confirmar></Tela>;
}

// Baixa tudo o que está no banco. O servidor só marca a data quando terminou de mandar.
export function Copia() {
  const [baixou, setBaixou] = useState(false);
  const [d, r, erro] = useDados('/painel', baixou ? 5 : undefined);
  if (!d) return <Tela titulo="Cópia de segurança" voltar="#/mais"><Carregando erro={erro} tentar={r} /></Tela>;
  const { ultima, lembrar } = d.copia;
  return <Tela titulo="Cópia de segurança" voltar="#/mais">
    <p>Baixe um arquivo com tudo o que está no app: pessoas, contratos, pagamentos, documentos e fotos. Se o banco se perder, quem cuida do app usa esse arquivo para trazer tudo de volta.</p>
    <p className={lembrar ? 'caixa atencao' : 'caixa'}>{ultima ? `Última cópia: ${dataBR(ultima)}.` : 'Nenhuma cópia ainda.'} Faça uma por mês.</p>
    <a className="botao" href="/api/copia" download onClick={() => setBaixou(true)}>Baixar a cópia</a>
    {baixou && <p className="bom" role="status">Baixando. Pode levar alguns minutos. Espere aparecer que o download terminou.</p>}
    <div className="caixa atencao"><p><b>Guarde em um lugar só seu.</b></p><p>O arquivo tem documentos das pessoas. Não mande em grupo nem por e-mail. De preferência, baixe no computador e guarde também em um pen drive.</p><p>Quando fizer uma cópia nova, apague as antigas. O que você apagou no app continua dentro delas.</p></div>
  </Tela>;
}

const NOME_AVISO = { conta_vencendo: 'Conta vencendo', conta_atrasada: 'Conta atrasada', pagamento_recebido: 'Pagamento recebido', pagamento_nao_achado: 'Pagamento não achado', pedido_aprovado: 'Pedido aprovado', pedido_encerrado: 'Pedido não aprovado', assinar_de_novo: 'Assinar de novo', contrato_confirmado: 'Contrato confirmado', contrato_terminando: 'Contrato terminando', renovacao_pronta: 'Renovação para assinar', problema_respondido: 'Resposta a um problema', resumo_do_dia: 'Seu resumo do dia' };
export function Avisos() {
  const [d, r, erro] = useDados('/avisos');
  const [mandou, setMandou] = useState(false);
  const a = useAcao();
  if (!d) return <Tela titulo="Avisos pelo WhatsApp" voltar="#/mais"><Carregando erro={erro} tentar={r} /></Tela>;
  return <Tela titulo="Avisos pelo WhatsApp" voltar="#/mais">
    {d.ligado ? <><p className="bom">Envio automático ligado.</p><p>O app manda as mensagens sozinho, pelo número de serviço. O resumo do dia vai para o seu celular.</p>
      <Botao tipo="claro" ocupado={a.ocupado} onClick={() => { setMandou(false); a.fazer(async () => { await api('/avisos/teste', { corpo: {} }); setMandou(true); }); }}>Mandar um teste para mim</Botao>{mandou && <p className="bom" role="status">O WhatsApp aceitou o teste. Confira se ele chegou no seu celular.</p>}<Erro>{a.erro}</Erro></>
      : <div className="caixa atencao"><p><b>Envio automático desligado.</b></p><p>Por enquanto, você toca no botão verde e a mensagem pronta abre no seu WhatsApp.</p><p>Para o app mandar sozinho, quem cuida da instalação precisa ligar o número de serviço. O passo a passo está no README.</p></div>}
    {d.ligado && <><h2>Últimas mensagens</h2>{d.lista.length ? <ul className="lista">{d.lista.map((x, i) => <li key={i}><span>{NOME_AVISO[x.modelo] ?? x.modelo}<small>{x.nome ?? 'Sem nome'}, {new Date(x.enviado_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}</small>{x.erro && <small className="menos">Não saiu. {x.erro}</small>}</span></li>)}</ul> : <p>Nenhuma mensagem ainda.</p>}</>}
    <details><summary>O que o app manda</summary><ul className="lista">{Object.entries(d.modelos).map(([k, t]) => <li key={k}><span>{NOME_AVISO[k]}<small>{t.replace(/\{\{\d\}\}/g, '…')}</small></span></li>)}</ul></details>
  </Tela>;
}

// O inquilino usa a mesma tela, com "voltar" para o início dele.
export function TrocarSenha({ voltar = '#/mais', ajuda }) {
  const [f, setF] = useState({ atual: '', nova: '' });
  const [pronto, setPronto] = useState(false);
  const a = useAcao();
  if (pronto) return <Tela titulo="Senha trocada" voltar={voltar}><p>Use a senha nova na próxima vez que entrar. Se o app estava aberto em outro aparelho, lá será preciso entrar de novo.</p><a className="botao" href="#/">Voltar para o início</a></Tela>;
  return <Tela titulo="Trocar minha senha" voltar={voltar}>
    <form onSubmit={(e) => { e.preventDefault(); a.fazer(async () => { await api('/senha', { metodo: 'PUT', corpo: f }); setPronto(true); }); }}>
      <CampoSenha rotulo="Sua senha atual" ajuda={ajuda} autoComplete="current-password" erro={a.erroDe('atual')} value={f.atual} mudar={(atual) => setF({ ...f, atual })} />
      <CampoSenha rotulo="Senha nova, de 6 números" ajuda="Anote em um lugar seguro." autoComplete="new-password" erro={a.erroDe('nova')} value={f.nova} mudar={(nova) => setF({ ...f, nova })} />
      <Botao type="submit" ocupado={a.ocupado}>Trocar a senha</Botao><Erro>{a.erroGeral}</Erro>
    </form>
  </Tela>;
}

export function Luz() {
  const [d, r, erro] = useDados('/luz');
  if (!d) return <Tela titulo="Luz dos inquilinos" voltar="#/mais"><Carregando erro={erro} tentar={r} /></Tela>;
  return <Tela titulo="Luz dos inquilinos" voltar="#/mais">
    <p>Uma vez por mês, anote o número de cada medidor. O app faz a conta e cobra só o que passou.</p>
    {!d.preco && <div className="caixa atencao"><p>Falta dizer o preço do kWh.</p><a className="botao" href="#/dados">Colocar o preço</a></div>}
    {!d.lista.length && <div className="caixa"><p>Nenhum inquilino com cota de luz. A cota é definida em cada kitnet e vale para os contratos feitos depois disso.</p><a className="botao claro" href="#/unidades">Ver unidades</a></div>}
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
    {u && !l.ler && !troca && !conta && <p className="miudo">A próxima leitura é a partir de {dataBR(somaDias(u.data, 28))}. Se a pessoa for sair, anote antes.</p>}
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

export function Relatorio({ inicial }) {
  const [mes, setMes] = useState(inicial ?? hoje().slice(0, 7));
  const [d, r, erro] = useDados(`/relatorio?mes=${mes}`);
  return <Tela titulo="Relatório da contadora" voltar="#/gestao"><Campo rotulo="Mês" type="month" value={mes} onChange={(e) => e.target.value && setMes(e.target.value)} />
    {!d ? <Carregando erro={erro} tentar={r} /> : <><p className="preco">Total: {reais(d.total)}</p>{d.luz > 0 && <p>Desse total, {reais(d.luz)} são de luz a mais.</p>}
      {d.linhas.length ? <ul className="lista">{d.linhas.map((l, i) => <li key={i}><span>{l.nome}<small>{dataBR(l.paga_em)}. {l.unidade}, {l.descricao}{l.forma && ` (${l.forma})`}</small></span><b>{reais(l.valor)}</b></li>)}</ul> : <p>Nenhuma receita neste mês.</p>}
      {d.caucoes.length > 0 && <p className="caixa">Caução recebido no mês: {reais(d.caucoes.reduce((t, c) => t + c.valor, 0))}. Não entra no total, porque é um dinheiro guardado.</p>}
      {d.linhas.length + d.caucoes.length > 0 && <><a className="botao" href={`/api/relatorio?mes=${mes}&formato=pdf`} download>Baixar em PDF</a><a className="botao claro" href={`/api/relatorio?mes=${mes}&formato=csv`} download>Baixar planilha</a></>}</>}
  </Tela>;
}

export function Dados({ modelos, titulo = 'Meus dados e Pix' }) {
  const [d, r, erro] = useDados('/ajustes');
  if (!d) return <Tela voltar="#/mais"><Carregando erro={erro} tentar={r} /></Tela>;
  return modelos ? <Form d={d} titulo="Texto dos contratos" linhas={18} campos={[['modelo_kitnet', 'Contrato de kitnet', 'Os pedaços entre {{ }} são trocados sozinhos. Não apague esses pedaços. Para voltar ao texto original do app, deixe o campo vazio e salve.'], ['modelo_box', 'Contrato de box', 'Aqui também: campo vazio volta ao texto original quando você salva.'], ['modelo_renovacao', 'Renovação do contrato', 'O termo que a pessoa assina para continuar. Campo vazio volta ao texto original.']]} />
    : <Form d={d} titulo={titulo} campos={[['nome', 'Seu nome completo', 'Aparece no contrato e no Pix.'], ['documento', 'Seu CPF ou CNPJ', ''], ['whatsapp', 'Seu WhatsApp com DDD', 'Os inquilinos falam com você por ele.'], ['pix_chave', 'Sua chave Pix', 'CPF, CNPJ, e-mail, chave aleatória ou celular com DDD.'], ['cidade', 'Sua cidade', ''], ['luz_preco', 'Preço de cada kWh a mais (R$)', 'Para cobrar a luz que passar da cota. Exemplo: 0,95. Veja o valor na conta da distribuidora.']]} />;
}
function Form({ d, titulo, campos, linhas }) {
  const mostrar = (x) => ({ ...x, luz_preco: x.luz_preco.replace('.', ',') });
  const [f, setF] = useState(mostrar(d));
  const [ok, setOk] = useState(false);
  const a = useAcao();
  return <Tela titulo={titulo} voltar="#/mais"><form onSubmit={(e) => { e.preventDefault(); a.fazer(async () => { setF(mostrar(await api('/ajustes', { metodo: 'PUT', corpo: Object.fromEntries(campos.map(([k]) => [k, f[k]])) }))); setOk(true); }); }}>
    {campos.map(([k, rotulo, ajuda]) => <Campo key={k} erro={a.erroDe(k)} rotulo={rotulo} ajuda={ajuda} linhas={linhas} value={f[k]} onChange={(e) => { setOk(false); setF({ ...f, [k]: e.target.value }); }} />)}
    <Botao type="submit" ocupado={a.ocupado}>Salvar</Botao>{ok && <p className="bom" role="status" ref={aoCentro}>Salvo.</p>}<Erro>{a.erroGeral}</Erro></form></Tela>;
}
