-- V3.1.1 — recusa administrativa passa a ser histórica, sem consumir vaga.
begin;
alter table public.solicitacoes_agendamento
  add column recusado_em timestamptz,
  add column recusado_por uuid;
alter table public.solicitacoes_agendamento
  drop constraint solicitacoes_agendamento_status_check,
  drop constraint solicitacoes_agendamento_check,
  add constraint solicitacoes_agendamento_status_check check(status in ('pendente','aprovado','recusado')),
  add constraint solicitacoes_agendamento_check check(
    (status='pendente' and aprovado_em is null and recusado_em is null and recusado_por is null)
    or (status='aprovado' and aprovado_em is not null and recusado_em is null and recusado_por is null)
    or (status='recusado' and aprovado_em is null and recusado_em is not null and recusado_por is not null)
  );

create or replace function app_private.recusar_agendamento_interno(p_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare v_id uuid; v_dia date; v_admin uuid:=auth.uid();
begin
  if v_admin is null or not exists(select 1 from public.app_admins where user_id=v_admin)
  then raise exception 'Apenas administradores podem recusar agendamentos' using errcode='42501'; end if;
  select data_desejada into v_dia from public.solicitacoes_agendamento where id=p_id and status='pendente';
  if not found then raise exception 'Solicitação não encontrada ou já analisada'; end if;
  -- Serializar com novas solicitações e atualização da disponibilidade.
  perform pg_advisory_xact_lock_shared(30000);
  perform pg_advisory_xact_lock(30001,(v_dia-date '2000-01-01')::integer);
  update public.solicitacoes_agendamento
  set status='recusado',recusado_em=now(),recusado_por=v_admin
  where id=p_id and status='pendente' returning id into v_id;
  if v_id is null then raise exception 'Solicitação não encontrada ou já analisada'; end if;
end $$;

create or replace function public.crm_disponibilidade(p_inicio date,p_fim date)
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
 (select count(*) from public.solicitacoes_agendamento a where a.data_desejada=d.dia and a.status in ('pendente','aprovado')) as ocupadas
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
commit;
