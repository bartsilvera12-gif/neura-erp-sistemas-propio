-- Sábados: el delivery sale solo hasta el mediodía y solo con productos chicos.
-- "Producto chico" = productos.apto_delivery_rapido. Si el pedido tiene algún producto grande,
-- el sábado no cuenta como día de entrega (pasa al siguiente día hábil).

ALTER TABLE neura.delivery_config
  ADD COLUMN IF NOT EXISTS sabado_solo_chicos boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS sabado_hasta time NOT NULL DEFAULT '12:00';

CREATE OR REPLACE FUNCTION neura.delivery_fecha_sugerida(
  p_empresa uuid, p_modalidad text, p_todo_rapido_con_stock boolean, p_todo_chico boolean
)
 RETURNS date
 LANGUAGE plpgsql
 STABLE
 SET search_path TO 'neura', 'pg_temp'
AS $function$
DECLARE
  cfg   neura.delivery_config%ROWTYPE;
  ahora timestamp;
  d     date;
  corte time;
  i     int := 0;
BEGIN
  IF p_modalidad IS DISTINCT FROM 'delivery' THEN RETURN NULL; END IF;
  SELECT * INTO cfg FROM neura.delivery_config WHERE empresa_id = p_empresa;
  IF NOT FOUND THEN
    cfg.regla_activa := false; cfg.hora_corte := '13:00'; cfg.dias_habiles := '{1,2,3,4,5,6}';
    cfg.zona_horaria := 'America/Asuncion'; cfg.sabado_solo_chicos := true; cfg.sabado_hasta := '12:00';
  END IF;
  ahora := now() AT TIME ZONE cfg.zona_horaria;
  d := ahora::date;
  corte := cfg.hora_corte;
  IF extract(isodow FROM d)::int = 6 AND cfg.sabado_solo_chicos THEN
    corte := least(cfg.hora_corte, cfg.sabado_hasta);
  END IF;
  IF cfg.regla_activa AND p_todo_rapido_con_stock AND ahora::time < corte
     AND extract(isodow FROM d)::int = ANY (cfg.dias_habiles)
     AND (extract(isodow FROM d)::int <> 6 OR NOT cfg.sabado_solo_chicos OR coalesce(p_todo_chico, false)) THEN
    RETURN d;
  END IF;
  LOOP
    d := d + 1; i := i + 1;
    EXIT WHEN i > 14 OR (extract(isodow FROM d)::int = ANY (cfg.dias_habiles)
      AND (extract(isodow FROM d)::int <> 6 OR NOT cfg.sabado_solo_chicos OR coalesce(p_todo_chico, false)));
  END LOOP;
  RETURN d;
END;
$function$;

-- La versión de 3 argumentos queda por compatibilidad: "todo rápido con stock" implica "todo chico".
CREATE OR REPLACE FUNCTION neura.delivery_fecha_sugerida(p_empresa uuid, p_modalidad text, p_todo_rapido_con_stock boolean)
 RETURNS date
 LANGUAGE sql
 STABLE
 SET search_path TO 'neura', 'pg_temp'
AS $function$
  SELECT neura.delivery_fecha_sugerida(p_empresa, p_modalidad, p_todo_rapido_con_stock, p_todo_rapido_con_stock);
$function$;

-- Pedidos de la web: calcula también "todo chico" (sin mirar stock) para la regla del sábado.
CREATE OR REPLACE FUNCTION neura_market.crear_pedido(p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'neura_market', 'neura', 'pg_temp'
AS $function$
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
  v_todo_chico boolean := true;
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
    v_todo_chico := v_todo_chico AND prod.rapido;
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

  v_fecha := neura.delivery_fecha_sugerida(v_emp, v_modalidad, v_todo_rap, v_todo_chico);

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
$function$;

NOTIFY pgrst, 'reload schema';
