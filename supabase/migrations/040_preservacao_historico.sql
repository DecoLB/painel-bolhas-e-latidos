-- V3.1.1 — histórico operacional permanente, sem purga automática por idade.
begin;
-- Preserva os registros do cron para auditoria. O comando também se torna inofensivo
-- caso seja ativado acidentalmente.
do $$
declare j record;
begin
 for j in select jobid from cron.job
   where jobname in ('bolhas_limpeza_agendamentos','bolhas_retencao_7_dias')
      or command ilike '%/functions/v1/retencao-7-dias%'
 loop
   perform cron.alter_job(job_id := j.jobid,
       command := 'select ''Retencao operacional desativada''::text;',
       active := false);
 end loop;
end $$;
-- Compatibilidade defensiva: a função Edge anterior aborta se não houver cutoff.
create or replace function public.retention_cutoff()
returns timestamptz language sql stable
set search_path=pg_catalog,public,pg_temp
as $$select null::timestamptz$$;
comment on function public.retention_cutoff() is 'Retenção operacional desativada desde V3.1.1; não representa uma data de corte.';
commit;
