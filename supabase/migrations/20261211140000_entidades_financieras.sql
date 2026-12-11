-- =============================================================================
-- Entidades financieras / bancos a los que se envían solicitudes de crédito.
-- -----------------------------------------------------------------------------
-- Cada tenant mantiene su propio catálogo. Un pedido a crédito referencia
-- la entidad elegida por el vendedor (Credi Ágil, el banco X, financiera Y, …).
--
-- Columnas en pedidos_venta:
--   · entidad_financiera_id      uuid  → FK lógica al catálogo del tenant.
--   · entidad_financiera_nombre  text  → snapshot del nombre al momento de
--                                        la solicitud (no se pierde si luego
--                                        se renombra o desactiva la entidad).
--
-- Seed: una fila "Credi Ágil" por empresa que tenga pedidos a crédito futuros.
-- Idempotente y aditiva.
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
      AND NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema=n.nspname AND table_name='pedidos_venta'
          AND column_name IN ('cobrar_al_entregar','modalidad','zona_id','costo_envio')
      )
  LOOP
    RAISE NOTICE '[entidades_financieras] procesando: %', r.sch;

    EXECUTE format(
      'CREATE TABLE IF NOT EXISTS %I.entidades_financieras (
         id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
         empresa_id  uuid NOT NULL,
         nombre      text NOT NULL,
         tipo        text,
         activo      boolean NOT NULL DEFAULT true,
         orden       int NOT NULL DEFAULT 0,
         created_by  uuid,
         created_at  timestamptz NOT NULL DEFAULT now(),
         updated_at  timestamptz NOT NULL DEFAULT now()
       )',
      r.sch
    );
    EXECUTE format(
      'CREATE UNIQUE INDEX IF NOT EXISTS uq_entidades_financieras_empresa_nombre
         ON %I.entidades_financieras (empresa_id, lower(nombre))',
      r.sch
    );
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS ix_entidades_financieras_empresa_activo
         ON %I.entidades_financieras (empresa_id, activo)',
      r.sch
    );

    EXECUTE format('ALTER TABLE %I.entidades_financieras ENABLE ROW LEVEL SECURITY', r.sch);
    EXECUTE format('REVOKE ALL ON %I.entidades_financieras FROM anon, authenticated', r.sch);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I.entidades_financieras TO service_role', r.sch);

    -- Columnas de vinculación en pedidos_venta.
    EXECUTE format(
      'ALTER TABLE %I.pedidos_venta ADD COLUMN IF NOT EXISTS entidad_financiera_id uuid',
      r.sch);
    EXECUTE format(
      'ALTER TABLE %I.pedidos_venta ADD COLUMN IF NOT EXISTS entidad_financiera_nombre text',
      r.sch);
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS ix_pedidos_venta_entidad_fin
         ON %I.pedidos_venta (empresa_id, entidad_financiera_id)
         WHERE entidad_financiera_id IS NOT NULL',
      r.sch);

    -- Seed "Credi Ágil" por cada empresa que ya tenga filas en la tabla
    -- empresas del mismo tenant (si existe). No bloquea si no hay tabla empresas.
    IF EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE c.relname='empresas' AND c.relkind='r' AND n.nspname=r.sch
    ) THEN
      BEGIN
        EXECUTE format(
          'INSERT INTO %I.entidades_financieras (empresa_id, nombre, tipo, orden)
             SELECT e.id, ''Credi Ágil'', ''financiera'', 0
               FROM %I.empresas e
              WHERE NOT EXISTS (
                SELECT 1 FROM %I.entidades_financieras ef
                 WHERE ef.empresa_id = e.id AND lower(ef.nombre) = lower(''Credi Ágil'')
              )',
          r.sch, r.sch, r.sch
        );
      EXCEPTION WHEN undefined_table OR undefined_column THEN
        NULL;
      END;
    END IF;
  END LOOP;
END;
$mig$;

NOTIFY pgrst, 'reload schema';
