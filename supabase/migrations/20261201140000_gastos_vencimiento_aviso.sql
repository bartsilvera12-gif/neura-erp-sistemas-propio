-- ============================================================================
-- Gastos 2.0 — Fase 2: aviso de vencimiento (2 días antes) + pop-up al login.
--
-- `vencimiento_aviso_at`: marca cuándo se envió el aviso "2 días antes" de un
-- gasto mensual, para no repetirlo en cada corrida del cron diario.
--
-- SOLO schema `neura`. Aditivo. NOTIFY pgrst al final.
-- ============================================================================

ALTER TABLE neura.gastos
  ADD COLUMN IF NOT EXISTS vencimiento_aviso_at timestamptz;

SELECT pg_notify('pgrst', 'reload schema');
