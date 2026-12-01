-- ============================================================================
-- Compras — auditoría de anulación (quién, cuándo, por qué).
--
-- El detalle de la compra ya muestra estos campos (anulada_por/at/motivo), pero
-- hasta ahora la anulación no los guardaba (devolvía null). Se agregan para que
-- el reporte de Compras y el drawer muestren la trazabilidad completa.
--
-- SOLO schema `neura`. Aditivo. NOTIFY pgrst al final.
-- ============================================================================

ALTER TABLE neura.compras
  ADD COLUMN IF NOT EXISTS anulado_by     uuid,
  ADD COLUMN IF NOT EXISTS anulado_por    text,
  ADD COLUMN IF NOT EXISTS anulado_at     timestamptz,
  ADD COLUMN IF NOT EXISTS anulado_motivo text;

SELECT pg_notify('pgrst', 'reload schema');
