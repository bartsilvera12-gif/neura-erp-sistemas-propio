-- Extiende pedidos_venta en todo schema que ya la tenga (incluye neura delivery)
-- con columnas + tablas hermanas del módulo comercial. Idempotente.
BEGIN;

DO $mig$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT n.nspname AS sch
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE c.relname = 'pedidos_venta' AND c.relkind = 'r'
       AND EXISTS (SELECT 1 FROM pg_class c2 JOIN pg_namespace n2 ON n2.oid=c2.relnamespace
                    WHERE n2.nspname=n.nspname AND c2.relname='clientes' AND c2.relkind='r')
  LOOP
    EXECUTE 'ALTER TABLE '||quote_ident(r.sch)||'.pedidos_venta'
      ||' ADD COLUMN IF NOT EXISTS fecha date'
      ||',ADD COLUMN IF NOT EXISTS fecha_estimada date'
      ||',ADD COLUMN IF NOT EXISTS condicion_venta text'
      ||',ADD COLUMN IF NOT EXISTS plazo_dias int'
      ||',ADD COLUMN IF NOT EXISTS credito_datos jsonb'
      ||',ADD COLUMN IF NOT EXISTS moneda text'
      ||',ADD COLUMN IF NOT EXISTS tipo_cambio numeric'
      ||',ADD COLUMN IF NOT EXISTS descuento numeric'
      ||',ADD COLUMN IF NOT EXISTS total_estimado numeric'
      ||',ADD COLUMN IF NOT EXISTS vendedor_usuario_id uuid'
      ||',ADD COLUMN IF NOT EXISTS confirmado_by uuid'
      ||',ADD COLUMN IF NOT EXISTS confirmado_at timestamptz'
      ||',ADD COLUMN IF NOT EXISTS cerrado_by uuid'
      ||',ADD COLUMN IF NOT EXISTS cerrado_at timestamptz'
      ||',ADD COLUMN IF NOT EXISTS motivo_cierre text'
      ||',ADD COLUMN IF NOT EXISTS anulado_by uuid'
      ||',ADD COLUMN IF NOT EXISTS anulado_at timestamptz'
      ||',ADD COLUMN IF NOT EXISTS motivo_anulacion text'
      ||',ADD COLUMN IF NOT EXISTS factura_id uuid'
      ||',ADD COLUMN IF NOT EXISTS entidad_financiera_id uuid'
      ||',ADD COLUMN IF NOT EXISTS entidad_financiera_nombre text'
      ||',ADD COLUMN IF NOT EXISTS credito_rechazado_by uuid'
      ||',ADD COLUMN IF NOT EXISTS credito_rechazado_at timestamptz'
      ||',ADD COLUMN IF NOT EXISTS motivo_rechazo_credito text';

    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid=(r.sch||'.pedidos_venta')::regclass
                      AND conname='pedidos_venta_condicion_venta_check') THEN
      EXECUTE 'ALTER TABLE '||quote_ident(r.sch)||'.pedidos_venta '
        ||'ADD CONSTRAINT pedidos_venta_condicion_venta_check '
        ||'CHECK (condicion_venta IS NULL OR condicion_venta IN (''contado'',''credito''))';
    END IF;

    IF EXISTS (SELECT 1 FROM pg_constraint
                WHERE conrelid=(r.sch||'.pedidos_venta')::regclass
                  AND conname='pedidos_venta_estado_check') THEN
      EXECUTE 'ALTER TABLE '||quote_ident(r.sch)||'.pedidos_venta DROP CONSTRAINT pedidos_venta_estado_check';
    END IF;
    EXECUTE 'ALTER TABLE '||quote_ident(r.sch)||'.pedidos_venta '
      ||'ADD CONSTRAINT pedidos_venta_estado_check CHECK (estado IN ('
      ||'''borrador'',''confirmado'',''analizando_credito'',''credito_rechazado'',''facturado'',''anulado'','
      ||'''nuevo'',''pedido_proveedor'',''listo'',''entregado'',''cancelado''))';

    EXECUTE 'CREATE TABLE IF NOT EXISTS '||quote_ident(r.sch)||'.pedidos_venta_items ('
      ||'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),'
      ||'pedido_id uuid NOT NULL REFERENCES '||quote_ident(r.sch)||'.pedidos_venta(id) ON DELETE CASCADE,'
      ||'producto_id uuid,'
      ||'descripcion text NOT NULL,'
      ||'cantidad numeric(14,3) NOT NULL DEFAULT 1,'
      ||'precio_unitario numeric(18,2) NOT NULL DEFAULT 0,'
      ||'descuento numeric(18,2) NOT NULL DEFAULT 0,'
      ||'subtotal numeric(18,2) NOT NULL DEFAULT 0,'
      ||'orden int NOT NULL DEFAULT 1,'
      ||'created_at timestamptz NOT NULL DEFAULT now())';
    EXECUTE 'CREATE INDEX IF NOT EXISTS pedidos_venta_items_pedido_id_idx '
      ||'ON '||quote_ident(r.sch)||'.pedidos_venta_items(pedido_id)';

    EXECUTE 'CREATE TABLE IF NOT EXISTS '||quote_ident(r.sch)||'.pedidos_venta_numero_seq ('
      ||'empresa_id uuid PRIMARY KEY,'
      ||'ultimo_numero bigint NOT NULL DEFAULT 0)';

    EXECUTE 'CREATE OR REPLACE FUNCTION '||quote_ident(r.sch)||'.next_numero_pedido_venta(p_empresa_id uuid) '
      ||'RETURNS text LANGUAGE plpgsql AS '
      ||'$fn$ DECLARE n bigint; BEGIN '
      ||'INSERT INTO '||quote_ident(r.sch)||'.pedidos_venta_numero_seq(empresa_id, ultimo_numero) '
      ||'VALUES (p_empresa_id, 1) '
      ||'ON CONFLICT (empresa_id) DO UPDATE SET ultimo_numero = '
      ||quote_ident(r.sch)||'.pedidos_venta_numero_seq.ultimo_numero + 1 '
      ||'RETURNING ultimo_numero INTO n; '
      ||'RETURN ''PV-'' || lpad(n::text, 6, ''0''); END; $fn$';

    EXECUTE 'CREATE TABLE IF NOT EXISTS '||quote_ident(r.sch)||'.entidades_financieras ('
      ||'id uuid PRIMARY KEY DEFAULT gen_random_uuid(),'
      ||'empresa_id uuid NOT NULL,'
      ||'nombre text NOT NULL,'
      ||'tipo text,'
      ||'activo boolean NOT NULL DEFAULT true,'
      ||'orden int NOT NULL DEFAULT 1,'
      ||'created_by uuid,'
      ||'created_at timestamptz NOT NULL DEFAULT now(),'
      ||'updated_at timestamptz NOT NULL DEFAULT now())';
    EXECUTE 'CREATE UNIQUE INDEX IF NOT EXISTS entidades_financieras_empresa_nombre_uq '
      ||'ON '||quote_ident(r.sch)||'.entidades_financieras(empresa_id, lower(nombre))';

    EXECUTE 'INSERT INTO '||quote_ident(r.sch)||'.entidades_financieras (empresa_id, nombre, tipo, activo, orden) '
      ||'SELECT e.id, ''Credi Ágil'', ''financiera'', true, 1 FROM '||quote_ident(r.sch)||'.empresas e '
      ||'WHERE NOT EXISTS (SELECT 1 FROM '||quote_ident(r.sch)||'.entidades_financieras ef '
      ||'WHERE ef.empresa_id = e.id AND lower(ef.nombre)=lower(''Credi Ágil''))';

    IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
               WHERE n.nspname=r.sch AND c.relname='modulos' AND c.relkind='r') THEN
      EXECUTE 'INSERT INTO '||quote_ident(r.sch)||'.modulos (slug, nombre) '
        ||'SELECT ''pedidos'', ''Pedidos de venta'' '
        ||'WHERE NOT EXISTS (SELECT 1 FROM '||quote_ident(r.sch)||'.modulos WHERE slug=''pedidos'')';
    END IF;

    RAISE NOTICE 'pedidos_venta extendido en: %', r.sch;
  END LOOP;
END
$mig$;

COMMIT;
