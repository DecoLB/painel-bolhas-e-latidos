-- 23/12/2026: bloqueio definitivo de novas solicitações.
-- Aprovação, recusa e consulta dos pedidos já registrados permanecem disponíveis.
create or replace function app_private.bloquear_agendamento_natal_23()
returns trigger language plpgsql
set search_path to 'pg_catalog', 'pg_temp'
as $function$
begin
  if new.data_desejada = date '2026-12-23' then
    if tg_op = 'UPDATE' then
      if old.data_desejada = new.data_desejada then return new; end if;
    end if;
    raise exception 'Agenda de 23/12/2026 lotada: novas solicitações bloqueadas.'
      using errcode='23514', constraint='agendamento_natal_23_lotado';
  end if;
  return new;
end;
$function$;
create trigger trg_bloquear_agendamento_natal_23
before insert or update of data_desejada on public.solicitacoes_agendamento
for each row execute function app_private.bloquear_agendamento_natal_23();
