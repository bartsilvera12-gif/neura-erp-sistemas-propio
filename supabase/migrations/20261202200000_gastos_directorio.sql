-- ============================================================================
-- Gastos 2.0 — segunda aprobación: Directorio.
--
-- Flujo: solicitud (borrador) → visto bueno del encargado (Guillermo) → Directorio
-- aprueba o rechaza. El visto bueno NO cambia el estado: el gasto sigue 'borrador'
-- (no cuenta como gasto) hasta que Directorio lo aprueba. Estas columnas guardan
-- quién dio el visto bueno y cuándo; `aprobado_*` pasa a ser la decisión de Directorio.
--
-- SOLO schema `neura`. Aditivo (columnas nullable). NOTIFY pgrst al final.
-- ============================================================================

ALTER TABLE neura.gastos
  ADD COLUMN IF NOT EXISTS preaprobado_at  timestamptz,
  ADD COLUMN IF NOT EXISTS preaprobado_by  uuid,
  ADD COLUMN IF NOT EXISTS preaprobado_por text;

SELECT pg_notify('pgrst', 'reload schema');
