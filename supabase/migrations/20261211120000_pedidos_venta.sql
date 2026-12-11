-- =============================================================================
-- Pedidos de venta (alcance A: sin stock, sin despacho, sin envío SIFEN).
-- -----------------------------------------------------------------------------
-- Adopta el shape de `multiempresas_nextgen.pedidos_venta` (shape "comercial")
-- como canónico, ya existía en ese schema como plantilla. Agrega columnas
-- faltantes para condición contado/crédito, descuentos y vinculación con factura.
-- Crea `pedidos_venta_items` en los schemas donde falte.
--
-- Target: schemas que tengan AMBAS tablas `clientes` y `facturas`, excepto los
-- que tengan la variante DELIVERY (`modalidad`/`cobrar_al_entregar`/`zona_id`/
-- `costo_envio` en una tabla `pedidos_venta` existente — hoy: `neura`).
--
-- Idempotente y aditiva: usa IF NOT EXISTS en todo y DO/EXCEPTION para ignorar
-- choques de constraint. No borra ni renombra nada.
-- =============================================================================

DO $mig$
DECLARE
  r RECORD;
  es_delivery boolean;
BEGIN
  FOR r IN
    SELECT n.nspname AS sch
    FROM pg_namespace n
    WHERE n.nspname NOT IN (
      'pg_catalog','information_schema','pg_toast','auth','extensions','graphql',
      'graphql_public','pgbouncer','realtime','storage','supabase_functions','vault',
      '_realtime','_analytics','_supavisor','net'
    )
    AND EXISTS (
      SELECT 1 FROM pg_class c
      WHERE c.relnamespace=n.oid AND c.relname='clientes' AND c.relkind='r'
    )
    AND EXISTS (
      SELECT 1 FROM pg_class c
      WHERE c.relnamespace=n.oid AND c.relname='facturas' AND c.relkind='r'
    )
  LOOP
    -- Saltear schemas con `pedidos_venta` tipo DELIVERY (otro módulo, ej: neura).
    SELECT EXISTS (
      SELECT 1 FROM information_schema.columns
      WHERE table_schema=r.sch AND table_name='pedidos_venta'
        AND column_name IN ('cobrar_al_entregar','modalidad','zona_id','costo_envio')
    ) INTO es_delivery;
    IF es_delivery THEN
      RAISE NOTICE '[pedidos_venta] SKIP delivery-variant: %', r.sch;
      CONTINUE;
    END IF;

    RAISE NOTICE '[pedidos_venta] procesando: %', r.sch;

    -- Cabecera (shape canónico de multiempresas_nextgen + extensiones).
    EXECUTE format(
      'CREATE TABLE IF NOT EXISTS %I.pedidos_venta (
         id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
         empresa_id           uuid NOT NULL,
         numero               text NOT NULL,
         cliente_id           uuid NOT NULL,
         cliente_nombre       text,
         fecha                date NOT NULL DEFAULT current_date,
         fecha_estimada       date,
         condicion_venta      text NOT NULL DEFAULT ''contado''
                                 CHECK (condicion_venta IN (''contado'',''credito'')),
         plazo_dias           integer,
         credito_datos        jsonb,
         moneda               text NOT NULL DEFAULT ''PYG'',
         tipo_cambio          numeric(14,4) NOT NULL DEFAULT 1,
         subtotal             numeric(14,2) NOT NULL DEFAULT 0,
         descuento            numeric(14,2) NOT NULL DEFAULT 0,
         total_estimado       numeric(14,2) NOT NULL DEFAULT 0,
         vendedor_usuario_id  uuid,
         observaciones        text,
         estado               text NOT NULL DEFAULT ''borrador''
                                 CHECK (estado IN (''borrador'',''confirmado'',''facturado'',''anulado'')),
         confirmado_by        uuid,
         confirmado_at        timestamptz,
         cerrado_by           uuid,
         cerrado_at           timestamptz,
         motivo_cierre        text,
         anulado_by           uuid,
         anulado_at           timestamptz,
         motivo_anulacion     text,
         factura_id           uuid,
         idempotency_key      text,
         created_by           uuid,
         usuario_nombre       text,
         created_at           timestamptz NOT NULL DEFAULT now(),
         updated_at           timestamptz NOT NULL DEFAULT now()
       )',
      r.sch
    );

    -- Agregar columnas nuevas si la tabla ya existía con el shape viejo (p.ej.
    -- multiempresas_nextgen, que no tiene credito_datos, factura_id, subtotal,
    -- descuento). Columnas de tipo cambiante (ninguna aquí) se dejan intactas.
    EXECUTE format('ALTER TABLE %I.pedidos_venta ADD COLUMN IF NOT EXISTS credito_datos jsonb', r.sch);
    EXECUTE format('ALTER TABLE %I.pedidos_venta ADD COLUMN IF NOT EXISTS factura_id uuid', r.sch);
    EXECUTE format('ALTER TABLE %I.pedidos_venta ADD COLUMN IF NOT EXISTS subtotal numeric(14,2) NOT NULL DEFAULT 0', r.sch);
    EXECUTE format('ALTER TABLE %I.pedidos_venta ADD COLUMN IF NOT EXISTS descuento numeric(14,2) NOT NULL DEFAULT 0', r.sch);
    EXECUTE format('ALTER TABLE %I.pedidos_venta ADD COLUMN IF NOT EXISTS condicion_venta text NOT NULL DEFAULT ''contado''', r.sch);
    EXECUTE format('ALTER TABLE %I.pedidos_venta ADD COLUMN IF NOT EXISTS plazo_dias integer', r.sch);

    -- Reasegurar CHECK de estado (puede faltar si la tabla fue creada a mano).
    BEGIN
      EXECUTE format(
        'ALTER TABLE %I.pedidos_venta DROP CONSTRAINT IF EXISTS pedidos_venta_estado_check',
        r.sch
      );
      EXECUTE format(
        'ALTER TABLE %I.pedidos_venta ADD CONSTRAINT pedidos_venta_estado_check
           CHECK (estado IN (''borrador'',''confirmado'',''facturado'',''anulado''))',
        r.sch
      );
    EXCEPTION WHEN check_violation THEN
      RAISE NOTICE '[pedidos_venta] estado check: datos existentes fuera del dominio en %, no se reasegura', r.sch;
    END;

    -- Índices
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS ix_pedidos_venta_cliente
         ON %I.pedidos_venta (empresa_id, cliente_id)',
      r.sch);
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS ix_pedidos_venta_estado_fecha
         ON %I.pedidos_venta (empresa_id, estado, fecha DESC)',
      r.sch);
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS ix_pedidos_venta_vendedor_fecha
         ON %I.pedidos_venta (empresa_id, vendedor_usuario_id, fecha DESC)',
      r.sch);

    -- Items
    EXECUTE format(
      'CREATE TABLE IF NOT EXISTS %I.pedidos_venta_items (
         id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
         empresa_id        uuid NOT NULL,
         pedido_id         uuid NOT NULL REFERENCES %I.pedidos_venta(id) ON DELETE CASCADE,
         producto_id       uuid,
         descripcion       text NOT NULL,
         cantidad          numeric(14,3) NOT NULL CHECK (cantidad > 0),
         precio_unitario   numeric(14,2) NOT NULL CHECK (precio_unitario >= 0),
         descuento         numeric(14,2) NOT NULL DEFAULT 0 CHECK (descuento >= 0),
         subtotal          numeric(14,2) NOT NULL DEFAULT 0,
         orden             integer NOT NULL DEFAULT 0,
         created_at        timestamptz NOT NULL DEFAULT now()
       )',
      r.sch, r.sch);
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS ix_pedidos_venta_items_pedido
         ON %I.pedidos_venta_items (pedido_id, orden)',
      r.sch);

    -- Secuencia de número por empresa (mismo patrón que productos_codigo_secuencia).
    EXECUTE format(
      'CREATE TABLE IF NOT EXISTS %I.pedidos_venta_numero_seq (
         empresa_id uuid PRIMARY KEY,
         last_value bigint NOT NULL DEFAULT 0,
         updated_at timestamptz NOT NULL DEFAULT now()
       )',
      r.sch);

    EXECUTE format(
      $f$
      CREATE OR REPLACE FUNCTION %I.next_numero_pedido_venta(p_empresa_id uuid)
      RETURNS text
      LANGUAGE plpgsql
      AS $body$
      DECLARE v bigint;
      BEGIN
        INSERT INTO %I.pedidos_venta_numero_seq (empresa_id, last_value)
        VALUES (p_empresa_id, 1)
        ON CONFLICT (empresa_id) DO UPDATE
          SET last_value = %I.pedidos_venta_numero_seq.last_value + 1,
              updated_at = now()
        RETURNING last_value INTO v;
        RETURN 'PV-' || lpad(v::text, 6, '0');
      END;
      $body$;
      $f$,
      r.sch, r.sch, r.sch);

    -- Permisos: tablas solo-API (service_role).
    EXECUTE format('ALTER TABLE %I.pedidos_venta       ENABLE ROW LEVEL SECURITY', r.sch);
    EXECUTE format('ALTER TABLE %I.pedidos_venta_items ENABLE ROW LEVEL SECURITY', r.sch);
    EXECUTE format('REVOKE ALL ON %I.pedidos_venta       FROM anon, authenticated', r.sch);
    EXECUTE format('REVOKE ALL ON %I.pedidos_venta_items FROM anon, authenticated', r.sch);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I.pedidos_venta       TO service_role', r.sch);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I.pedidos_venta_items TO service_role', r.sch);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I.pedidos_venta_numero_seq TO service_role', r.sch);

    -- Registrar módulo en catálogo `modulos` del tenant (si existe la tabla).
    -- Evita ON CONFLICT porque algunos tenants no tienen unique(slug).
    IF EXISTS (
      SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
      WHERE c.relname='modulos' AND c.relkind='r' AND n.nspname=r.sch
    ) THEN
      BEGIN
        IF EXISTS (
          SELECT 1 FROM information_schema.columns
          WHERE table_schema=r.sch AND table_name='modulos' AND column_name='nombre'
        ) THEN
          EXECUTE format(
            'INSERT INTO %I.modulos (nombre, slug)
               SELECT ''Pedidos'', ''pedidos''
               WHERE NOT EXISTS (SELECT 1 FROM %I.modulos WHERE slug=''pedidos'')',
            r.sch, r.sch);
        ELSE
          EXECUTE format(
            'INSERT INTO %I.modulos (slug)
               SELECT ''pedidos''
               WHERE NOT EXISTS (SELECT 1 FROM %I.modulos WHERE slug=''pedidos'')',
            r.sch, r.sch);
        END IF;
      EXCEPTION WHEN undefined_column OR unique_violation OR undefined_table THEN
        -- Otros shapes del catálogo: lo salteamos; el admin lo registra a mano.
        NULL;
      END;
    END IF;
  END LOOP;
END;
$mig$;

NOTIFY pgrst, 'reload schema';
