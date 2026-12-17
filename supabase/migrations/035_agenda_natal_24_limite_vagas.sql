-- Agenda especial de 24/12/2026: 20 vagas simultaneamente ocupadas; pedidos recusados e excluídos liberam vaga.
-- A restrição única impede ultrapassar 20 mesmo sob concorrência.
alter table public.solicitacoes_agendamento add column vaga_natal_24 smallint;
alter table public.solicitacoes_agendamento add constraint agendamento_vaga_natal_24_check
  check ((data_desejada = date '2026-12-24' and vaga_natal_24 is not null and vaga_natal_24 between 1 and 20)
      or (data_desejada <> date '2026-12-24' and vaga_natal_24 is null));
create unique index agendamento_vaga_natal_24_unique on public.solicitacoes_agendamento(vaga_natal_24)
where vaga_natal_24 is not null;

create or replace function public.validar_data_agendamento()
returns trigger language plpgsql
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_local timestamp := clock_timestamp() at time zone 'America/Sao_Paulo';
  v_hoje date := v_local::date;
  v_vaga smallint;
begin
  if new.data_desejada = date '2026-12-24' then
    if tg_op = 'UPDATE' then
      if old.data_desejada = new.data_desejada then
        new.vaga_natal_24 := old.vaga_natal_24;
        return new;
      end if;
    end if;
    if v_local >= timestamp '2026-12-24 11:00:00' then
      raise exception 'Agenda de 24/12 encerrada às 11h (horário de Brasília).' using errcode='23514', constraint='agendamento_natal_24_encerrado';
    end if;
    if new.data_desejada < v_hoje or new.data_desejada > v_hoje+30 then
      raise exception 'Data de agendamento indisponível.' using errcode='23514';
    end if;
    perform pg_advisory_xact_lock(20261224, 20);
    -- Revalidar após aguardar uma transação concorrente.
    if (clock_timestamp() at time zone 'America/Sao_Paulo') >= timestamp '2026-12-24 11:00:00' then
      raise exception 'Agenda de 24/12 encerrada às 11h (horário de Brasília).' using errcode='23514', constraint='agendamento_natal_24_encerrado';
    end if;
    select s.vaga into v_vaga from generate_series(1,20) as s(vaga)
      where not exists (select 1 from public.solicitacoes_agendamento a where a.vaga_natal_24=s.vaga)
      order by s.vaga limit 1;
    if v_vaga is null then
      raise exception 'As 20 vagas de 24/12 já foram preenchidas.' using errcode='23514', constraint='agendamento_natal_24_lotado';
    end if;
    new.vaga_natal_24 := v_vaga;
  else
    new.vaga_natal_24 := null;
    if new.data_desejada not between date '2026-12-18' and date '2026-12-23' or new.data_desejada < v_hoje+1 or new.data_desejada > v_hoje+30 then
      raise exception 'Edição de Natal: agendamentos somente de 18 a 24/12/2026, a partir de amanhã (24/12 até 11h).';
    end if;
  end if;
  return new;
end;
$function$;

-- A aprovação administrativa pode ocorrer na própria manhã de 24/12.
create or replace function app_private.aprovar_agendamento_interno(p_id uuid)
returns void language plpgsql security definer
set search_path to 'public','pg_temp'
as $function$
declare v_dia date;
declare v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if (select auth.uid()) is null or
     not exists(select 1 from public.app_admins where user_id=(select auth.uid())) then
    raise exception 'Apenas administradores podem aprovar agendamentos' using errcode='42501';
  end if;
  update public.solicitacoes_agendamento
  set status='aprovado',aprovado_em=now()
  where id=p_id and status='pendente' and
    (data_desejada between (v_hoje+1) and (v_hoje+30) or
      (data_desejada=date '2026-12-24' and v_hoje=date '2026-12-24'
       and (clock_timestamp() at time zone 'America/Sao_Paulo') < timestamp '2026-12-24 11:00:00'))
  returning data_desejada into v_dia;
  if v_dia is null then raise exception 'Solicitacao indisponivel ou fora da janela permitida'; end if;
  insert into public.programacao(solicitacao_id,data_programada) values(p_id,v_dia);
end;
$function$;
