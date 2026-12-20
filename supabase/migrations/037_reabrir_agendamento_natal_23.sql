-- Reabertura de 23/12/2026: remove somente a trava excepcional.
-- A janela normal D+1 e as regras especiais de 24/12/2026 permanecem intactas.
drop trigger if exists trg_bloquear_agendamento_natal_23 on public.solicitacoes_agendamento;
drop function if exists app_private.bloquear_agendamento_natal_23();
