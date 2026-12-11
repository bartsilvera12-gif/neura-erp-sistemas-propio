-- Agrega cantidad_cuotas int a pedidos_venta en todos los tenants con la tabla.
-- Convive con plazo_dias (lo seguimos llenando = cuotas * 30 para fecha_vencimiento).
BEGIN;
DO $mig$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT n.nspname AS sch FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE c.relname='pedidos_venta' AND c.relkind='r'
  LOOP
    EXECUTE 'ALTER TABLE '||quote_ident(r.sch)||'.pedidos_venta ADD COLUMN IF NOT EXISTS cantidad_cuotas int';
    IF NOT EXISTS (SELECT 1 FROM pg_constraint
                    WHERE conrelid=(r.sch||'.pedidos_venta')::regclass
                      AND conname='pedidos_venta_cantidad_cuotas_check') THEN
      EXECUTE 'ALTER TABLE '||quote_ident(r.sch)||'.pedidos_venta '
        ||'ADD CONSTRAINT pedidos_venta_cantidad_cuotas_check '
        ||'CHECK (cantidad_cuotas IS NULL OR cantidad_cuotas IN (2,6,10,12,15,18))';
    END IF;
  END LOOP;
END
$mig$;
COMMIT;
