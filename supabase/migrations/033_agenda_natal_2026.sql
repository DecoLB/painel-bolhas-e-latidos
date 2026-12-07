CREATE OR REPLACE FUNCTION app_private.validar_dia_util_agendamento() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp' AS $function$
begin
  if extract(isodow from new.data_desejada) = 7 and new.data_desejada <> date '2026-12-20' then
    raise exception 'Agendamentos aos domingos não são permitidos.' using errcode = '23514', constraint = 'agendamento_sem_domingo';
  end if;
  if new.data_desejada = date '2026-12-20' and new.transporte_bolhas is distinct from false then
    raise exception 'Em 20/12/2026 não haverá transporte da loja.' using errcode = '23514';
  end if;
  return new;
end;
$function$;
CREATE OR REPLACE FUNCTION public.validar_data_agendamento() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public', 'pg_temp' AS $function$
declare v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if NEW.data_desejada not between date '2026-12-18' and date '2026-12-23' or NEW.data_desejada < v_hoje+1 or NEW.data_desejada > v_hoje+30 then
    raise exception 'Edição de Natal: agendamentos somente de 18 a 23/12/2026, a partir de amanhã.';
  end if;
  return NEW;
end;
$function$;
DROP TRIGGER trg_agendamento_sem_domingo ON public.solicitacoes_agendamento;
CREATE TRIGGER trg_agendamento_sem_domingo BEFORE INSERT OR UPDATE OF data_desejada, transporte_bolhas ON public.solicitacoes_agendamento FOR EACH ROW EXECUTE FUNCTION app_private.validar_dia_util_agendamento();
