-- ============================================================================
-- Gastos 2.0 — hora del aviso de vencimiento elegible en el formulario.
--
-- `hora_aviso`: hora del día (PY) a la que se envía el aviso "2 días antes" de un
-- gasto mensual. La elige el usuario al crear la solicitud. Si es NULL, el cron
-- usa 08:00 por defecto.
--
-- SOLO schema `neura`. Aditivo. NOTIFY pgrst al final.
-- ============================================================================

ALTER TABLE neura.gastos
  ADD COLUMN IF NOT EXISTS hora_aviso time;

SELECT pg_notify('pgrst', 'reload schema');
