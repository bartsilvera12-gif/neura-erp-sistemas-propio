-- =============================================================================
-- Pedidos de venta — flujo de crédito.
-- -----------------------------------------------------------------------------
-- Agrega dos estados nuevos al dominio de `estado`:
--   · analizando_credito  → pedido a crédito que confirmó el vendedor y está en
--                           análisis (cartera / finanzas) para decidir.
--   · credito_rechazado   → el crédito fue rechazado. Terminal (se puede re-emitir
--                           como contado más adelante si querés, pero este queda).
--
-- Columnas de trazabilidad de la decisión de crédito:
--   · credito_rechazado_by      uuid
--   · credito_rechazado_at      timestamptz
--   · motivo_rechazo_credito    text
--   (la aceptación reusa confirmado_by/confirmado_at.)
--
-- Itera los schemas target y ejecuta de forma aditiva e idempotente.
-- =============================================================================

DO $mig$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT n.nspname AS sch
    FROM pg_class c
    JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE c.relname='pedidos_venta' AND c.relkind='r'
      AND EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema=n.nspname AND table_name='pedidos_venta'
          AND column_name='condicion_venta'
      )
      -- Excluir la variante delivery (p. ej. neura) por si acaso.
      AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema=n.nspname AND table_name='pedidos_venta'
          AND column_name IN ('cobrar_al_entregar','modalidad','zona_id','costo_envio')
      )
  LOOP
    RAISE NOTICE '[pedidos_venta estados crédito] procesando: %', r.sch;

    EXECUTE format(
      'ALTER TABLE %I.pedidos_venta ADD COLUMN IF NOT EXISTS credito_rechazado_by uuid',
      r.sch);
    EXECUTE format(
      'ALTER TABLE %I.pedidos_venta ADD COLUMN IF NOT EXISTS credito_rechazado_at timestamptz',
      r.sch);
    EXECUTE format(
      'ALTER TABLE %I.pedidos_venta ADD COLUMN IF NOT EXISTS motivo_rechazo_credito text',
      r.sch);

    -- Refrescar CHECK de estado con el nuevo dominio.
    BEGIN
      EXECUTE format(
        'ALTER TABLE %I.pedidos_venta DROP CONSTRAINT IF EXISTS pedidos_venta_estado_check',
        r.sch);
      EXECUTE format(
        'ALTER TABLE %I.pedidos_venta ADD CONSTRAINT pedidos_venta_estado_check
           CHECK (estado IN (
             ''borrador'',
             ''confirmado'',
             ''analizando_credito'',
             ''credito_rechazado'',
             ''facturado'',
             ''anulado''
           ))',
        r.sch);
    EXCEPTION WHEN check_violation THEN
      RAISE NOTICE '[pedidos_venta] datos existentes fuera de dominio en %, no se reasegura CHECK', r.sch;
    END;
  END LOOP;
END;
$mig$;

NOTIFY pgrst, 'reload schema';
