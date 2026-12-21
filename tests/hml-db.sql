-- Execute SOMENTE no banco local/de testes após aplicar as migrações.
-- Todos os dados fictícios deste teste são descartados por ROLLBACK.
begin;
set local role service_role;
do $$
declare d date:=(clock_timestamp() at time zone 'America/Sao_Paulo')::date+5;
declare v uuid; r record;
begin
 select id into v from public.servicos where ativo limit 1;
 if v is null then raise exception 'Cadastre um serviço fictício antes de executar o teste'; end if;
 insert into public.crm_agenda_datas(data,aberto,limite,antecedencia,transporte)
 values(d,true,1,1,false) on conflict(data) do update set aberto=true,limite=1,antecedencia=1,transporte=false,corte=null;
 select * into r from public.crm_disponibilidade(d,d);
 if not r.disponivel or r.transporte then raise exception 'Falha na regra inicial: %',row_to_json(r); end if;
 insert into public.solicitacoes_agendamento(tutor_nome,pet_nome,telefone_tutor,whatsapp_autorizado,porte,servico_id,data_desejada,especie,raca,transporte_bolhas,pelagem,adicionais,status)
 values('Tutor HML','Pet HML','11912345678',false,'pequeno',v,d,'gato','Gato/Felino',false,'curto','{}','pendente');
 select * into r from public.crm_disponibilidade(d,d);
 if r.status<>'lotado' or r.restantes<>0 then raise exception 'Falha na capacidade'; end if;
 begin
  insert into public.solicitacoes_agendamento(tutor_nome,pet_nome,telefone_tutor,whatsapp_autorizado,porte,servico_id,data_desejada,especie,raca,transporte_bolhas,pelagem,adicionais,status)
  values('Tutor HML 2','Pet HML 2','11912345679',false,'pequeno',v,d,'gato','Gato/Felino',false,'curto','{}','pendente');
  raise exception 'ERRO: excedeu capacidade';
 exception when check_violation then null;
 end;
 update public.crm_agenda_datas set aberto=false where data=d;
 if (select count(*) from public.solicitacoes_agendamento where data_desejada=d and tutor_nome='Tutor HML')<>1 then raise exception 'Pedido anterior removido'; end if;
end $$;
rollback;
