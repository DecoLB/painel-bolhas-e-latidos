-- V3.1 Gestão de pacotes. Sem alteração de contratos/pedidos anteriores.
begin;
alter table public.crm_modelos_pacotes add column transporte boolean not null default false;
create table public.crm_contratos_pacotes(
 id uuid primary key default gen_random_uuid(), pet_id uuid not null references public.crm_pets(id) on delete restrict,
 modelo_id uuid references public.crm_modelos_pacotes(id) on delete restrict, nome varchar(120) not null check(length(btrim(nome))>=2),
 servico_id uuid not null references public.servicos(id) on delete restrict,
 sessoes smallint not null check(sessoes between 1 and 365), validade_dias smallint not null default 30 check(validade_dias between 1 and 3650),
 preco_centavos integer not null check(preco_centavos between 0 and 100000000), transporte boolean not null default false,
 dia_vencimento smallint not null check(dia_vencimento in (5,10,15,20,25,30)),
 recorrente boolean not null default true, ativo boolean not null default true,
 criado_em timestamptz not null default now(), criado_por uuid
);
create unique index crm_contrato_ativo_pet_servico on public.crm_contratos_pacotes(pet_id,servico_id) where ativo;
create index crm_contrato_pet on public.crm_contratos_pacotes(pet_id);
create table public.crm_ciclos_pacotes(
 id uuid primary key default gen_random_uuid(), contrato_id uuid not null references public.crm_contratos_pacotes(id) on delete restrict,
 inicio date not null, fim date not null check(fim>=inicio), vencimento date not null,
 pacote_nome varchar(120) not null, servico_id uuid not null references public.servicos(id) on delete restrict,
 sessoes smallint not null check(sessoes between 1 and 365), preco_centavos integer not null check(preco_centavos>=0),
 transporte boolean not null, pagamento_conferido_em timestamptz, pagamento_conferido_por uuid,
 pagamento_referencia varchar(200), criado_em timestamptz not null default now(), criado_por uuid,
 unique(contrato_id,inicio)
);
create index crm_ciclo_periodo on public.crm_ciclos_pacotes(inicio,fim);
create index crm_ciclo_vencimento on public.crm_ciclos_pacotes(vencimento);
-- Identificadores operacionais deliberadamente sem FK: retenção de 7 dias não destrói a trilha de consumo.
create table public.crm_usos_pacotes(
 id uuid primary key default gen_random_uuid(), ciclo_id uuid not null references public.crm_ciclos_pacotes(id) on delete restrict,
 agendamento_id uuid unique, atendimento_id uuid unique, data_servico date not null,
 status text not null check(status in ('reservado','consumido','liberado','estornado')),
 adicionais jsonb not null default '[]'::jsonb check(jsonb_typeof(adicionais)='array'),
 transporte boolean, motivo varchar(250), criado_em timestamptz not null default now(),
 atualizado_em timestamptz not null default now(), autor uuid,
 check(agendamento_id is not null or atendimento_id is not null),
 check(status<>'reservado' or (agendamento_id is not null and atendimento_id is null)),
 check(status<>'consumido' or atendimento_id is not null)
);
create index crm_usos_ciclo_status on public.crm_usos_pacotes(ciclo_id,status);
create index crm_usos_data on public.crm_usos_pacotes(data_servico);
create table public.crm_ajustes_cobranca(
 id uuid primary key default gen_random_uuid(), ciclo_id uuid not null references public.crm_ciclos_pacotes(id) on delete restrict,
 valor_centavos integer not null check(valor_centavos<>0 and valor_centavos between -100000000 and 100000000),
 descricao varchar(250) not null check(length(btrim(descricao))>=3),
 criado_em timestamptz not null default now(), autor uuid
);
create index crm_ajustes_ciclo on public.crm_ajustes_cobranca(ciclo_id);
alter table public.atendimentos add column crm_ciclo_pacote_id uuid references public.crm_ciclos_pacotes(id) on delete restrict;
alter table public.solicitacoes_agendamento add column crm_ciclo_pacote_id uuid references public.crm_ciclos_pacotes(id) on delete restrict;
-- Registro persistente dos serviços de cada pet CRM, inclusive avulsos vinculados.
create table public.crm_servicos_cliente(
 id uuid primary key default gen_random_uuid(), pet_id uuid not null references public.crm_pets(id) on delete restrict,
 atendimento_id uuid not null unique, data_servico date not null, servico_id uuid not null references public.servicos(id) on delete restrict,
 servico_nome text not null, ciclo_id uuid references public.crm_ciclos_pacotes(id) on delete restrict,
 adicionais jsonb not null default '[]'::jsonb, transporte boolean, criado_em timestamptz default now()
);
create index crm_servicos_cliente_pet_data on public.crm_servicos_cliente(pet_id,data_servico);
-- Todos os registros financeiros e de CRM continuam restritos ao admin; operador acessa apenas RPC de consulta estreita.
do $$ declare t text; begin
 foreach t in array array['crm_contratos_pacotes','crm_ciclos_pacotes','crm_usos_pacotes','crm_ajustes_cobranca','crm_servicos_cliente'] loop
  execute format('alter table public.%I enable row level security',t);
  execute format('revoke all on public.%I from public,anon,authenticated',t);
  execute format('grant select on public.%I to authenticated',t);
  execute format('grant select,insert,update,delete on public.%I to service_role',t);
  execute format('create policy crm_admin_leitura on public.%I for select to authenticated using (exists(select 1 from public.app_admins where user_id=(select auth.uid())))',t);
  -- Sem escrita direta de API: somente funções privadas protegidas.
 end loop;
 foreach t in array array['crm_contratos_pacotes','crm_ciclos_pacotes','crm_usos_pacotes','crm_ajustes_cobranca'] loop
  execute format('create trigger crm_auditar after insert or update or delete on public.%I for each row execute function app_private.crm_auditar_config()',t);
 end loop;
end $$;

create function app_private.p31_perfil(p_admin boolean) returns void language plpgsql security invoker set search_path=pg_catalog,public,pg_temp as $$
begin
 if auth.uid() is null or not (exists(select 1 from public.app_admins where user_id=auth.uid()) or
 (not p_admin and exists(select 1 from public.app_operadores where user_id=auth.uid()))) then
  raise exception 'Perfil não autorizado' using errcode='42501';
 end if;
end $$;
create function app_private.p31_extras(ids uuid[]) returns jsonb language sql stable set search_path=pg_catalog,public,pg_temp as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'nome',a.nome) order by a.nome),'[]'::jsonb)
 from public.catalogo_adicionais a where a.id=any(coalesce(ids,'{}'::uuid[]))
$$;
create function app_private.p31_vencimento(p_inicio date,p_dia integer) returns date language sql immutable set search_path=pg_catalog,pg_temp as $$
 select case when (date_trunc('month',p_inicio::timestamp)::date+
  (least(p_dia,extract(day from (date_trunc('month',p_inicio::timestamp)+interval '1 month - 1 day'))::integer)-1))>=p_inicio
 then date_trunc('month',p_inicio::timestamp)::date+(least(p_dia,extract(day from (date_trunc('month',p_inicio::timestamp)+interval '1 month - 1 day'))::integer)-1)
 else (date_trunc('month',p_inicio::timestamp)+interval '1 month')::date+
 (least(p_dia,extract(day from (date_trunc('month',p_inicio::timestamp)+interval '2 months - 1 day'))::integer)-1) end
$$;
create function app_private.p31_gerar_ciclo(p_contrato uuid,p_inicio date,p_vencimento date default null)
returns uuid language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare c public.crm_contratos_pacotes%rowtype; v uuid; v_fim date;
begin
 perform app_private.p31_perfil(true);
 select * into c from public.crm_contratos_pacotes where id=p_contrato for update;
 if not found or not c.ativo then raise exception 'Contrato inativo ou não localizado';end if;
 if p_inicio is null then raise exception 'Selecione o início do ciclo';end if;
 v_fim:=p_inicio+c.validade_dias-1;
 if exists(select 1 from public.crm_ciclos_pacotes x where x.contrato_id=c.id and x.inicio<=v_fim and x.fim>=p_inicio) then raise exception 'Ciclo sobreposto ao ciclo anterior';end if;
 insert into public.crm_ciclos_pacotes(contrato_id,inicio,fim,vencimento,pacote_nome,servico_id,sessoes,preco_centavos,transporte,criado_por)
 values(c.id,p_inicio,v_fim,coalesce(p_vencimento,app_private.p31_vencimento(p_inicio,c.dia_vencimento)),c.nome,c.servico_id,c.sessoes,c.preco_centavos,c.transporte,auth.uid()) returning id into v;
 return v;
end $$;
create function app_private.p31_criar_contrato(p_pet uuid,p_modelo uuid,p_valor integer,p_sessoes integer,p_validade integer,p_transporte boolean,p_dia integer,p_inicio date,p_vencimento date,p_recorrente boolean)
returns uuid language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare m public.crm_modelos_pacotes%rowtype; c uuid;
begin
 perform app_private.p31_perfil(true);
 select * into m from public.crm_modelos_pacotes where id=p_modelo and ativo;
 if not found then raise exception 'Modelo indisponível';end if;
 if not exists(select 1 from public.crm_pets p join public.crm_tutores t on t.id=p.tutor_id where p.id=p_pet and p.ativo and t.ativo) then raise exception 'Pet/tutor indisponível';end if;
 if not exists(select 1 from public.servicos where id=m.servico_id and ativo) then raise exception 'Serviço indisponível';end if;
 insert into public.crm_contratos_pacotes(pet_id,modelo_id,nome,servico_id,sessoes,validade_dias,preco_centavos,transporte,dia_vencimento,recorrente,criado_por)
 values(p_pet,m.id,m.nome,m.servico_id,coalesce(p_sessoes,m.sessoes),coalesce(p_validade,m.validade_dias),coalesce(p_valor,m.preco_centavos),coalesce(p_transporte,m.transporte),p_dia,coalesce(p_recorrente,true),auth.uid()) returning id into c;
 perform app_private.p31_gerar_ciclo(c,p_inicio,p_vencimento);
 return c;
end $$;
create function app_private.p31_importar(p_linhas jsonb) returns integer language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare r jsonb; n integer:=0;
begin
 perform app_private.p31_perfil(true);
 if jsonb_typeof(p_linhas)<>'array' or jsonb_array_length(p_linhas) not between 1 and 500 then raise exception 'Importe 1 a 500 linhas';end if;
 for r in select * from jsonb_array_elements(p_linhas) loop
  n:=n+1;
  begin
   perform app_private.p31_criar_contrato((r->>'pet_id')::uuid,(r->>'modelo_id')::uuid,(r->>'valor_centavos')::int,(r->>'sessoes')::int,(r->>'validade')::int,(r->>'transporte')::bool,(r->>'dia')::int,(r->>'inicio')::date,nullif(r->>'vencimento','')::date,true);
  exception when others then raise exception 'Linha %: %',n,sqlerrm;end;
 end loop;return n;
end $$;
create function app_private.p31_editar_contrato(p_id uuid,p_valor integer,p_sessoes integer,p_validade integer,p_transporte boolean,p_dia integer,p_recorrente boolean,p_ativo boolean)
returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 perform app_private.p31_perfil(true);
 update public.crm_contratos_pacotes set preco_centavos=p_valor,sessoes=p_sessoes,validade_dias=p_validade,transporte=p_transporte,dia_vencimento=p_dia,recorrente=p_recorrente,ativo=p_ativo where id=p_id;
 if not found then raise exception 'Contrato não localizado';end if;
 -- ciclos emitidos mantêm os valores e quantidades originalmente contratados.
end $$;
create function app_private.p31_renovar_lote(p_ate date) returns integer language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare r record; n integer:=0;
begin
 perform app_private.p31_perfil(true);
 if p_ate is null or p_ate>(now() at time zone 'America/Sao_Paulo')::date+31 then raise exception 'Limite de renovação: até 31 dias';end if;
 for r in select c.id,max(x.fim)+1 as proximo from public.crm_contratos_pacotes c join public.crm_ciclos_pacotes x on x.contrato_id=c.id where c.ativo and c.recorrente group by c.id having max(x.fim)+1<=p_ate order by c.id loop
  perform app_private.p31_gerar_ciclo(r.id,r.proximo,null);n:=n+1;
 end loop;return n;
end $$;
create function app_private.p31_ajuste(p_ciclo uuid,p_valor integer,p_descricao text) returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare c public.crm_ciclos_pacotes%rowtype; total bigint;
begin
 perform app_private.p31_perfil(true);
 select * into c from public.crm_ciclos_pacotes where id=p_ciclo for update;
 if not found then raise exception 'Ciclo não localizado';end if;
 if c.pagamento_conferido_em is not null then raise exception 'Reabra a conferência antes de ajustar';end if;
 select c.preco_centavos+coalesce(sum(valor_centavos),0)+p_valor into total from public.crm_ajustes_cobranca where ciclo_id=c.id;
 if total<0 then raise exception 'A cobrança não pode ficar negativa';end if;
 insert into public.crm_ajustes_cobranca(ciclo_id,valor_centavos,descricao,autor) values(c.id,p_valor,btrim(p_descricao),auth.uid());
end $$;
create function app_private.p31_conferir(p_ciclo uuid,p_conferido boolean,p_ref text) returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 perform app_private.p31_perfil(true);
 if length(btrim(coalesce(p_ref,'')))<3 then raise exception 'Informe a referência/justificativa do SimplesVet';end if;
 update public.crm_ciclos_pacotes set pagamento_conferido_em=case when p_conferido then now() end,
 pagamento_conferido_por=auth.uid(),pagamento_referencia=left(btrim(p_ref),200) where id=p_ciclo;
 if not found then raise exception 'Ciclo não localizado';end if;
end $$;
-- Busca operacional exata: retorna somente identidade, cobertura e saldo, sem valores/telefone.
create function app_private.p31_opcoes(p_tutor text,p_pet text,p_servico uuid,p_data date,p_solicitacao uuid default null)
returns table(pet_id uuid,tutor_nome text,pet_nome text,ciclo_id uuid,pacote text,disponivel integer,reservado boolean,transporte boolean,inicio date,fim date)
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare s public.solicitacoes_agendamento%rowtype;
begin
 perform app_private.p31_perfil(false);
 if p_solicitacao is not null then
  select * into s from public.solicitacoes_agendamento where id=p_solicitacao;
  if not found then raise exception 'Solicitação não localizada';end if;
  p_tutor:=s.tutor_nome;p_pet:=s.pet_nome;p_servico:=s.servico_id;p_data:=s.data_desejada;
 end if;
 if length(btrim(coalesce(p_tutor,'')))<2 or length(btrim(coalesce(p_pet,'')))<2 then return;end if;
 return query
 select pet.id,t.nome::text,pet.nome::text,x.id,x.pacote_nome::text,
  case when x.id is null then null else greatest(0,x.sessoes-(select count(*) from public.crm_usos_pacotes u where u.ciclo_id=x.id and u.status in ('reservado','consumido')))::integer end,
  exists(select 1 from public.crm_usos_pacotes u where u.ciclo_id=x.id and u.agendamento_id=p_solicitacao and u.status='reservado'),
  x.transporte,x.inicio,x.fim
 from public.crm_pets pet join public.crm_tutores t on t.id=pet.tutor_id
 left join lateral (select cy.* from public.crm_ciclos_pacotes cy join public.crm_contratos_pacotes c on c.id=cy.contrato_id where c.pet_id=pet.id and cy.servico_id=p_servico and p_data between cy.inicio and cy.fim and (c.ativo or exists(select 1 from public.crm_usos_pacotes u where u.ciclo_id=cy.id and u.agendamento_id=p_solicitacao and u.status='reservado')) order by cy.inicio desc) x on true
 where pet.ativo and t.ativo and (pet.id=s.crm_pet_id or (s.crm_pet_id is null and lower(btrim(t.nome))=lower(btrim(p_tutor)) and lower(btrim(pet.nome))=lower(btrim(p_pet))))
 order by pet.nome,x.inicio desc nulls last limit 50;
end $$;
-- Reserva/baixa serializada no ciclo e validada no servidor.
create function app_private.p31_validar_ciclo(p_ciclo uuid,p_pet uuid,p_servico uuid,p_data date,p_nova boolean) returns void
language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare x public.crm_ciclos_pacotes%rowtype; c public.crm_contratos_pacotes%rowtype; n integer;
begin
 select * into x from public.crm_ciclos_pacotes where id=p_ciclo for update;
 if not found then raise exception 'Ciclo não localizado';end if;
 select * into c from public.crm_contratos_pacotes where id=x.contrato_id;
 if c.pet_id<>p_pet or x.servico_id<>p_servico or p_data not between x.inicio and x.fim then raise exception 'Pacote incompatível com pet, serviço ou data';end if;
 if p_nova then
  if not c.ativo then raise exception 'Contrato inativo';end if;
  if not exists(select 1 from public.crm_pets p join public.crm_tutores t on t.id=p.tutor_id where p.id=p_pet and p.ativo and t.ativo) then raise exception 'Pet/tutor indisponível';end if;
  select count(*) into n from public.crm_usos_pacotes where ciclo_id=x.id and status in ('reservado','consumido');
  if n>=x.sessoes then raise exception 'Saldo insuficiente para este serviço';end if;
 end if;
end $$;
create function app_private.p31_reservar(p_solicitacao uuid,p_pet uuid,p_ciclo uuid) returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare s public.solicitacoes_agendamento%rowtype;
begin
 select * into s from public.solicitacoes_agendamento where id=p_solicitacao for update;
 if not found or s.status not in ('pendente','aprovado') then raise exception 'Agendamento não localizado';end if;
 if p_pet is null or not exists(select 1 from public.crm_pets pet join public.crm_tutores t on t.id=pet.tutor_id where pet.id=p_pet and pet.ativo and t.ativo and (s.crm_pet_id=pet.id or (s.crm_pet_id is null and lower(btrim(pet.nome))=lower(btrim(s.pet_nome)) and lower(btrim(t.nome))=lower(btrim(s.tutor_nome))))) then raise exception 'Confirme a identidade do tutor/pet antes de vincular';end if;
 if p_ciclo is not null then
  perform app_private.p31_validar_ciclo(p_ciclo,p_pet,s.servico_id,s.data_desejada,true);
  insert into public.crm_usos_pacotes(ciclo_id,agendamento_id,data_servico,status,adicionais,transporte,autor) values(p_ciclo,s.id,s.data_desejada,'reservado',app_private.p31_extras(s.adicionais),s.transporte_bolhas,auth.uid());
 end if;
 update public.solicitacoes_agendamento set crm_pet_id=p_pet,crm_ciclo_pacote_id=p_ciclo where id=s.id;
end $$;
create function app_private.p31_aprovar(p_id uuid,p_pet uuid,p_ciclo uuid) returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 perform app_private.p31_perfil(true);
 if p_pet is not null then perform app_private.p31_reservar(p_id,p_pet,p_ciclo);elsif p_ciclo is not null then raise exception 'Selecione o pet';end if;
 perform app_private.aprovar_agendamento_interno(p_id);
end $$;
-- Herança ocorre após crm_herdar_pet. Nenhuma sessão é debitada novamente ao concluir.
create function app_private.p31_entrada() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare uso public.crm_usos_pacotes%rowtype; petid uuid; dd date:=(clock_timestamp() at time zone 'America/Sao_Paulo')::date;
begin
 if new.agendamento_id is not null then
  select * into uso from public.crm_usos_pacotes where agendamento_id=new.agendamento_id and status='reservado' for update;
  if found then
   select c.pet_id into petid from public.crm_ciclos_pacotes x join public.crm_contratos_pacotes c on c.id=x.contrato_id where x.id=uso.ciclo_id;
   perform app_private.p31_validar_ciclo(uso.ciclo_id,petid,new.servico_id,dd,false);
   new.crm_pet_id:=petid;new.crm_ciclo_pacote_id:=uso.ciclo_id;new.pacote_pre_pago:=true;
   update public.crm_usos_pacotes set status='consumido',atendimento_id=new.id,data_servico=dd,adicionais=app_private.p31_extras(new.adicionais),transporte=new.transporte_bolhas,atualizado_em=now(),autor=auth.uid() where id=uso.id;
  elsif new.crm_ciclo_pacote_id is not null then raise exception 'Entrada programada precisa de reserva válida';end if;
 elsif new.crm_ciclo_pacote_id is not null then
  perform app_private.p31_perfil(false);
  select c.pet_id into petid from public.crm_ciclos_pacotes x join public.crm_contratos_pacotes c on c.id=x.contrato_id where x.id=new.crm_ciclo_pacote_id;
  if not exists(select 1 from public.crm_pets p join public.crm_tutores t on t.id=p.tutor_id where p.id=petid and lower(btrim(p.nome))=lower(btrim(new.animal_nome)) and lower(btrim(t.nome))=lower(btrim(new.tutor))) then raise exception 'Pet/tutor diverge do contrato selecionado';end if;
  perform app_private.p31_validar_ciclo(new.crm_ciclo_pacote_id,petid,new.servico_id,dd,true);
  new.crm_pet_id:=petid;new.pacote_pre_pago:=true;
  insert into public.crm_usos_pacotes(ciclo_id,atendimento_id,data_servico,status,adicionais,transporte,autor)
  values(new.crm_ciclo_pacote_id,new.id,dd,'consumido',app_private.p31_extras(new.adicionais),new.transporte_bolhas,auth.uid());
 end if;
 if new.crm_pet_id is not null then
  insert into public.crm_servicos_cliente(pet_id,atendimento_id,data_servico,servico_id,servico_nome,ciclo_id,adicionais,transporte)
  select new.crm_pet_id,new.id,dd,new.servico_id,s.nome,new.crm_ciclo_pacote_id,app_private.p31_extras(new.adicionais),new.transporte_bolhas from public.servicos s where s.id=new.servico_id;
 end if;
 return new;
end $$;
create trigger crm_p31_entrada before insert on public.atendimentos for each row execute function app_private.p31_entrada();
-- Permitir vínculo direto avulso apenas pela identidade exata confirmada.
create or replace function app_private.crm_herdar_pet() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin
 if new.agendamento_id is not null then select crm_pet_id into new.crm_pet_id from public.solicitacoes_agendamento where id=new.agendamento_id;
 elsif new.crm_pet_id is not null and not exists(select 1 from public.crm_pets p join public.crm_tutores t on t.id=p.tutor_id where p.id=new.crm_pet_id and p.ativo and t.ativo and lower(btrim(p.nome))=lower(btrim(new.animal_nome)) and lower(btrim(t.nome))=lower(btrim(new.tutor))) then raise exception 'Pet/tutor não confere com o CRM';
 end if;return new;
end $$;
-- O check-in legado também respeita a reserva; seleção manual não pode desmarcá-la.
create or replace function app_private.registrar_entrada_programada_v4_interna(p_programacao_id uuid,p_manejo text,p_pacote_pre_pago boolean)
returns uuid language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare v uuid;
begin
 if p_pacote_pre_pago is null then raise exception 'Informe pacote pré-pago';end if;
 v:=app_private.registrar_entrada_programada_v3_interna(p_programacao_id,p_manejo);
 update public.atendimentos set pacote_pre_pago=(p_pacote_pre_pago or crm_ciclo_pacote_id is not null) where id=v;
 return v;
end $$;
create function app_private.p31_checkin(p_programacao uuid,p_manejo text,p_legado boolean,p_pet uuid,p_ciclo uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare r public.programacao%rowtype; u record;
begin
 perform app_private.p31_perfil(false);
 select * into r from public.programacao where id=p_programacao for update;
 if not found or r.status<>'programado' then raise exception 'Programação indisponível';end if;
 select * into u from public.crm_usos_pacotes where agendamento_id=r.solicitacao_id and status='reservado';
 if found then
  if p_ciclo is not null and p_ciclo<>u.ciclo_id then raise exception 'Há uma reserva diferente; solicite revisão administrativa';end if;
 elsif p_pet is not null then perform app_private.p31_reservar(r.solicitacao_id,p_pet,p_ciclo);
 elsif p_ciclo is not null then raise exception 'Selecione o pet';end if;
 return app_private.registrar_entrada_programada_v4_interna(p_programacao,p_manejo,p_legado or p_ciclo is not null);
end $$;
-- Liberar reserva quando recusado/cancelado ou quando programação expirada for removida pela rotina operacional.
create function app_private.p31_liberar_reserva() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare aid uuid; u record;
begin
 if tg_op='DELETE' then aid:=old.solicitacao_id;else if new.status<>'recusado' then return new;end if;aid:=new.solicitacao_id;end if;
 select * into u from public.crm_usos_pacotes where agendamento_id=aid and status='reservado' for update;
 if found then
  perform 1 from public.crm_ciclos_pacotes where id=u.ciclo_id for update;
  update public.crm_usos_pacotes set status='liberado',motivo=case when tg_op='DELETE' then 'Programação removida/retida' else 'Entrada recusada ou cancelada' end,autor=auth.uid(),atualizado_em=now() where id=u.id;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end $$;
create trigger crm_p31_liberar after update of status or delete on public.programacao for each row execute function app_private.p31_liberar_reserva();
create function app_private.p31_estornar(p_uso uuid,p_motivo text) returns void language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare u public.crm_usos_pacotes%rowtype;
begin
 perform app_private.p31_perfil(true);
 if length(btrim(coalesce(p_motivo,''))) not between 3 and 200 then raise exception 'Informe justificativa de 3 a 200 caracteres';end if;
 select * into u from public.crm_usos_pacotes where id=p_uso;
 if not found or u.status not in ('reservado','consumido') then raise exception 'Movimentação indisponível';end if;
 if u.status='reservado' then
  -- Impede que uma reserva estornada seja posteriormente usada no check-in.
  update public.programacao set status='recusado',motivo_recusa='outro',justificativa_outro=left(p_motivo,200),registrado_em=now(),registrado_por=auth.uid() where solicitacao_id=u.agendamento_id and status='programado';
  if not found then raise exception 'Programação não disponível para cancelamento';end if;
  update public.crm_usos_pacotes set motivo=btrim(p_motivo),autor=auth.uid(),atualizado_em=now() where id=u.id;
 else
  perform 1 from public.crm_usos_pacotes where id=u.id and status='consumido' for update;
  if not found then raise exception 'Movimentação já revisada';end if;
  perform 1 from public.crm_ciclos_pacotes where id=u.ciclo_id for update;
  update public.crm_usos_pacotes set status='estornado',motivo=btrim(p_motivo),autor=auth.uid(),atualizado_em=now() where id=u.id;
 end if;
end $$;
-- Exposição controlada de reservas a administradores e operadores (apenas IDs).
create function app_private.p31_reservas(p_data date) returns table(agendamento_id uuid,ciclo_id uuid, pacote text) language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
begin perform app_private.p31_perfil(false);return query select u.agendamento_id,u.ciclo_id,c.pacote_nome::text from public.crm_usos_pacotes u join public.crm_ciclos_pacotes c on c.id=u.ciclo_id where u.data_servico=p_data and u.status='reservado';end $$;


-- Impedir alteração retroativa de identidade/saldo por edições operacionais legadas.
create function app_private.p31_guardar_vinculo() returns trigger language plpgsql security definer set search_path=pg_catalog,public,pg_temp as $$
declare u record;
begin
 if tg_table_name='atendimentos' then
  if new.crm_ciclo_pacote_id is distinct from old.crm_ciclo_pacote_id then raise exception 'Vínculo de pacote é imutável; use estorno no CRM';end if;
  if old.crm_ciclo_pacote_id is not null and new.crm_pet_id is distinct from old.crm_pet_id then raise exception 'Pet vinculado a pacote não pode ser trocado';end if;
  if old.crm_ciclo_pacote_id is not null and (new.pacote_pre_pago is distinct from true or new.servico_id is distinct from old.servico_id) and exists(select 1 from public.crm_usos_pacotes where atendimento_id=old.id and status='consumido') then raise exception 'Estorne o consumo no CRM antes de corrigir a ficha';end if;
 elsif tg_table_name='solicitacoes_agendamento' then
  select c.pet_id,m.ciclo_id into u from public.crm_usos_pacotes m join public.crm_ciclos_pacotes x on x.id=m.ciclo_id join public.crm_contratos_pacotes c on c.id=x.contrato_id where m.agendamento_id=old.id and m.status in ('reservado','consumido');
  if found and (new.crm_pet_id is distinct from u.pet_id or new.crm_ciclo_pacote_id is distinct from u.ciclo_id) then raise exception 'Há uma movimentação de pacote vinculada; revise no CRM';end if;
 end if;return new;
end $$;
create trigger crm_p31_guardar before update of crm_pet_id,crm_ciclo_pacote_id,pacote_pre_pago,servico_id on public.atendimentos for each row execute function app_private.p31_guardar_vinculo();
create trigger crm_p31_guardar before update of crm_pet_id,crm_ciclo_pacote_id on public.solicitacoes_agendamento for each row execute function app_private.p31_guardar_vinculo();

-- RPCs públicos invoker; privilégios permanecem nas funções privadas com checagem de perfil.
create function public.p31_criar_contrato(p_pet uuid,p_modelo uuid,p_valor integer,p_sessoes integer,p_validade integer,p_transporte boolean,p_dia integer,p_inicio date,p_vencimento date,p_recorrente boolean) returns uuid language sql security invoker set search_path=pg_catalog,public,pg_temp as $$select app_private.p31_criar_contrato(p_pet,p_modelo,p_valor,p_sessoes,p_validade,p_transporte,p_dia,p_inicio,p_vencimento,p_recorrente)$$;
create function public.p31_gerar_ciclo(p_contrato uuid,p_inicio date,p_vencimento date) returns uuid language sql security invoker set search_path=pg_catalog,public,pg_temp as $$select app_private.p31_gerar_ciclo(p_contrato,p_inicio,p_vencimento)$$;
create function public.p31_importar(p_linhas jsonb) returns integer language sql security invoker set search_path=pg_catalog,public,pg_temp as $$select app_private.p31_importar(p_linhas)$$;
create function public.p31_editar_contrato(p_id uuid,p_valor integer,p_sessoes integer,p_validade integer,p_transporte boolean,p_dia integer,p_recorrente boolean,p_ativo boolean) returns void language sql security invoker set search_path=pg_catalog,public,pg_temp as $$select app_private.p31_editar_contrato(p_id,p_valor,p_sessoes,p_validade,p_transporte,p_dia,p_recorrente,p_ativo)$$;
create function public.p31_renovar_lote(p_ate date) returns integer language sql security invoker set search_path=pg_catalog,public,pg_temp as $$select app_private.p31_renovar_lote(p_ate)$$;
create function public.p31_ajuste(p_ciclo uuid,p_valor integer,p_descricao text) returns void language sql security invoker set search_path=pg_catalog,public,pg_temp as $$select app_private.p31_ajuste(p_ciclo,p_valor,p_descricao)$$;
create function public.p31_conferir(p_ciclo uuid,p_conferido boolean,p_ref text) returns void language sql security invoker set search_path=pg_catalog,public,pg_temp as $$select app_private.p31_conferir(p_ciclo,p_conferido,p_ref)$$;
create function public.p31_opcoes(p_tutor text,p_pet text,p_servico uuid,p_data date,p_solicitacao uuid default null) returns table(pet_id uuid,tutor_nome text,pet_nome text,ciclo_id uuid,pacote text,disponivel integer,reservado boolean,transporte boolean,inicio date,fim date) language sql security invoker set search_path=pg_catalog,public,pg_temp as $$select * from app_private.p31_opcoes(p_tutor,p_pet,p_servico,p_data,p_solicitacao)$$;
create function public.p31_aprovar(p_id uuid,p_pet uuid,p_ciclo uuid) returns void language sql security invoker set search_path=pg_catalog,public,pg_temp as $$select app_private.p31_aprovar(p_id,p_pet,p_ciclo)$$;
create function public.p31_checkin(p_programacao uuid,p_manejo text,p_legado boolean,p_pet uuid,p_ciclo uuid) returns uuid language sql security invoker set search_path=pg_catalog,public,pg_temp as $$select app_private.p31_checkin(p_programacao,p_manejo,p_legado,p_pet,p_ciclo)$$;
create function public.p31_estornar(p_uso uuid,p_motivo text) returns void language sql security invoker set search_path=pg_catalog,public,pg_temp as $$select app_private.p31_estornar(p_uso,p_motivo)$$;
create function public.p31_reservas(p_data date) returns table(agendamento_id uuid,ciclo_id uuid,pacote text) language sql security invoker set search_path=pg_catalog,public,pg_temp as $$select * from app_private.p31_reservas(p_data)$$;
do $$ declare r record; begin
 for r in select n.nspname,p.proname,pg_get_function_identity_arguments(p.oid) as args from pg_proc p join pg_namespace n on p.pronamespace=n.oid where p.proname like 'p31_%' and n.nspname in ('app_private','public') loop
  execute format('revoke all on function %I.%I(%s) from public,anon,authenticated',r.nspname,r.proname,r.args);
  if r.nspname='public' or exists(select 1 from pg_proc p join pg_namespace n on p.pronamespace=n.oid where n.nspname='public' and p.proname=r.proname) then execute format('grant execute on function %I.%I(%s) to authenticated',r.nspname,r.proname,r.args);end if;
 end loop;
end $$;
commit;
