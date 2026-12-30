create table if not exists usuarios (
  id serial primary key,
  papel text not null check (papel in ('gestor','inquilino')),
  nome text not null,
  celular text not null unique,
  cpf text,
  senha_hash text not null,
  erros int not null default 0,
  bloqueado_ate timestamptz,
  asaas_cliente text,
  criado_em timestamptz not null default now()
);
create table if not exists sessoes (
  token_hash text primary key,
  usuario_id int not null references usuarios(id) on delete cascade,
  expira_em timestamptz not null
);
create table if not exists arquivos (
  id text primary key,
  dono_id int references usuarios(id) on delete cascade,
  mime text not null,
  nome text not null,
  dados bytea not null,
  publico boolean not null default false,
  criado_em timestamptz not null default now()
);
create table if not exists unidades (
  id serial primary key,
  tipo text not null check (tipo in ('kitnet','box')),
  nome text not null,
  descricao text not null default '',
  valor_centavos int not null check (valor_centavos > 0),
  caucao_centavos int not null default 0 check (caucao_centavos >= 0),
  foto_id text references arquivos(id) on delete set null,
  oculta boolean not null default false
);
create table if not exists locacoes (
  id serial primary key,
  unidade_id int not null references unidades(id),
  inquilino_id int not null references usuarios(id),
  situacao text not null default 'documentos' check (situacao in
    ('documentos','analise','assinar','conferir','ativa','recusada','encerrada')),
  inicio date,
  meses int,
  valor_centavos int,
  caucao_centavos int,
  multa_centavos int,
  contrato_texto text,
  contrato_id text references arquivos(id),
  assinado_id text references arquivos(id),
  final_id text references arquivos(id),
  motivo text,
  encerrada_em date,
  criado_em timestamptz not null default now()
);
-- Uma unidade nunca fica com duas pessoas ao mesmo tempo.
create unique index if not exists uma_locacao_por_unidade on locacoes (unidade_id)
  where situacao in ('analise','assinar','conferir','ativa');
create table if not exists documentos (
  locacao_id int not null references locacoes(id) on delete cascade,
  tipo text not null,
  arquivo_id text not null references arquivos(id) on delete cascade,
  primary key (locacao_id, tipo)
);
create table if not exists cobrancas (
  id serial primary key,
  locacao_id int not null references locacoes(id),
  tipo text not null check (tipo in ('aluguel','caucao','acerto')),
  descricao text not null,
  periodo_inicio date,
  periodo_fim date,
  vencimento date not null,
  valor_centavos int not null check (valor_centavos > 0),
  situacao text not null default 'aberta' check (situacao in ('aberta','paga','cancelada')),
  paga_em date,
  valor_pago_centavos int,
  forma text,
  informada_em timestamptz,
  avisada_em timestamptz,
  asaas_id text unique,
  boleto_url text,
  unique (locacao_id, tipo, vencimento)
);
create table if not exists reclamacoes (
  id serial primary key,
  locacao_id int not null references locacoes(id),
  assunto text not null,
  descricao text not null default '',
  foto_id text references arquivos(id),
  situacao text not null default 'aberta' check (situacao in ('aberta','andamento','resolvida')),
  resposta text,
  criado_em timestamptz not null default now()
);
create table if not exists ajustes (
  chave text primary key,
  valor text not null
);

-- Luz: cada unidade tem uma cota incluída no aluguel. O que passar vira cobrança extra.
alter table unidades add column if not exists cota_kwh int check (cota_kwh >= 0);
alter table locacoes add column if not exists cota_kwh int;
alter table cobrancas drop constraint if exists cobrancas_tipo_check;
alter table cobrancas add constraint cobrancas_tipo_check check (tipo in ('aluguel','caucao','acerto','luz'));
create table if not exists leituras (
  id serial primary key,
  locacao_id int not null references locacoes(id),
  data date not null,
  medidor int not null check (medidor >= 0),
  inicial boolean not null default false,
  usado int not null default 0,
  cota int not null default 0,
  preco numeric(10,4) not null default 0,
  cobranca_id int references cobrancas(id),
  foto_id text references arquivos(id)
);

-- Recebeu menos do que cobrou: a diferença vira outra cobrança, ligada à primeira.
alter table cobrancas add column if not exists origem_id int references cobrancas(id);
-- Resultado do acerto de saída: positivo = devolver para a pessoa; negativo = ela ficou devendo.
alter table locacoes add column if not exists saldo_saida_centavos int;
-- As linhas dessa conta, para explicar o valor depois de encerrar.
alter table locacoes add column if not exists conta_saida jsonb;
-- Avisos automáticos pelo WhatsApp: cada um sai uma vez só.
create table if not exists avisos (
  chave text primary key,
  enviado_em timestamptz not null default now()
);
-- A pessoa avisou que pagou, mas o gestor não achou o dinheiro no banco.
alter table cobrancas add column if not exists nao_caiu_em timestamptz;

-- Renovação: um termo novo, assinado como o contrato. "desde" conta os meses do início da locação até o novo prazo.
alter table locacoes add column if not exists quer_renovar text check (quer_renovar in ('sim','nao'));
alter table locacoes add column if not exists meses_antes int not null default 0;
alter table locacoes add column if not exists valor_antes int;
create table if not exists renovacoes (
  id serial primary key,
  locacao_id int not null references locacoes(id),
  situacao text not null default 'assinar' check (situacao in ('assinar','conferir','ativa','cancelada')),
  desde int not null,
  inicio date not null,
  meses int not null,
  valor_centavos int not null check (valor_centavos > 0),
  multa_centavos int not null,
  contrato_texto text,
  contrato_id text references arquivos(id),
  assinado_id text references arquivos(id),
  dono_assinou boolean not null default false,
  motivo text,
  criado_em timestamptz not null default now()
);
create unique index if not exists uma_renovacao_aberta on renovacoes (locacao_id) where situacao in ('assinar','conferir');
-- O dono já devolveu o que sobrou do caução.
alter table locacoes add column if not exists devolvido_em date;
-- O que foi mandado pelo WhatsApp. Com "erro", a mensagem não saiu e o app tenta de novo.
alter table avisos add column if not exists celular text;
alter table avisos add column if not exists modelo text;
alter table avisos add column if not exists valores jsonb;
alter table avisos add column if not exists erro text;
-- Administrador: quem cuida do app. Usa só o configurador.
alter table usuarios drop constraint if exists usuarios_papel_check;
alter table usuarios add constraint usuarios_papel_check check (papel in ('gestor','inquilino','admin'));
-- Guia de primeiro acesso: vazio = nunca abriu; número = passo em que parou; fim = terminou.
alter table usuarios add column if not exists guia text;
-- Endereço completo: sai no contrato. O anúncio não mostra.
alter table unidades add column if not exists endereco text not null default '';
-- Comprovante que a pessoa manda, se quiser, depois de avisar que pagou.
alter table cobrancas add column if not exists comprovante_id text references arquivos(id) on delete set null;
-- Todas as respostas de um problema. reclamacoes.resposta continua sendo a última.
create table if not exists respostas (
  id serial primary key,
  reclamacao_id int not null references reclamacoes(id) on delete cascade,
  texto text not null,
  criado_em timestamptz default now()
);
-- As que já existiam entram uma vez só, sem data, porque o app não guardava o dia.
insert into respostas (reclamacao_id, texto, criado_em) select r.id, r.resposta, null from reclamacoes r
  where r.resposta <> '' and not exists (select 1 from respostas x where x.reclamacao_id = r.id);
-- Mais fotos da unidade. A principal continua em unidades.foto_id.
create table if not exists fotos_unidade (
  id serial primary key,
  unidade_id int not null references unidades(id) on delete cascade,
  arquivo_id text not null unique references arquivos(id) on delete cascade
);
-- A pessoa avisou o dia em que vai sair. O aluguel só termina quando o gestor encerra.
alter table locacoes add column if not exists aviso_saida_em date;
alter table locacoes add column if not exists saida_em date;
-- Fotos de como a unidade estava na entrada e na saída. Só o gestor e a própria pessoa veem.
create table if not exists fotos_vistoria (
  id serial primary key,
  locacao_id int not null references locacoes(id) on delete cascade,
  momento text not null check (momento in ('entrada','saida')),
  observacao text not null default '',
  arquivo_id text not null unique references arquivos(id) on delete cascade,
  criado_em timestamptz not null default now()
);
-- Dia do mês em que o aluguel vence. Vazio: no mesmo dia em que o aluguel começou. O mês usado não muda.
alter table locacoes add column if not exists dia_vencimento int check (dia_vencimento between 1 and 28);
-- O gestor encerrou um pedido que a pessoa não terminou de enviar. Não é o mesmo que não aprovar.
alter table locacoes add column if not exists pela_metade boolean not null default false;
-- Gastos do dono. Sem unidade: gasto geral, que o app não divide entre as unidades.
create table if not exists gastos (
  id serial primary key,
  unidade_id int references unidades(id),
  data date not null,
  tipo text not null,
  descricao text not null default '',
  valor_centavos int not null check (valor_centavos > 0),
  criado_em timestamptz not null default now()
);
-- Avisos no celular (Web Push). A chave privada fica só aqui: nenhuma rota lê esta tabela inteira, e ela não entra na cópia.
create table if not exists push_chaves (
  id int primary key default 1 check (id = 1),
  publica text not null,
  privada text not null
);
-- Um aparelho por entrada no app. Sair, trocar a senha ou a entrada vencer tira o aparelho junto.
create table if not exists push_inscricoes (
  endpoint text primary key,
  usuario_id int not null references usuarios(id) on delete cascade,
  sessao text not null unique references sessoes(token_hash) on delete cascade,
  p256dh text not null,
  auth text not null
);
