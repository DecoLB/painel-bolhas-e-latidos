-- OBSOLETO desde V3.1.1. Não agendar exclusões periódicas de dados operacionais.
-- A migração 040_preservacao_historico.sql desativa as tarefas existentes.
-- Consultar somente o estado da configuração:
select jobname, active from cron.job
where jobname in ('bolhas_limpeza_agendamentos','bolhas_retencao_7_dias');
