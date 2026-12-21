-- V3.2.3: datas especiais, abertura/bloqueio preservando parâmetros e cadastro conjunto.
-- Migração aditiva. Nenhuma solicitação, atendimento, pagamento ou pacote é alterado.
begin;
alter table public.crm_agenda_datas
 add column data_especial boolean not null default false,
 add column mensagem_especial varchar(400) not null default '';

-- Preserva a campanha de Natal já publicada no período original. Apenas metadados informativos.
update public.crm_agenda_datas set data_especial=true,
 mensagem_especial='Natal no Bolhas & Latidos! Desejamos um Natal cheio de carinho, alegria e patinhas felizes.'
 where data between date '2026-12-18' and date '2026-12-24';

-- Nova consulta, compatível com o contrato anterior usado nas validações de gravação.
create function public.crm_disponibilidade_v323(p_inicio date,p_fim date)
returns table(data date,aberto boolean,disponivel boolean,limite integer,ocupadas bigint,restantes bigint,
 antecedencia smallint,corte time,transporte boolean,status text,mensagem text,origem text,
 data_especial boolean,mensagem_especial text)
language sql volatile security invoker set search_path=pg_catalog,public,pg_temp as $$
 select r.*,coalesce(d.data_especial,false),
  case when d.data_especial then coalesce(nullif(btrim(d.mensagem_especial),''),'Data especial no Bolhas & Latidos!') else '' end::text
 from public.crm_disponibilidade(p_inicio,p_fim) r
 left join public.crm_agenda_datas d on d.data=r.data order by r.data;
$$;
revoke all on function public.crm_disponibilidade_v323(date,date) from public,anon,authenticated;
grant execute on function public.crm_disponibilidade_v323(date,date) to authenticated,service_role;

-- Ações rápidas alteram exclusivamente aberto. Uma exceção nova herda a regra semanal.
create function public.crm_definir_abertura_v323(p_inicio date,p_fim date,p_aberto boolean)
returns integer language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
declare n integer;
begin
 if not exists(select 1 from public.app_admins where user_id=(select auth.uid())) then
  raise exception 'Acesso exclusivo do administrador' using errcode='42501';
 end if;
 if p_inicio is null or p_fim is null or p_aberto is null
  or p_inicio<(clock_timestamp() at time zone 'America/Sao_Paulo')::date
  or p_fim<p_inicio or p_fim>p_inicio+365 then
  raise exception 'Informe um período futuro de até 366 dias.' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(30000);
 insert into public.crm_agenda_datas(data,aberto,limite,antecedencia,corte,transporte,mensagem)
 select d::date,p_aberto,s.limite,coalesce(s.antecedencia,1),s.corte,coalesce(s.transporte,true),coalesce(s.mensagem,'')
 from generate_series(p_inicio::timestamp,p_fim::timestamp,interval '1 day') d
 left join public.crm_agenda_semanal s on s.dia=extract(isodow from d)
 on conflict(data) do update set aberto=excluded.aberto,atualizado_em=now();
 get diagnostics n=row_count;
 return n;
end $$;
revoke all on function public.crm_definir_abertura_v323(date,date,boolean) from public,anon,authenticated;
grant execute on function public.crm_definir_abertura_v323(date,date,boolean) to authenticated;

-- Tutor e primeiro pet são cadastrados em uma única transação.
create function public.crm_cadastrar_tutor_pet_v323(p_tutor jsonb,p_pet jsonb)
returns uuid language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
declare id_tutor uuid; telefone text; autoriza boolean; especie_pet text; raca_pet text;
begin
 if not exists(select 1 from public.app_admins where user_id=(select auth.uid())) then
  raise exception 'Acesso exclusivo do administrador' using errcode='42501';
 end if;
 if jsonb_typeof(p_tutor) is distinct from 'object' or jsonb_typeof(p_pet) is distinct from 'object' then
  raise exception 'Informe os dados do tutor e do pet.' using errcode='22023';
 end if;
 telefone:=nullif(btrim(p_tutor->>'telefone'),'');
 autoriza:=coalesce((p_tutor->>'whatsapp_autorizado')::boolean,false);
 if telefone is not null and telefone !~ '^[1-9][0-9]{9,10}$' or autoriza and telefone is null then
  raise exception 'Informe um telefone com DDD válido.';
 end if;
 especie_pet:=p_pet->>'especie';raca_pet:=p_pet->>'raca';
 if not exists(select 1 from public.catalogo_racas where especie=especie_pet and nome=raca_pet and ativo) then
  raise exception 'Selecione uma raça ativa compatível com a espécie.';
 end if;
 insert into public.crm_tutores(nome,telefone,email,whatsapp_autorizado,consentimento_em,observacao,ativo)
 values(btrim(p_tutor->>'nome'),telefone,nullif(btrim(p_tutor->>'email'),''),autoriza,
  case when autoriza then now() end,nullif(btrim(p_tutor->>'observacao'),''),true)
 returning id into id_tutor;
 insert into public.crm_pets(tutor_id,nome,especie,raca,porte,pelagem,nascimento,observacao,ativo)
 values(id_tutor,btrim(p_pet->>'nome'),especie_pet,raca_pet,p_pet->>'porte',
  nullif(p_pet->>'pelagem',''),nullif(p_pet->>'nascimento','')::date,nullif(btrim(p_pet->>'observacao'),''),true);
 return id_tutor;
end $$;
revoke all on function public.crm_cadastrar_tutor_pet_v323(jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.crm_cadastrar_tutor_pet_v323(jsonb,jsonb) to authenticated;
commit;
