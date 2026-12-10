-- =============================================================================
-- GASTOS MENSUALES: un gasto por mes, con su propia aprobación.
-- SOLO schema `neura`. Idempotente. No borra ni altera datos existentes.
--
-- El gasto mensual aprobado queda como plantilla. El día de cada vencimiento el
-- cron crea el gasto de ESE mes (borrador) y recorre el flujo normal: visto bueno
-- del encargado → Directorio. El historial de pagos son esos gastos aprobados.
--   gasto_origen_id → el gasto de un mes apunta a su mensual.
--   periodo         → primer día del mes al que corresponde.
--   baja_at/by/por  → gasto mensual dado de baja (no se vuelve a pedir).
-- =============================================================================

BEGIN;

ALTER TABLE neura.gastos
  ADD COLUMN IF NOT EXISTS gasto_origen_id uuid REFERENCES neura.gastos(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS periodo date,
  ADD COLUMN IF NOT EXISTS baja_at timestamptz,
  ADD COLUMN IF NOT EXISTS baja_by uuid,
  ADD COLUMN IF NOT EXISTS baja_por text;

-- Un solo gasto por mensual y por mes (el cron puede reintentar sin duplicar).
CREATE UNIQUE INDEX IF NOT EXISTS uq_gastos_origen_periodo
  ON neura.gastos (gasto_origen_id, periodo) WHERE gasto_origen_id IS NOT NULL;

DO $$
DECLARE v_c int;
BEGIN
  SELECT count(*) INTO v_c FROM information_schema.columns
   WHERE table_schema = 'neura' AND table_name = 'gastos'
     AND column_name IN ('gasto_origen_id', 'periodo', 'baja_at', 'baja_by', 'baja_por');
  RAISE NOTICE 'gastos ciclo mensual: columnas=% (esperado 5)', v_c;
END $$;

COMMIT;
