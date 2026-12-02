-- ============================================================================
-- Gastos 2.0 — bandeja de aprobación: rechazo con motivo y trazabilidad.
--
-- Hasta ahora "rechazar" borraba la solicitud. Ahora queda registrada como
-- 'rechazado' con su motivo (obligatorio), quién y cuándo. También se guarda
-- quién la solicitó y el nombre de quien la aprobó, para el reporte de Gastos.
--
-- SOLO schema `neura`. Aditivo (no modifica filas existentes). NOTIFY pgrst al final.
-- ============================================================================

ALTER TABLE neura.gastos
  ADD COLUMN IF NOT EXISTS solicitado_by  uuid,
  ADD COLUMN IF NOT EXISTS solicitado_por text,
  ADD COLUMN IF NOT EXISTS aprobado_por   text,
  ADD COLUMN IF NOT EXISTS rechazado_by   uuid,
  ADD COLUMN IF NOT EXISTS rechazado_por  text,
  ADD COLUMN IF NOT EXISTS rechazado_at   timestamptz,
  ADD COLUMN IF NOT EXISTS motivo_rechazo text;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint
             WHERE conname = 'gastos_estado_chk' AND conrelid = 'neura.gastos'::regclass) THEN
    ALTER TABLE neura.gastos DROP CONSTRAINT gastos_estado_chk;
  END IF;
  ALTER TABLE neura.gastos ADD CONSTRAINT gastos_estado_chk
    CHECK (estado IN ('borrador','confirmado','anulado','historico','aprobado','rechazado'));
  RAISE NOTICE 'neura.gastos: gastos_estado_chk ampliado con ''rechazado''.';
END $$;

SELECT pg_notify('pgrst', 'reload schema');
