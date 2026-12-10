-- =============================================================================
-- Pedidos de venta + Deliverys (Neura) y pedidos web del Market.
--
--   1) productos.apto_delivery_rapido en TODOS los schemas con `productos`
--      (el GET multi-schema de /api/productos pide la columna).
--   2) Tablas de pedidos y delivery SOLO en `neura`: las pantallas /api/v2 son
--      de Neura (ctxV2 corta cualquier otro schema).
--   3) Vistas públicas y RPC `neura_market.crear_pedido` para la tienda.
--
-- Idempotente. RLS activo sin políticas en las tablas nuevas: el default ACL de
-- `neura` le da SELECT a anon; el ERP entra por el pool (bypassrls).
-- =============================================================================

BEGIN;

-- 1) Flag de producto -----------------------------------------------------------
DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT n.nspname AS sch
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE c.relname = 'productos' AND c.relkind = 'r'
  LOOP
    EXECUTE format(
      'ALTER TABLE %I.productos ADD COLUMN IF NOT EXISTS apto_delivery_rapido boolean NOT NULL DEFAULT false',
      r.sch
    );
  END LOOP;
END;
$$;

-- 2) Tablas (neura) ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS neura.delivery_zonas (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL,
  nombre     text NOT NULL,
  costo      numeric NOT NULL DEFAULT 0 CHECK (costo >= 0),
  activa     boolean NOT NULL DEFAULT true,
  orden      int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_delivery_zonas_empresa ON neura.delivery_zonas (empresa_id, orden);

CREATE TABLE IF NOT EXISTS neura.delivery_repartidores (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL,
  usuario_id uuid NOT NULL,
  nombre     text NOT NULL,
  telefono   text,
  activo     boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empresa_id, usuario_id)
);

CREATE TABLE IF NOT EXISTS neura.delivery_config (
  empresa_id   uuid PRIMARY KEY,
  regla_activa boolean NOT NULL DEFAULT false,
  hora_corte   time NOT NULL DEFAULT '13:00',
  dias_habiles int[] NOT NULL DEFAULT '{1,2,3,4,5,6}',
  zona_horaria text NOT NULL DEFAULT 'America/Asuncion',
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS neura.pedidos_venta (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id         uuid NOT NULL,
  numero             int NOT NULL,
  origen             text NOT NULL CHECK (origen IN ('erp', 'web')),
  nm_pedido_id       bigint UNIQUE,
  codigo_web         text,
  estado             text NOT NULL DEFAULT 'nuevo'
                     CHECK (estado IN ('nuevo', 'confirmado', 'pedido_proveedor', 'listo', 'entregado', 'facturado', 'cancelado')),
  cliente_id         uuid,
  cliente_nombre     text NOT NULL,
  cliente_telefono   text,
  cliente_email      text,
  cliente_documento  text,
  modalidad          text NOT NULL DEFAULT 'retiro' CHECK (modalidad IN ('retiro', 'delivery')),
  direccion          text,
  ciudad             text,
  zona_id            uuid REFERENCES neura.delivery_zonas (id) ON DELETE SET NULL,
  zona_nombre        text,
  referencia         text,
  fecha_entrega      date,
  costo_envio        numeric NOT NULL DEFAULT 0,
  subtotal           numeric NOT NULL DEFAULT 0,
  total              numeric NOT NULL DEFAULT 0,
  metodo_pago        text,
  cobrar_al_entregar boolean NOT NULL DEFAULT false,
  observaciones      text,
  orden_compra_id    uuid,
  venta_id           uuid,
  motivo_cancelacion text,
  idempotency_key    uuid UNIQUE,
  created_by         uuid,
  usuario_nombre     text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empresa_id, numero)
);
CREATE INDEX IF NOT EXISTS idx_pedidos_venta_estado  ON neura.pedidos_venta (empresa_id, estado);
CREATE INDEX IF NOT EXISTS idx_pedidos_venta_creado  ON neura.pedidos_venta (empresa_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pedidos_venta_entrega ON neura.pedidos_venta (empresa_id, fecha_entrega);
CREATE INDEX IF NOT EXISTS idx_pedidos_venta_tel     ON neura.pedidos_venta (cliente_telefono, created_at DESC);

CREATE TABLE IF NOT EXISTS neura.pedido_venta_items (
  id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id            uuid NOT NULL REFERENCES neura.pedidos_venta (id) ON DELETE CASCADE,
  producto_id          uuid,
  producto_nombre      text NOT NULL,
  sku                  text,
  cantidad             numeric NOT NULL CHECK (cantidad > 0),
  precio_unitario      numeric NOT NULL DEFAULT 0 CHECK (precio_unitario >= 0),
  subtotal             numeric NOT NULL DEFAULT 0,
  apto_delivery_rapido boolean NOT NULL DEFAULT false,
  orden                int NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_pedido_venta_items_pedido ON neura.pedido_venta_items (pedido_id);

CREATE TABLE IF NOT EXISTS neura.pedido_venta_eventos (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  pedido_id      uuid NOT NULL REFERENCES neura.pedidos_venta (id) ON DELETE CASCADE,
  estado         text NOT NULL,
  detalle        text,
  usuario_nombre text,
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_pedido_venta_eventos_pedido ON neura.pedido_venta_eventos (pedido_id, created_at);

CREATE TABLE IF NOT EXISTS neura.entregas (
  id                    uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id            uuid NOT NULL,
  pedido_id             uuid NOT NULL UNIQUE REFERENCES neura.pedidos_venta (id) ON DELETE CASCADE,
  estado                text NOT NULL DEFAULT 'pendiente'
                        CHECK (estado IN ('pendiente', 'asignado', 'en_camino', 'entregado', 'no_entregado')),
  fecha                 date,
  repartidor_usuario_id uuid,
  repartidor_nombre     text,
  orden_ruta            int NOT NULL DEFAULT 0,
  intentos              int NOT NULL DEFAULT 0,
  motivo_no_entrega     text,
  cobrado_monto         numeric,
  cobrado_metodo        text,
  entregado_at          timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_entregas_fecha      ON neura.entregas (empresa_id, fecha, estado);
CREATE INDEX IF NOT EXISTS idx_entregas_repartidor ON neura.entregas (repartidor_usuario_id, fecha);

ALTER TABLE neura.delivery_zonas        ENABLE ROW LEVEL SECURITY;
ALTER TABLE neura.delivery_repartidores ENABLE ROW LEVEL SECURITY;
ALTER TABLE neura.delivery_config       ENABLE ROW LEVEL SECURITY;
ALTER TABLE neura.pedidos_venta         ENABLE ROW LEVEL SECURITY;
ALTER TABLE neura.pedido_venta_items    ENABLE ROW LEVEL SECURITY;
ALTER TABLE neura.pedido_venta_eventos  ENABLE ROW LEVEL SECURITY;
ALTER TABLE neura.entregas              ENABLE ROW LEVEL SECURITY;

-- 3) Fecha de entrega sugerida ------------------------------------------------
-- Misma regla que src/lib/delivery/fecha-entrega.ts.
CREATE OR REPLACE FUNCTION neura.delivery_fecha_sugerida(
  p_empresa uuid, p_modalidad text, p_todo_rapido_con_stock boolean
) RETURNS date
LANGUAGE plpgsql STABLE
SET search_path = neura, pg_temp
AS $$
DECLARE
  cfg   neura.delivery_config%ROWTYPE;
  ahora timestamp;
  d     date;
  i     int := 0;
BEGIN
  IF p_modalidad IS DISTINCT FROM 'delivery' THEN RETURN NULL; END IF;
  SELECT * INTO cfg FROM neura.delivery_config WHERE empresa_id = p_empresa;
  IF NOT FOUND THEN
    cfg.regla_activa := false; cfg.hora_corte := '13:00'; cfg.dias_habiles := '{1,2,3,4,5,6}';
    cfg.zona_horaria := 'America/Asuncion';
  END IF;
  ahora := now() AT TIME ZONE cfg.zona_horaria;
  d := ahora::date;
  IF cfg.regla_activa AND p_todo_rapido_con_stock AND ahora::time < cfg.hora_corte
     AND extract(isodow FROM d)::int = ANY (cfg.dias_habiles) THEN
    RETURN d;
  END IF;
  LOOP
    d := d + 1; i := i + 1;
    EXIT WHEN extract(isodow FROM d)::int = ANY (cfg.dias_habiles) OR i > 14;
  END LOOP;
  RETURN d;
END;
$$;

-- 4) Vistas y RPC para el Market ------------------------------------------------
DO $$
BEGIN
  EXECUTE $v$
    CREATE OR REPLACE VIEW neura_market.nm_catalogo AS
    SELECT
      p.id::text                                                          AS id,
      p.sku                                                               AS sku,
      COALESCE(NULLIF(p.marca, ''), '')                                   AS brand,
      p.nombre                                                            AS name,
      p.descripcion_web                                                   AS descripcion,
      p.categoria_web                                                     AS cat,
      p.subcategoria_web                                                  AS sub,
      p.precio_venta::numeric                                             AS price,
      p.stock_actual::numeric                                             AS stock,
      p.destacado                                                         AS destacado,
      COALESCE(
        NULLIF(p.foto_portada_url, ''),
        CASE WHEN NULLIF(p.imagen_path, '') IS NOT NULL
          THEN 'https://api.neura.com.py/storage/v1/object/public/productos-imagenes/' || p.imagen_path
        END,
        NULLIF(p.imagen_url, '')
      )                                                                   AS portada,
      p.foto_portada_path                                                 AS portada_path,
      COALESCE(p.galeria, '[]'::jsonb)                                    AS galeria,
      p.slug                                                              AS slug,
      p.unidad_medida                                                     AS unidad_medida,
      (p.activo AND p.publicado_web)                                      AS active,
      p.created_at                                                        AS added,
      p.updated_at                                                        AS updated_at,
      p.apto_delivery_rapido                                              AS delivery_rapido
    FROM neura.productos p
    WHERE p.publicado_web = true
      AND COALESCE(p.activo, true) = true
  $v$;
END;
$$;
GRANT SELECT ON neura_market.nm_catalogo TO anon, authenticated;

CREATE OR REPLACE VIEW neura_market.nm_delivery_zonas AS
SELECT z.id, z.nombre, z.costo, z.orden
  FROM neura.delivery_zonas z
  JOIN neura.empresas e ON e.id = z.empresa_id AND e.data_schema = 'neura'
 WHERE z.activa;
GRANT SELECT ON neura_market.nm_delivery_zonas TO anon, authenticated;

CREATE OR REPLACE VIEW neura_market.nm_delivery_config AS
SELECT c.regla_activa, c.hora_corte, c.dias_habiles
  FROM neura.delivery_config c
  JOIN neura.empresas e ON e.id = c.empresa_id AND e.data_schema = 'neura';
GRANT SELECT ON neura_market.nm_delivery_config TO anon, authenticated;

-- Pedido de la tienda: los precios y el costo de envío se recalculan acá (lo que
-- mande el navegador no cuenta). Escribe el pedido del Market y el de la bandeja.
CREATE OR REPLACE FUNCTION neura_market.crear_pedido(p jsonb) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = neura_market, neura, pg_temp
AS $$
DECLARE
  v_emp       uuid;
  v_nombre    text := left(btrim(coalesce(p->>'nombre', '')), 80);
  v_apellido  text := left(btrim(coalesce(p->>'apellido', '')), 80);
  v_tel_raw   text := left(btrim(coalesce(p->>'telefono', '')), 30);
  v_tel       text;
  v_email     text := nullif(left(lower(btrim(coalesce(p->>'email', ''))), 120), '');
  v_modo_in   text := lower(coalesce(p->>'modalidad', p->>'modo', 'retiro'));
  v_modalidad text;
  v_dir       text := nullif(left(btrim(coalesce(p->>'direccion', p->>'dir', '')), 300), '');
  v_ciudad    text := nullif(left(btrim(coalesce(p->>'ciudad', '')), 80), '');
  v_zona_txt  text := nullif(left(btrim(coalesce(p->>'zona', '')), 80), '');
  v_ref       text := nullif(left(btrim(coalesce(p->>'referencia', '')), 300), '');
  v_obs       text := nullif(left(btrim(coalesce(p->>'observaciones', p->>'obs', '')), 1000), '');
  v_pago      text := nullif(left(btrim(coalesce(p->>'pago', '')), 40), '');
  v_codigo    text := upper(coalesce(p->>'codigo', ''));
  v_items     jsonb := coalesce(p->'items', '[]'::jsonb);
  v_zona      neura.delivery_zonas%ROWTYPE;
  v_costo     numeric := 0;
  v_subtotal  numeric := 0;
  v_todo_rap  boolean := true;
  v_fecha     date;
  v_numero    int;
  v_cliente   uuid;
  v_nm_id     bigint;
  v_pv_id     uuid;
  r           record;
  prod        record;
  v_orden     int := 0;
BEGIN
  SELECT id INTO v_emp FROM neura.empresas WHERE data_schema = 'neura';
  IF v_emp IS NULL THEN RAISE EXCEPTION 'Tienda no disponible'; END IF;

  IF v_nombre = '' THEN RAISE EXCEPTION 'Ingresá tu nombre.'; END IF;
  v_tel := regexp_replace(v_tel_raw, '\D', '', 'g');
  IF length(v_tel) < 9 OR length(v_tel) > 15 THEN RAISE EXCEPTION 'Ingresá un número de WhatsApp válido.'; END IF;
  IF v_tel !~ '^595' THEN v_tel := '595' || regexp_replace(v_tel, '^0+', ''); END IF;

  v_modalidad := CASE WHEN v_modo_in IN ('delivery', 'envio') THEN 'delivery' ELSE 'retiro' END;
  IF v_modalidad = 'delivery' AND v_dir IS NULL THEN RAISE EXCEPTION 'Ingresá la dirección de entrega.'; END IF;

  IF jsonb_typeof(v_items) <> 'array' OR jsonb_array_length(v_items) < 1 THEN RAISE EXCEPTION 'Tu carrito está vacío.'; END IF;
  IF jsonb_array_length(v_items) > 50 THEN RAISE EXCEPTION 'El pedido tiene demasiados productos.'; END IF;

  IF (SELECT count(*) FROM neura.pedidos_venta
       WHERE origen = 'web' AND cliente_telefono = v_tel AND created_at > now() - interval '1 hour') >= 5 THEN
    RAISE EXCEPTION 'Recibimos varios pedidos seguidos desde este número. Esperá un momento o escribinos por WhatsApp.';
  END IF;

  -- Ítems: agrupados por producto, precio y stock desde la base.
  CREATE TEMP TABLE IF NOT EXISTS _nm_items (
    producto_id uuid, nombre text, marca text, sku text, variante text,
    cantidad int, precio numeric, rapido boolean, con_stock boolean, orden int
  ) ON COMMIT DROP;
  TRUNCATE _nm_items;

  FOR r IN
    SELECT x->>'id' AS id, max(left(coalesce(x->>'variante', ''), 80)) AS variante,
           sum(CASE WHEN (x->>'cantidad') ~ '^\d{1,3}$' THEN (x->>'cantidad')::int ELSE 0 END) AS cantidad,
           min(ord) AS ord
      FROM jsonb_array_elements(v_items) WITH ORDINALITY AS t(x, ord)
     GROUP BY x->>'id'
     ORDER BY min(ord)
  LOOP
    IF r.id IS NULL OR r.id !~* '^[0-9a-f-]{36}$' THEN RAISE EXCEPTION 'Hay un producto que ya no está disponible.'; END IF;
    IF r.cantidad < 1 OR r.cantidad > 99 THEN RAISE EXCEPTION 'Revisá las cantidades del carrito.'; END IF;
    SELECT pr.id, pr.nombre, pr.marca, pr.sku, round(coalesce(pr.precio_venta, 0)) AS precio,
           coalesce(pr.stock_actual, 0) AS stock, pr.apto_delivery_rapido AS rapido
      INTO prod
      FROM neura.productos pr
     WHERE pr.id = r.id::uuid AND pr.empresa_id = v_emp
       AND pr.publicado_web AND coalesce(pr.activo, true);
    IF NOT FOUND THEN RAISE EXCEPTION 'Hay un producto que ya no está disponible.'; END IF;
    -- Sin stock no se rechaza: se pide al proveedor (Fastrax) y la fecha pasa al próximo día hábil.
    v_orden := v_orden + 1;
    INSERT INTO _nm_items VALUES (prod.id, prod.nombre, prod.marca, prod.sku, nullif(r.variante, ''),
                                  r.cantidad, prod.precio, prod.rapido, prod.stock >= r.cantidad, v_orden);
    v_subtotal := v_subtotal + prod.precio * r.cantidad;
    v_todo_rap := v_todo_rap AND prod.rapido AND prod.stock >= r.cantidad;
  END LOOP;

  IF v_modalidad = 'delivery' THEN
    IF (p->>'zona_id') ~* '^[0-9a-f-]{36}$' THEN
      SELECT * INTO v_zona FROM neura.delivery_zonas
       WHERE id = (p->>'zona_id')::uuid AND empresa_id = v_emp AND activa;
    END IF;
    IF v_zona.id IS NULL AND v_zona_txt IS NOT NULL THEN
      SELECT * INTO v_zona FROM neura.delivery_zonas
       WHERE empresa_id = v_emp AND activa AND lower(nombre) = lower(v_zona_txt)
       LIMIT 1;
    END IF;
    v_costo := coalesce(v_zona.costo, 0);
  ELSE
    v_zona_txt := NULL;
  END IF;

  v_fecha := neura.delivery_fecha_sugerida(v_emp, v_modalidad, v_todo_rap);

  IF v_codigo !~ '^NM-\d{6}-[A-Z0-9]{4}$' OR EXISTS (SELECT 1 FROM neura_market.nm_pedidos WHERE codigo = v_codigo) THEN
    v_codigo := 'NM-' || to_char(now() AT TIME ZONE 'America/Asuncion', 'YYMMDD') || '-'
                || upper(substr(md5(random()::text || clock_timestamp()::text), 1, 4));
  END IF;

  INSERT INTO neura_market.nm_pedidos (codigo, usuario, estado, total, modo, ciudad, zona, dir, obs, pago, cliente)
  VALUES (v_codigo, auth.uid(), 'Recibido', (v_subtotal + v_costo)::bigint,
          CASE WHEN v_modalidad = 'delivery' THEN 'envio' ELSE 'retiro' END,
          v_ciudad, coalesce(v_zona.nombre, v_zona_txt), v_dir, v_obs, v_pago,
          jsonb_build_object('nombre', v_nombre, 'apellido', v_apellido, 'wa', '+' || v_tel, 'email', v_email))
  RETURNING id INTO v_nm_id;

  INSERT INTO neura_market.nm_pedido_items (pedido, producto, nombre, marca, variante, precio, cantidad)
  SELECT v_nm_id, producto_id::text, nombre, marca, variante, precio::bigint, cantidad
    FROM _nm_items ORDER BY orden;

  SELECT c.id INTO v_cliente
    FROM neura.clientes c
   WHERE c.empresa_id = v_emp AND c.deleted_at IS NULL
     AND (
       (length(regexp_replace(coalesce(c.telefono, ''), '\D', '', 'g')) >= 9
        AND right(regexp_replace(c.telefono, '\D', '', 'g'), 9) = right(v_tel, 9))
       OR (v_email IS NOT NULL AND lower(c.email) = v_email)
     )
   ORDER BY c.created_at
   LIMIT 1;

  PERFORM pg_advisory_xact_lock(hashtext('pedidos_venta:' || v_emp::text));
  SELECT coalesce(max(numero), 0) + 1 INTO v_numero FROM neura.pedidos_venta WHERE empresa_id = v_emp;

  INSERT INTO neura.pedidos_venta (
    empresa_id, numero, origen, nm_pedido_id, codigo_web, estado, cliente_id, cliente_nombre,
    cliente_telefono, cliente_email, modalidad, direccion, ciudad, zona_id, zona_nombre, referencia,
    fecha_entrega, costo_envio, subtotal, total, metodo_pago, observaciones, usuario_nombre
  ) VALUES (
    v_emp, v_numero, 'web', v_nm_id, v_codigo, 'nuevo', v_cliente, btrim(v_nombre || ' ' || v_apellido),
    v_tel, v_email, v_modalidad, v_dir, v_ciudad, v_zona.id, coalesce(v_zona.nombre, v_zona_txt), v_ref,
    v_fecha, v_costo, v_subtotal, v_subtotal + v_costo, v_pago, v_obs, 'Neura Market'
  ) RETURNING id INTO v_pv_id;

  INSERT INTO neura.pedido_venta_items (pedido_id, producto_id, producto_nombre, sku, cantidad, precio_unitario, subtotal, apto_delivery_rapido, orden)
  SELECT v_pv_id, producto_id, nombre, sku, cantidad, precio, precio * cantidad, rapido, orden FROM _nm_items;

  INSERT INTO neura.pedido_venta_eventos (pedido_id, estado, detalle, usuario_nombre)
  VALUES (v_pv_id, 'nuevo', 'Pedido recibido desde la web (' || v_codigo || ')', 'Neura Market');

  RETURN jsonb_build_object('codigo', v_codigo, 'numero', v_numero, 'total', v_subtotal + v_costo,
                            'costo_envio', v_costo, 'fecha_entrega', v_fecha);
END;
$$;

REVOKE ALL ON FUNCTION neura_market.crear_pedido(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION neura_market.crear_pedido(jsonb) TO anon, authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
