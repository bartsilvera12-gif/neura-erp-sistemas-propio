-- =============================================================================
-- GASTOS: factura adjunta.
-- SOLO schema `neura`. Idempotente. No borra ni altera datos existentes.
--
-- Cada gasto (el único, o el de un mes de un gasto mensual) puede llevar su factura
-- (foto o PDF) en el bucket privado `gastos-facturas`. Acá queda dónde está el archivo
-- y quién y cuándo lo subió: eso es lo que muestra el historial de los mensuales.
-- =============================================================================

BEGIN;

ALTER TABLE neura.gastos
  ADD COLUMN IF NOT EXISTS factura_path text,
  ADD COLUMN IF NOT EXISTS factura_nombre text,
  ADD COLUMN IF NOT EXISTS factura_mime text,
  ADD COLUMN IF NOT EXISTS factura_subida_at timestamptz,
  ADD COLUMN IF NOT EXISTS factura_subida_by uuid,
  ADD COLUMN IF NOT EXISTS factura_subida_por text;

DO $$
DECLARE v_c int;
BEGIN
  SELECT count(*) INTO v_c FROM information_schema.columns
   WHERE table_schema = 'neura' AND table_name = 'gastos'
     AND column_name IN ('factura_path', 'factura_nombre', 'factura_mime', 'factura_subida_at', 'factura_subida_by', 'factura_subida_por');
  RAISE NOTICE 'gastos factura: columnas=% (esperado 6)', v_c;
END $$;

COMMIT;

NOTIFY pgrst, 'reload schema';