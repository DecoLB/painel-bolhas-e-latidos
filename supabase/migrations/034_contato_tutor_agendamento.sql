alter table public.solicitacoes_agendamento
  add column telefone_tutor varchar(11),
  add column whatsapp_autorizado boolean,
  add constraint solicitacao_contato_valido check (
    (telefone_tutor is null and whatsapp_autorizado is null)
    or (telefone_tutor is not null and telefone_tutor ~ '^[1-9][0-9]{9,10}$' and whatsapp_autorizado is not null)
  );
comment on column public.solicitacoes_agendamento.telefone_tutor is 'Telefone nacional com DDD, apenas dígitos. Nulo somente para solicitações anteriores ao requisito.';
comment on column public.solicitacoes_agendamento.whatsapp_autorizado is 'Tutor confirma que o número é WhatsApp e autoriza contato sobre a solicitação. Nulo em registros anteriores.';
create function app_private.validar_contato_agendamento() returns trigger language plpgsql set search_path to 'pg_catalog', 'pg_temp' as $$
begin
  if new.telefone_tutor is null or new.telefone_tutor !~ '^[1-9][0-9]{9,10}$' or new.whatsapp_autorizado is null then
    raise exception 'Informe telefone válido com DDD e a preferência de WhatsApp.' using errcode='23514';
  end if;
  return new;
end;
$$;
create trigger trg_contato_agendamento before insert on public.solicitacoes_agendamento for each row execute function app_private.validar_contato_agendamento();
