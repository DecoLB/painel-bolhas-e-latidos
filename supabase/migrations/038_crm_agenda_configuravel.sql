-- V3.0 — migração aditiva; implantação controlada após testes transacionais.
-- A agenda começa fechada fora das datas já autorizadas em dezembro de 2026.
begin;
create table public.crm_agenda_semanal (
 dia smallint primary key check(dia between 1 and 7),
 aberto boolean not null default false,
 limite integer check(limite between 1 and 10000),
 antecedencia smallint not null default 1 check(antecedencia between 0 and 30),
 corte time,
 transporte boolean not null default true,
 mensagem varchar(400) not null default '',
 atualizado_em timestamptz not null default now()
);
create table public.crm_agenda_datas (
 data date primary key,
 aberto boolean not null default false,
 limite integer check(limite between 1 and 10000),
 antecedencia smallint not null default 1 check(antecedencia between 0 and 30),
 corte time,
 transporte boolean not null default true,
 mensagem varchar(400) not null default '',
 atualizado_em timestamptz not null default now()
);
insert into public.crm_agenda_semanal(dia) select generate_series(1,7);
insert into public.crm_agenda_datas(data,aberto,limite,antecedencia,corte,transporte)
select d::date,true,case when d::date='2026-12-24' then 20 end,
 case when d::date='2026-12-24' then 0 else 1 end,
 case when d::date='2026-12-24' then time '11:00' end,d::date<>'2026-12-20'
from generate_series(date '2026-12-18',date '2026-12-24',interval '1 day') d;

-- Cadastros de CRM: dados de clientes não são públicos e não são importados
-- automaticamente de pedidos sem confirmação humana. Retenção operacional não muda.
create table public.crm_tutores(
 id uuid primary key default gen_random_uuid(),
 nome varchar(120) not null check(length(btrim(nome))>=2),
 telefone varchar(11) check(telefone ~ '^[1-9][0-9]{9,10}$'),
 email varchar(254),
 whatsapp_autorizado boolean not null default false,
 consentimento_em timestamptz,
 observacao varchar(500),
 ativo boolean not null default true,
 criado_em timestamptz not null default now(),
 check(not whatsapp_autorizado or (telefone is not null and consentimento_em is not null))
);
create unique index crm_tutor_identidade on public.crm_tutores(lower(btrim(nome)),telefone) where telefone is not null;
create table public.crm_pets(
 id uuid primary key default gen_random_uuid(),
 tutor_id uuid not null references public.crm_tutores(id) on delete restrict,
 nome varchar(120) not null check(length(btrim(nome))>=2),
 especie varchar(10) not null check(especie in ('cachorro','gato')),
 raca varchar(100) not null,
 porte text not null check(porte in ('pequeno','medio','grande')),
 pelagem text check(pelagem in ('curto','medio','longo')),
 nascimento date,
 observacao varchar(500),
 ativo boolean not null default true,
 criado_em timestamptz not null default now(),
 foreign key(especie,raca) references public.catalogo_racas(especie,nome)
);
create index crm_pets_tutor on public.crm_pets(tutor_id);
create table public.crm_produtos(
 id uuid primary key default gen_random_uuid(),
 nome varchar(120) not null check(length(btrim(nome))>=2),
 categoria varchar(80) not null,
 tipo text not null check(tipo in ('revenda','consumo')),
 codigo varchar(50),
 preco_centavos integer not null default 0 check(preco_centavos between 0 and 100000000),
 custo_centavos integer check(custo_centavos between 0 and 100000000),
 ativo boolean not null default true,
 criado_em timestamptz not null default now()
);
create unique index crm_produtos_nome on public.crm_produtos(lower(nome),lower(categoria));
create table public.crm_modelos_pacotes(
 id uuid primary key default gen_random_uuid(),
 nome varchar(120) not null check(length(btrim(nome))>=2),
 servico_id uuid not null references public.servicos(id) on delete restrict,
 sessoes smallint not null check(sessoes between 1 and 365),
 validade_dias smallint not null check(validade_dias between 1 and 3650),
 preco_centavos integer not null check(preco_centavos between 0 and 100000000),
 ativo boolean not null default true,
 criado_em timestamptz not null default now()
);
create unique index crm_pacotes_nome on public.crm_modelos_pacotes(lower(nome));
alter table public.profissionais add column crm_funcao varchar(100), add column crm_especialidades varchar(300);
alter table public.servicos add column crm_descricao varchar(500), add column crm_duracao_min smallint check(crm_duracao_min between 1 and 1440);
alter table public.catalogo_racas add column ativo boolean not null default true;
-- Vínculo opcional e manual: a purga já existente continua aplicável ao pedido/atendimento.
alter table public.solicitacoes_agendamento add column crm_pet_id uuid references public.crm_pets(id) on delete restrict;
alter table public.atendimentos add column crm_pet_id uuid references public.crm_pets(id) on delete restrict;
create index crm_solicitacao_pet on public.solicitacoes_agendamento(crm_pet_id);
create index crm_atendimento_pet on public.atendimentos(crm_pet_id);

create table public.crm_auditoria(
 id bigint generated always as identity primary key,
 tabela text not null,
 evento text not null,
 registrado_em timestamptz not null default now(),
 administrador_id uuid,
 anterior jsonb, posterior jsonb
);
-- Auditoria de configuração/comercial sem copiar dados pessoais de tutores ou pets.
create function app_private.crm_auditar_config() returns trigger
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 insert into public.crm_auditoria(tabela,evento,administrador_id,anterior,posterior)
 values(tg_table_name,tg_op,auth.uid(),case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end,
 case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end);
 if tg_op='DELETE' then return old; end if; return new;
end;
$$;
revoke all on function app_private.crm_auditar_config() from public,anon,authenticated;
do $$
declare t text;
begin
 foreach t in array array['crm_agenda_semanal','crm_agenda_datas','crm_produtos','crm_modelos_pacotes','crm_tutores','crm_pets','crm_auditoria'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
  execute format('grant select,insert,update,delete on public.%I to service_role',t);
  execute format('create policy crm_admin_leitura on public.%I for select to authenticated using (exists(select 1 from public.app_admins where user_id=(select auth.uid())))',t);
  if t<>'crm_auditoria' then
   execute format('grant insert,update on public.%I to authenticated',t);
   execute format('create policy crm_admin_insercao on public.%I for insert to authenticated with check (exists(select 1 from public.app_admins where user_id=(select auth.uid())))',t);
   execute format('create policy crm_admin_edicao on public.%I for update to authenticated using (exists(select 1 from public.app_admins where user_id=(select auth.uid()))) with check (exists(select 1 from public.app_admins where user_id=(select auth.uid())))',t);
  end if;
 end loop;
 -- A auditoria é append-only para clientes da API.
 foreach t in array array['crm_agenda_semanal','crm_agenda_datas','crm_produtos','crm_modelos_pacotes','servicos','profissionais','catalogo_racas','catalogo_adicionais','precos_servicos','precos_servicos_grupos','precos_adicionais','precos_adicionais_grupos','precos_manejo_grupos','grupos_precificacao','racas_grupos_precificacao','catalogo_veterinario'] loop
  execute format('create trigger crm_auditar after insert or update or delete on public.%I for each row execute function app_private.crm_auditar_config()',t);
 end loop;
end $$;
grant delete on public.crm_agenda_datas to authenticated;
create policy crm_admin_excecao_delete on public.crm_agenda_datas for delete to authenticated
 using(exists(select 1 from public.app_admins where user_id=(select auth.uid())));
grant usage,select on sequence public.crm_auditoria_id_seq to service_role;
grant insert,update on public.catalogo_racas to authenticated;
create policy crm_admin_raca_insert on public.catalogo_racas for insert to authenticated with check(exists(select 1 from public.app_admins where user_id=(select auth.uid())));
create policy crm_admin_raca_update on public.catalogo_racas for update to authenticated using(exists(select 1 from public.app_admins where user_id=(select auth.uid()))) with check(exists(select 1 from public.app_admins where user_id=(select auth.uid())));

-- Alterar configuração e receber pedidos não podem se intercalar sem revalidação.
create function app_private.crm_travar_config_agenda() returns trigger
language plpgsql set search_path=pg_catalog,pg_temp as $$
begin perform pg_advisory_xact_lock(30000); return null; end $$;
revoke all on function app_private.crm_travar_config_agenda() from public,anon,authenticated;
create trigger crm_travar_config before insert or update or delete on public.crm_agenda_datas
for each statement execute function app_private.crm_travar_config_agenda();
create trigger crm_travar_config before insert or update or delete on public.crm_agenda_semanal
for each statement execute function app_private.crm_travar_config_agenda();

-- Disponibilidade centralizada (somente admin/service role, Edge devolve agregados).
create function public.crm_disponibilidade(p_inicio date,p_fim date)
returns table(data date,aberto boolean,disponivel boolean,limite integer,ocupadas bigint,restantes bigint,
 antecedencia smallint,corte time,transporte boolean,status text,mensagem text,origem text)
language sql volatile security invoker set search_path=pg_catalog,public,pg_temp as $$
with dias as (
 select d::date as dia from generate_series(p_inicio::timestamp,least(p_fim,p_inicio+30)::timestamp,interval '1 day') d
), regras as (
 select d.dia,case when e.data is null then coalesce(s.aberto,false) else e.aberto end as aberto,
 case when e.data is null then s.limite else e.limite end as limite,
 coalesce(e.antecedencia,s.antecedencia,1::smallint) as antecedencia,
 case when e.data is null then s.corte else e.corte end as corte,
 coalesce(e.transporte,s.transporte,true) as transporte,
 coalesce(e.mensagem,s.mensagem,'') as mensagem,
 case when e.data is null then 'semanal' else 'excecao' end as origem,
 (select count(*) from public.solicitacoes_agendamento a where a.data_desejada=d.dia) as ocupadas
 from dias d left join public.crm_agenda_datas e on e.data=d.dia
 left join public.crm_agenda_semanal s on s.dia=extract(isodow from d.dia)
), estados as (
 select r.*,case when not r.aberto then 'fechado'
 when r.dia < ((clock_timestamp() at time zone 'America/Sao_Paulo')::date+r.antecedencia)
 or r.dia > ((clock_timestamp() at time zone 'America/Sao_Paulo')::date+30) then 'fora_janela'
 when r.corte is not null and (clock_timestamp() at time zone 'America/Sao_Paulo')>=r.dia+r.corte then 'encerrado'
 when r.limite is not null and r.ocupadas>=r.limite then 'lotado' else 'disponivel' end as situacao
 from regras r
)
select dia,aberto,situacao='disponivel',limite,ocupadas,
 case when limite is null then null else greatest(0,limite-ocupadas) end,antecedencia,corte,transporte,situacao,
 case when situacao='disponivel' then '' when mensagem<>'' then mensagem
 when situacao='lotado' then 'Desculpe, neste dia não temos mais vagas disponíveis. Entre em contato conosco ou escolha outra data.'
 when situacao='encerrado' then 'Desculpe, o horário limite para solicitar agendamento nesta data foi encerrado.'
 else 'Desculpe, esta data não está disponível para agendamento. Entre em contato conosco ou escolha outra data.' end::text,origem from estados
 where (current_user='service_role' or exists(select 1 from public.app_admins where user_id=(select auth.uid())))
 order by dia;
$$;
revoke all on function public.crm_disponibilidade(date,date) from public,anon,authenticated;
grant execute on function public.crm_disponibilidade(date,date) to authenticated,service_role;

-- Slots generalizados, preservação integral dos pedidos existentes.
alter table public.solicitacoes_agendamento add column crm_vaga integer;
with numeradas as (select id,row_number() over(partition by data_desejada order by criado_em,id)::integer as n from public.solicitacoes_agendamento)
update public.solicitacoes_agendamento a set crm_vaga=n.n from numeradas n where a.id=n.id;
alter table public.solicitacoes_agendamento alter column crm_vaga set not null;
alter table public.solicitacoes_agendamento add constraint crm_vaga_positiva check(crm_vaga>0);
create unique index crm_vaga_por_data on public.solicitacoes_agendamento(data_desejada,crm_vaga);
alter table public.solicitacoes_agendamento drop constraint agendamento_vaga_natal_24_check;
drop index public.agendamento_vaga_natal_24_unique;
-- A coluna histórica vaga_natal_24 fica preservada; não é mais usada como trava.
drop trigger trg_agendamento_sem_domingo on public.solicitacoes_agendamento;
drop trigger validar_janela_agendamento on public.solicitacoes_agendamento;
create or replace function public.validar_data_agendamento()
returns trigger language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
declare r record; v integer;
begin
 if tg_op='UPDATE' and new.data_desejada=old.data_desejada then
  new.crm_vaga:=old.crm_vaga;
  if new.transporte_bolhas is not distinct from old.transporte_bolhas then return new; end if;
 end if;
 perform pg_advisory_xact_lock_shared(30000);
 perform pg_advisory_xact_lock(30001,(new.data_desejada-date '2000-01-01')::integer);
 select * into r from public.crm_disponibilidade(new.data_desejada,new.data_desejada);
 if not found or (not r.disponivel and not (tg_op='UPDATE' and new.data_desejada=old.data_desejada)) then
  raise exception '%',coalesce(r.mensagem,'Data indisponível.') using errcode='23514',constraint='crm_agenda_indisponivel';
 end if;
 if new.transporte_bolhas and not r.transporte then
  raise exception 'Não haverá transporte da loja nesta data.' using errcode='23514',constraint='crm_agenda_transporte';
 end if;
 if tg_op='UPDATE' and new.data_desejada=old.data_desejada then return new; end if;
 select coalesce(max(crm_vaga),0)+1 into v from public.solicitacoes_agendamento where data_desejada=new.data_desejada;
 new.crm_vaga:=v;new.vaga_natal_24:=null;
 return new;
end $$;
create trigger validar_janela_agendamento before insert or update of data_desejada,transporte_bolhas
on public.solicitacoes_agendamento for each row execute function public.validar_data_agendamento();
-- Aprovar pedido existente independe de liberação posterior da agenda pública.
create or replace function app_private.aprovar_agendamento_interno(p_id uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare v_dia date;
begin
 if auth.uid() is null or not exists(select 1 from public.app_admins where user_id=auth.uid()) then
  raise exception 'Apenas administradores podem aprovar agendamentos' using errcode='42501';
 end if;
 update public.solicitacoes_agendamento set status='aprovado',aprovado_em=now()
 where id=p_id and status='pendente' and data_desejada >= (now() at time zone 'America/Sao_Paulo')::date
 returning data_desejada into v_dia;
 if v_dia is null then raise exception 'Solicitação indisponível ou com data passada'; end if;
 insert into public.programacao(solicitacao_id,data_programada) values(p_id,v_dia);
end $$;
-- A operação não recebe acesso ao cadastro do tutor; vínculo feito por admin.
create function public.crm_vincular_pet(p_solicitacao uuid,p_pet uuid)
returns void language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
begin
 if not exists(select 1 from public.app_admins where user_id=auth.uid()) then raise exception 'Acesso negado'; end if;
 -- mantido por RPC privada abaixo; chamada invoker não tem UPDATE direto no pedido.
 perform app_private.crm_vincular_pet_interno(p_solicitacao,p_pet);
end $$;
create function app_private.crm_vincular_pet_interno(p_solicitacao uuid,p_pet uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 if not exists(select 1 from public.app_admins where user_id=auth.uid()) then raise exception 'Acesso negado' using errcode='42501'; end if;
 if not exists(select 1 from public.crm_pets where id=p_pet and ativo) then raise exception 'Pet indisponível'; end if;
 update public.solicitacoes_agendamento set crm_pet_id=p_pet where id=p_solicitacao;
 if not found then raise exception 'Solicitação não localizada'; end if;
 update public.atendimentos set crm_pet_id=p_pet where agendamento_id=p_solicitacao;
end $$;
revoke all on function app_private.crm_vincular_pet_interno(uuid,uuid) from public,anon,authenticated;
grant execute on function app_private.crm_vincular_pet_interno(uuid,uuid) to authenticated;
revoke all on function public.crm_vincular_pet(uuid,uuid) from public,anon,authenticated;
grant execute on function public.crm_vincular_pet(uuid,uuid) to authenticated;
create function app_private.crm_herdar_pet() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 if new.agendamento_id is not null then
  select crm_pet_id into new.crm_pet_id from public.solicitacoes_agendamento where id=new.agendamento_id;
 elsif not exists(select 1 from public.app_admins where user_id=auth.uid()) then
  new.crm_pet_id:=null;
 end if;
 return new;
end $$;
revoke all on function app_private.crm_herdar_pet() from public,anon,authenticated;
create trigger crm_herdar_pet before insert on public.atendimentos for each row execute function app_private.crm_herdar_pet();
commit;
