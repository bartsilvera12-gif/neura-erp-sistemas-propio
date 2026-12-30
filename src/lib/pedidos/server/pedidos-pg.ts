/**
 * Pedidos de venta (bandeja de Ventas → Pedidos) sobre `neura.pedidos_venta`.
 *
 * Los pedidos llegan de dos lados: cargados en el ERP (origen 'erp') o desde la web
 * del Market (origen 'web', vía `neura_market.crear_pedido`). Cada cambio de estado
 * deja un evento y, si el pedido vino de la web, refleja el estado en `nm_pedidos`
 * para que el cliente lo vea en "Mis pedidos".
 */
import type { Pool, PoolClient } from "pg";
import { ErrorV2, enTransaccion, esUuid } from "@/lib/erp2/server";
import { createOrden } from "@/lib/ordenes/server/ordenes-pg";
import { asignarVendedorQueCierra } from "@/lib/neura-market/ventas-comision";
import { ligarPresupuestoAPedido, resolverVendedor } from "@/lib/presupuestos/server/presupuestos-pg";
import { CONFIG_DELIVERY_DEFAULT, fechaEntregaSugerida, type ConfigDelivery } from "@/lib/delivery/fecha-entrega";

export type EstadoPedido = "nuevo" | "confirmado" | "pedido_proveedor" | "listo" | "entregado" | "facturado" | "cancelado";
export type Modalidad = "retiro" | "delivery";

export interface Quien {
  empresaId: string;
  usuarioId: string;
  nombre: string;
}

export const ESTADOS_PEDIDO: EstadoPedido[] = ["nuevo", "confirmado", "pedido_proveedor", "listo", "entregado", "facturado", "cancelado"];

/** Transiciones manuales. La entrega de un delivery llega por la hoja de ruta (entregas). */
const TRANSICIONES: Record<EstadoPedido, EstadoPedido[]> = {
  nuevo: ["confirmado", "cancelado"],
  confirmado: ["pedido_proveedor", "listo", "cancelado"],
  pedido_proveedor: ["listo", "cancelado"],
  listo: ["entregado", "cancelado"],
  // "facturado" no es manual: lo deja la venta de Caja ("Cobrar en caja"), ligada al pedido.
  entregado: [],
  facturado: [],
  cancelado: [],
};

export function transicionesPosibles(estado: EstadoPedido, modalidad: Modalidad): EstadoPedido[] {
  const t = TRANSICIONES[estado] ?? [];
  // Un delivery "listo" se marca entregado desde la hoja de ruta, no a mano.
  return modalidad === "delivery" && estado === "listo" ? t.filter((e) => e !== "entregado") : t;
}

/** Estado que ve el cliente en la web (nm_pedidos.estado). */
export function etiquetaWeb(estado: EstadoPedido | "en_camino", modalidad: Modalidad): string {
  switch (estado) {
    case "nuevo": return "Recibido";
    case "confirmado": return "Confirmado";
    case "pedido_proveedor": return "En preparación";
    case "listo": return modalidad === "delivery" ? "Listo para enviar" : "Listo para retirar";
    case "en_camino": return "En camino";
    case "entregado":
    case "facturado": return "Entregado";
    case "cancelado": return "Cancelado";
  }
}

const COLS = `p.id, p.numero, p.origen, p.nm_pedido_id, p.codigo_web, p.estado, p.cliente_id, p.cliente_nombre,
  p.cliente_telefono, p.cliente_email, p.cliente_documento, p.modalidad, p.direccion, p.ciudad, p.zona_id, p.zona_nombre,
  p.referencia, to_char(p.fecha_entrega, 'YYYY-MM-DD') AS fecha_entrega, p.costo_envio::float AS costo_envio,
  p.subtotal::float AS subtotal, p.total::float AS total, p.metodo_pago, p.cobrar_al_entregar, p.observaciones,
  p.orden_compra_id, p.venta_id, p.vendedor_usuario_id, p.motivo_cancelacion, p.usuario_nombre, p.created_at, p.updated_at`;

export interface FiltrosPedidos {
  estado?: string | null;
  origen?: string | null;
  texto?: string | null;
  desde?: string | null;
  hasta?: string | null;
  limite?: number;
}

const esFecha = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);

/**
 * ¿Está respondiendo la API de Fastrax? Se deduce de la sincronización de precios y stock (corre cada
 * 30 min y toca todos los productos de Fastrax): si en las últimas 2 horas no se actualizaron al menos 50
 * (una venta suelta también toca el stock de un producto, por eso no alcanza con mirar el último), la API
 * está caída. Mientras esté caída, "Pedir a Fastrax" deja de ser obligatorio para cobrar (decisión de
 * Alan, 30-dic-2026); apenas vuelve a sincronizar, vuelve a ser obligatorio solo.
 */
const cacheFastrax = new Map<string, { at: number; arriba: boolean }>();
export async function fastraxDisponible(pool: Pool | PoolClient, empresaId: string): Promise<boolean> {
  const c = cacheFastrax.get(empresaId);
  if (c && Date.now() - c.at < 60_000) return c.arriba;
  let arriba = true;
  try {
    const { rows } = await pool.query<{ arriba: boolean | null }>(
      `SELECT count(*) FILTER (WHERE updated_at > now() - interval '120 minutes') >= 50 AS arriba FROM neura.productos WHERE empresa_id = $1::uuid AND sku ~ '^[0-9]+$'`,
      [empresaId]
    );
    arriba = rows[0]?.arriba !== false;
  } catch { arriba = true; }
  cacheFastrax.set(empresaId, { at: Date.now(), arriba });
  return arriba;
}

export async function listarPedidos(pool: Pool, empresaId: string, f: FiltrosPedidos) {
  const ftxArriba = await fastraxDisponible(pool, empresaId);
  const where = ["p.empresa_id = $1::uuid"];
  const args: unknown[] = [empresaId];
  const arg = (v: unknown) => { args.push(v); return `$${args.length}`; };
  if (f.estado && (ESTADOS_PEDIDO as string[]).includes(f.estado)) where.push(`p.estado = ${arg(f.estado)}`);
  if (f.origen === "web" || f.origen === "erp") where.push(`p.origen = ${arg(f.origen)}`);
  if (esFecha(f.desde)) where.push(`p.created_at >= (${arg(f.desde)}::date::timestamp AT TIME ZONE 'America/Asuncion')`);
  if (esFecha(f.hasta)) where.push(`p.created_at < ((${arg(f.hasta)}::date + 1)::timestamp AT TIME ZONE 'America/Asuncion')`);
  const texto = (f.texto ?? "").trim().slice(0, 80);
  if (texto) {
    const like = arg(`%${texto}%`);
    where.push(`(p.cliente_nombre ILIKE ${like} OR p.cliente_telefono ILIKE ${like} OR p.codigo_web ILIKE ${like}
                 OR p.numero::text = ${arg(texto.replace(/^#/, ""))} OR p.direccion ILIKE ${like})`);
  }
  const limite = Math.min(Math.max(Number(f.limite) || 200, 1), 500);
  const { rows } = await pool.query(
    `SELECT ${COLS}, (SELECT count(*)::int FROM neura.pedido_venta_items i WHERE i.pedido_id = p.id) AS items,
            (SELECT i.producto_nombre FROM neura.pedido_venta_items i WHERE i.pedido_id = p.id ORDER BY i.orden, i.producto_nombre LIMIT 1) AS primer_producto,
            -- Hasta 2 fotos de los productos del pedido, para la lista.
            ARRAY(SELECT f.foto FROM (SELECT COALESCE(NULLIF(pr.foto_portada_url, ''), CASE WHEN NULLIF(pr.imagen_path, '') IS NOT NULL THEN 'https://api.neura.com.py/storage/v1/object/public/productos-imagenes/' || pr.imagen_path END, NULLIF(pr.imagen_url, '')) AS foto, i.orden
                                        FROM neura.pedido_venta_items i JOIN neura.productos pr ON pr.id = i.producto_id
                                       WHERE i.pedido_id = p.id) f
                   WHERE f.foto IS NOT NULL ORDER BY f.orden LIMIT 2) AS fotos,
            e.estado AS entrega_estado, e.repartidor_nombre,
            fx.estado AS fastrax_estado, fx.fastrax_pedido_id, fx.sit_fastrax AS fastrax_sit, fx.ultimo_error AS fastrax_error,
            (${ftxArriba ? "true" : "false"} AND p.orden_compra_id IS NULL AND p.venta_id IS NULL AND p.estado IN ('nuevo', 'confirmado', 'listo') AND EXISTS (SELECT 1 FROM neura.pedido_venta_items fi WHERE fi.pedido_id = p.id AND trim(COALESCE(fi.sku, '')) ~* '^([0-9]+|FTX-.*)$')) AS falta_pedir_fastrax,
            (${ftxArriba ? "false" : "true"} AND p.orden_compra_id IS NULL AND p.venta_id IS NULL AND p.estado IN ('nuevo', 'confirmado', 'listo') AND EXISTS (SELECT 1 FROM neura.pedido_venta_items fi WHERE fi.pedido_id = p.id AND trim(COALESCE(fi.sku, '')) ~* '^([0-9]+|FTX-.*)$')) AS fastrax_caido
       FROM neura.pedidos_venta p
       LEFT JOIN neura.entregas e ON e.pedido_id = p.id
       LEFT JOIN neura.pedido_fastrax_envios fx ON fx.pedido_id = p.id
      WHERE ${where.join(" AND ")}
      ORDER BY p.created_at DESC
      LIMIT ${limite}`,
    args
  );
  // Conteo por estado (sin el filtro de estado) para los chips.
  const sinEstado = where.filter((w) => !w.startsWith("p.estado ="));
  const { rows: conteo } = await pool.query<{ estado: string; n: number }>(
    `SELECT p.estado, count(*)::int AS n FROM neura.pedidos_venta p WHERE ${sinEstado.join(" AND ")} GROUP BY p.estado`,
    args
  );
  return { pedidos: rows, conteo: Object.fromEntries(conteo.map((c) => [c.estado, c.n])) };
}

export async function unPedido(pool: Pool | PoolClient, empresaId: string, id: string) {
  if (!esUuid(id)) throw new ErrorV2("Pedido no encontrado", 404);
  const { rows } = await pool.query(`SELECT ${COLS} FROM neura.pedidos_venta p WHERE p.id = $1::uuid AND p.empresa_id = $2::uuid`, [id, empresaId]);
  const pedido = rows[0];
  if (!pedido) throw new ErrorV2("Pedido no encontrado", 404);
  const [items, eventos, entrega, oc, fastrax, presupuesto, vendedor, comision] = await Promise.all([
    pool.query(
      `SELECT i.id, i.producto_id, i.producto_nombre, i.sku, i.cantidad::float AS cantidad,
              i.precio_unitario::float AS precio_unitario, i.subtotal::float AS subtotal, i.apto_delivery_rapido,
              COALESCE(pr.stock_actual, 0)::float AS stock_actual, COALESCE(pr.precio_venta, 0)::float AS precio_venta, COALESCE(NULLIF(pr.foto_portada_url, ''), CASE WHEN NULLIF(pr.imagen_path, '') IS NOT NULL THEN 'https://api.neura.com.py/storage/v1/object/public/productos-imagenes/' || pr.imagen_path END, NULLIF(pr.imagen_url, '')) AS foto
         FROM neura.pedido_venta_items i
         LEFT JOIN neura.productos pr ON pr.id = i.producto_id
        WHERE i.pedido_id = $1::uuid ORDER BY i.orden, i.producto_nombre`,
      [id]
    ),
    pool.query(`SELECT id, estado, detalle, usuario_nombre, created_at FROM neura.pedido_venta_eventos WHERE pedido_id = $1::uuid ORDER BY created_at`, [id]),
    pool.query(
      `SELECT id, estado, to_char(fecha, 'YYYY-MM-DD') AS fecha, repartidor_usuario_id, repartidor_nombre, orden_ruta, intentos,
              motivo_no_entrega, cobrado_monto::float AS cobrado_monto, cobrado_metodo, entregado_at
         FROM neura.entregas WHERE pedido_id = $1::uuid`,
      [id]
    ),
    pedido.orden_compra_id
      ? pool.query(`SELECT id, numero, estado FROM neura.ordenes_compra WHERE id = $1::uuid`, [pedido.orden_compra_id])
      : Promise.resolve({ rows: [] as unknown[] }),
    pool.query(
      `SELECT estado, codigo, fastrax_pedido_id, sit_fastrax, ultimo_error, solicitado_nombre, solicitado_at, enviado_at
         FROM neura.pedido_fastrax_envios WHERE pedido_id = $1::uuid`,
      [id]
    ),
    pool.query(`SELECT id, numero FROM neura.presupuestos_venta WHERE pedido_id = $1::uuid LIMIT 1`, [id]),
    pool.query(`SELECT u.nombre FROM neura.pedidos_venta pv JOIN neura.usuarios u ON u.id = pv.vendedor_usuario_id WHERE pv.id = $1::uuid`, [id]),
    pedido.venta_id
      ? pool.query(`SELECT vendedor_nombre, monto::float AS monto, base::float AS base FROM neura.comisiones_venta WHERE venta_id = $1::uuid AND estado = 'vigente'`, [pedido.venta_id])
      : Promise.resolve({ rows: [] as unknown[] }),
  ]);
  // Regla: con productos de Fastrax no se cobra hasta que se haya pedido a Fastrax.
  // (Un pedido ya entregado no se traba: la mercadería ya se consiguió.)
  // Excepción: si la API de Fastrax está caída no se puede pedir, así que no traba el cobro.
  const sinPedirFastrax = !pedido.orden_compra_id && !pedido.venta_id && ["nuevo", "confirmado", "listo"].includes(pedido.estado)
    && items.rows.some((i) => esSkuFastrax(i.sku));
  const ftxArriba = sinPedirFastrax ? await fastraxDisponible(pool, empresaId) : true;
  const faltaFastrax = sinPedirFastrax && ftxArriba;
  return {
    ...pedido,
    fastrax_caido: sinPedirFastrax && !ftxArriba,
    falta_pedir_fastrax: faltaFastrax,
    puede_editar: !motivoNoEditable(pedido),
    items: items.rows,
    eventos: eventos.rows,
    entrega: entrega.rows[0] ?? null,
    orden_compra: oc.rows[0] ?? null,
    fastrax: fastrax.rows[0] ?? null,
    presupuesto: presupuesto.rows[0] ?? null,
    vendedor_nombre: (vendedor.rows[0]?.nombre as string | undefined) ?? null,
    comision: comision.rows[0] ?? null,
    transiciones: transicionesPosibles(pedido.estado, pedido.modalidad),
    puede_cobrar: puedeCobrarse(pedido) && !faltaFastrax,
    puede_pedir_proveedor:
      // También en "listo": si se marcó listo sin pedir, todavía se puede pedir (vuelve a "Pedido al proveedor").
      ["confirmado", "listo"].includes(pedido.estado) && !pedido.venta_id && !pedido.orden_compra_id && items.rows.some((i) => esSkuFastrax(i.sku)),
    productos_fastrax: items.rows.filter((i) => esSkuApiFastrax(i.sku)).length,
  };
}

export async function configDelivery(pool: Pool | PoolClient, empresaId: string): Promise<ConfigDelivery> {
  const { rows } = await pool.query(
    `SELECT regla_activa, to_char(hora_corte, 'HH24:MI') AS hora_corte, dias_habiles, zona_horaria,
            sabado_solo_chicos, to_char(sabado_hasta, 'HH24:MI') AS sabado_hasta
       FROM neura.delivery_config WHERE empresa_id = $1::uuid`,
    [empresaId]
  );
  return rows[0] ? { ...CONFIG_DELIVERY_DEFAULT, ...rows[0] } : CONFIG_DELIVERY_DEFAULT;
}

const txt = (v: unknown, max: number) => {
  const s = v === null || v === undefined ? "" : String(v).trim().slice(0, max);
  return s || null;
};

/** Alta manual desde el ERP (origen 'erp'). Idempotente por `idempotency_key`. */
export async function crearPedido(pool: Pool, q: Quien, b: Record<string, unknown>) {
  const idem = esUuid(b.idempotency_key) ? (b.idempotency_key as string) : null;
  if (idem) {
    const { rows } = await pool.query(`SELECT id, numero FROM neura.pedidos_venta WHERE idempotency_key = $1::uuid AND empresa_id = $2::uuid`, [idem, q.empresaId]);
    if (rows[0]) return rows[0] as { id: string; numero: number };
  }
  const modalidad: Modalidad = b.modalidad === "delivery" ? "delivery" : "retiro";
  const itemsIn = Array.isArray(b.items) ? (b.items as Record<string, unknown>[]) : [];
  if (itemsIn.length === 0) throw new ErrorV2("Agregá al menos un producto");
  if (itemsIn.length > 100) throw new ErrorV2("Demasiados productos en un pedido");

  return enTransaccion(pool, async (c) => {
    const { cliente, items, subtotal, zona, costoEnvio, direccion, fecha } = await prepararPedido(c, q, b);

    await c.query(`SELECT pg_advisory_xact_lock(hashtext('pedidos_venta:' || $1::text))`, [q.empresaId]);
    const { rows: num } = await c.query<{ n: number }>(`SELECT COALESCE(max(numero), 0)::int + 1 AS n FROM neura.pedidos_venta WHERE empresa_id = $1::uuid`, [q.empresaId]);
    const numero = num[0].n;
    const { rows } = await c.query<{ id: string }>(
      `INSERT INTO neura.pedidos_venta (empresa_id, numero, origen, estado, cliente_id, cliente_nombre, cliente_telefono, cliente_email,
         cliente_documento, modalidad, direccion, ciudad, zona_id, zona_nombre, referencia, fecha_entrega, costo_envio, subtotal, total,
         metodo_pago, cobrar_al_entregar, observaciones, idempotency_key, created_by, usuario_nombre, vendedor_usuario_id)
       VALUES ($1::uuid, $2, 'erp', 'nuevo', $3::uuid, $4, $5, $6, $7, $8, $9, $10, $11::uuid, $12, $13, $14::date, $15, $16, $17,
         $18, $19, $20, $21::uuid, $22::uuid, $23,
         -- Vendedor: el elegido por un administrador, el del presupuesto del que nace o quien lo carga (ver resolverVendedor).
         $24::uuid)
       RETURNING id`,
      [q.empresaId, numero, cliente.id, cliente.nombre, cliente.telefono, cliente.email, cliente.documento, modalidad,
       modalidad === "delivery" ? direccion : null, txt(b.ciudad, 80), zona?.id ?? null, zona?.nombre ?? null, txt(b.referencia, 300),
       fecha, costoEnvio, subtotal, subtotal + costoEnvio, txt(b.metodo_pago, 40), b.cobrar_al_entregar === true,
       txt(b.observaciones, 1000), idem, esUuid(q.usuarioId) ? q.usuarioId : null, q.nombre,
       (await resolverVendedor(c, q, b))?.id ?? null]
    );
    const id = rows[0].id;
    for (const it of items) {
      await c.query(
        `INSERT INTO neura.pedido_venta_items (pedido_id, producto_id, producto_nombre, sku, cantidad, precio_unitario, subtotal, apto_delivery_rapido, orden)
         VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9)`,
        [id, it.producto_id, it.producto_nombre, it.sku, it.cantidad, it.precio, it.subtotal, it.apto, it.orden]
      );
    }
    await c.query(
      `INSERT INTO neura.pedido_venta_eventos (pedido_id, estado, detalle, usuario_nombre) VALUES ($1::uuid, 'nuevo', 'Pedido cargado en el sistema', $2)`,
      [id, q.nombre]
    );
    // Nace de un presupuesto: queda ligado (si ya se había convertido, no se crea el pedido).
    if (esUuid(b.presupuesto_id)) await ligarPresupuestoAPedido(c, q, b.presupuesto_id, id, numero);
    return { id, numero };
  });
}

/** Valida y arma lo que se guarda de un pedido (cliente, ítems, envío y fecha). Lo usan crear y editar. */
async function prepararPedido(c: PoolClient, q: Quien, b: Record<string, unknown>) {
  const modalidad: Modalidad = b.modalidad === "delivery" ? "delivery" : "retiro";
  const itemsIn = Array.isArray(b.items) ? (b.items as Record<string, unknown>[]) : [];
  if (itemsIn.length === 0) throw new ErrorV2("Agregá al menos un producto");
  if (itemsIn.length > 100) throw new ErrorV2("Demasiados productos en un pedido");
  {
    // Cliente: uno existente o nombre/teléfono libres.
    let cliente: { id: string | null; nombre: string | null; telefono: string | null; email: string | null; documento: string | null } = {
      id: null, nombre: txt(b.cliente_nombre, 120), telefono: txt(b.cliente_telefono, 30), email: txt(b.cliente_email, 120), documento: txt(b.cliente_documento, 30),
    };
    if (esUuid(b.cliente_id)) {
      const { rows } = await c.query(
        `SELECT id, COALESCE(NULLIF(razon_social, ''), NULLIF(nombre, ''), nombre_contacto) AS nombre, telefono, email,
                COALESCE(NULLIF(ruc_factura, ''), NULLIF(ruc, ''), documento) AS documento
           FROM neura.clientes WHERE id = $1::uuid AND empresa_id = $2::uuid AND deleted_at IS NULL`,
        [b.cliente_id, q.empresaId]
      );
      if (!rows[0]) throw new ErrorV2("Cliente no encontrado");
      cliente = {
        id: rows[0].id,
        nombre: cliente.nombre ?? rows[0].nombre,
        telefono: cliente.telefono ?? rows[0].telefono,
        email: cliente.email ?? rows[0].email,
        documento: cliente.documento ?? rows[0].documento,
      };
    }
    if (!cliente.nombre) throw new ErrorV2("Indicá el cliente o su nombre");
    // Cliente nuevo (no elegido de la lista): el teléfono es obligatorio, para poder avisarle.
    if (!cliente.id && (cliente.telefono ?? "").replace(/\D/g, "").length < 6) throw new ErrorV2("Cargá el teléfono del cliente nuevo");

    // Ítems: el producto se valida contra el inventario; el precio es editable.
    const ids = itemsIn.map((i) => i.producto_id).filter(esUuid);
    const { rows: prods } = await c.query(
      `SELECT id, nombre, sku, COALESCE(precio_venta, 0)::float AS precio_venta, COALESCE(stock_actual, 0)::float AS stock_actual,
              apto_delivery_rapido
         FROM neura.productos WHERE empresa_id = $1::uuid AND id = ANY($2::uuid[])`,
      [q.empresaId, ids]
    );
    const porId = new Map(prods.map((p) => [p.id as string, p]));
    const items = itemsIn.map((it, i) => {
      const p = esUuid(it.producto_id) ? porId.get(it.producto_id) : undefined;
      if (!p) throw new ErrorV2(`Ítem ${i + 1}: elegí un producto del inventario`);
      const cantidad = Number(it.cantidad);
      if (!Number.isFinite(cantidad) || cantidad <= 0 || cantidad > 100000) throw new ErrorV2(`Ítem ${i + 1}: cantidad inválida`);
      const precio = it.precio_unitario === undefined || it.precio_unitario === null || it.precio_unitario === "" ? p.precio_venta : Number(it.precio_unitario);
      if (!Number.isFinite(precio) || precio < 0) throw new ErrorV2(`Ítem ${i + 1}: precio inválido`);
      return {
        producto_id: p.id as string, producto_nombre: p.nombre as string, sku: p.sku as string | null, cantidad, precio,
        subtotal: Math.round(cantidad * precio), apto: !!p.apto_delivery_rapido, stock: Number(p.stock_actual), orden: i,
      };
    });
    const subtotal = items.reduce((s, i) => s + i.subtotal, 0);

    // Zona y costo de envío.
    let zona: { id: string; nombre: string; costo: number } | null = null;
    if (modalidad === "delivery" && esUuid(b.zona_id)) {
      const { rows } = await c.query(`SELECT id, nombre, costo::float AS costo FROM neura.delivery_zonas WHERE id = $1::uuid AND empresa_id = $2::uuid`, [b.zona_id, q.empresaId]);
      zona = rows[0] ?? null;
    }
    const costoIn = b.costo_envio === undefined || b.costo_envio === null || b.costo_envio === "" ? null : Number(b.costo_envio);
    if (costoIn !== null && (!Number.isFinite(costoIn) || costoIn < 0)) throw new ErrorV2("Costo de envío inválido");
    const costoEnvio = modalidad === "delivery" ? costoIn ?? zona?.costo ?? 0 : 0;
    const direccion = txt(b.direccion, 300);
    if (modalidad === "delivery" && !direccion) throw new ErrorV2("Indicá la dirección de entrega");

    let fecha = esFecha(b.fecha_entrega) ? (b.fecha_entrega as string) : null;
    if (!fecha && modalidad === "delivery") {
      const cfg = await configDelivery(c, q.empresaId);
      fecha = fechaEntregaSugerida(modalidad, items.map((i) => ({ cantidad: i.cantidad, apto_delivery_rapido: i.apto, stock_actual: i.stock })), cfg);
    }

    return { modalidad, cliente, items, subtotal, zona, costoEnvio, direccion, fecha };
  }
}

/** Por qué un pedido ya no se puede editar (null = se puede). */
function motivoNoEditable(p: { estado: string; origen: string; venta_id: string | null; orden_compra_id: string | null }) {
  if (p.origen === "web") return "Los pedidos de la tienda web no se editan desde acá";
  if (p.venta_id) return "El pedido ya está cobrado: no se puede editar";
  if (p.orden_compra_id) return "El pedido ya se pidió a Fastrax: no se puede editar";
  if (!["nuevo", "confirmado"].includes(p.estado)) return "Solo se edita un pedido nuevo o confirmado";
  return null;
}

/**
 * Edita un pedido completo (cliente, productos, cantidades, precios, entrega y pago) mientras está
 * nuevo o confirmado, sin cobrar y sin pedir a Fastrax. Deja el cambio en el historial.
 */
export async function actualizarPedido(pool: Pool, q: Quien, id: string, b: Record<string, unknown>) {
  if (!esUuid(id)) throw new ErrorV2("Pedido no encontrado", 404);
  return enTransaccion(pool, async (c) => {
    const { rows } = await c.query(
      `SELECT numero, estado, origen, venta_id, orden_compra_id, total::float AS total, vendedor_usuario_id
         FROM neura.pedidos_venta WHERE id = $1::uuid AND empresa_id = $2::uuid FOR UPDATE`,
      [id, q.empresaId]
    );
    const a = rows[0];
    if (!a) throw new ErrorV2("Pedido no encontrado", 404);
    const motivo = motivoNoEditable(a);
    if (motivo) throw new ErrorV2(motivo);
    const d = await prepararPedido(c, q, b);
    // El vendedor solo cambia si lo manda un administrador (la ruta lo quita para el resto).
    const vendedor = b.vendedor_id !== undefined ? (await resolverVendedor(c, q, b))?.id ?? null : a.vendedor_usuario_id;
    const total = d.subtotal + d.costoEnvio;

    // Entrega ya creada (pedido confirmado con delivery): sigue a la modalidad y la fecha nuevas.
    if (a.estado === "confirmado") {
      if (d.modalidad === "retiro") {
        const { rows: ent } = await c.query(`SELECT estado FROM neura.entregas WHERE pedido_id = $1::uuid`, [id]);
        if (ent[0] && !["pendiente", "asignado", "no_entregado"].includes(ent[0].estado)) throw new ErrorV2("La entrega ya salió: no se puede pasar a retiro en el local");
        await c.query(`DELETE FROM neura.entregas WHERE pedido_id = $1::uuid`, [id]);
      } else {
        await c.query(
          `INSERT INTO neura.entregas (empresa_id, pedido_id, estado, fecha) VALUES ($1::uuid, $2::uuid, 'pendiente', $3::date)
           ON CONFLICT (pedido_id) DO UPDATE SET fecha = EXCLUDED.fecha, updated_at = now()
             WHERE neura.entregas.estado IN ('pendiente', 'asignado', 'no_entregado')`,
          [q.empresaId, id, d.fecha]
        );
      }
    }

    await c.query(
      `UPDATE neura.pedidos_venta SET cliente_id = $2::uuid, cliente_nombre = $3, cliente_telefono = $4, cliente_email = $5, cliente_documento = $6,
              modalidad = $7, direccion = $8, ciudad = $9, zona_id = $10::uuid, zona_nombre = $11, referencia = $12, fecha_entrega = $13::date,
              costo_envio = $14, subtotal = $15, total = $16, metodo_pago = $17, cobrar_al_entregar = $18, observaciones = $19,
              vendedor_usuario_id = $20::uuid, updated_at = now()
        WHERE id = $1::uuid`,
      [id, d.cliente.id, d.cliente.nombre, d.cliente.telefono, d.cliente.email, d.cliente.documento, d.modalidad,
       d.modalidad === "delivery" ? d.direccion : null, txt(b.ciudad, 80), d.zona?.id ?? null, d.zona?.nombre ?? null, txt(b.referencia, 300),
       d.fecha, d.costoEnvio, d.subtotal, total, txt(b.metodo_pago, 40), d.modalidad === "delivery" && b.cobrar_al_entregar === true,
       txt(b.observaciones, 1000), vendedor]
    );
    await c.query(`DELETE FROM neura.pedido_venta_items WHERE pedido_id = $1::uuid`, [id]);
    for (const it of d.items) {
      await c.query(
        `INSERT INTO neura.pedido_venta_items (pedido_id, producto_id, producto_nombre, sku, cantidad, precio_unitario, subtotal, apto_delivery_rapido, orden)
         VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9)`,
        [id, it.producto_id, it.producto_nombre, it.sku, it.cantidad, it.precio, it.subtotal, it.apto, it.orden]
      );
    }
    const gsTxt = (n: number) => `Gs. ${Math.round(n).toLocaleString("es-PY")}`;
    await c.query(
      `INSERT INTO neura.pedido_venta_eventos (pedido_id, estado, detalle, usuario_nombre) VALUES ($1::uuid, $2, $3, $4)`,
      [id, a.estado, Math.round(a.total) !== Math.round(total) ? `Pedido editado: el total pasó de ${gsTxt(a.total)} a ${gsTxt(total)}` : "Pedido editado", q.nombre]
    );
    return { id, numero: a.numero as number };
  });
}

/** Refleja el estado en el pedido web (si lo hay). */
export async function reflejarEnWeb(c: PoolClient, nmPedidoId: number | string | null, etiqueta: string) {
  if (nmPedidoId === null || nmPedidoId === undefined) return;
  await c.query(`UPDATE neura_market.nm_pedidos SET estado = $2 WHERE id = $1::bigint`, [nmPedidoId, etiqueta]);
}

/** Cambio de estado dentro de una transacción ya abierta (lo usan también las entregas). */
export async function cambiarEstadoEnTx(
  c: PoolClient,
  q: Quien,
  id: string,
  nuevo: EstadoPedido,
  opts: { detalle?: string | null; motivo?: string | null; forzar?: boolean } = {}
) {
  const { rows } = await c.query(
    `SELECT id, estado, modalidad, nm_pedido_id, fecha_entrega, venta_id FROM neura.pedidos_venta WHERE id = $1::uuid AND empresa_id = $2::uuid FOR UPDATE`,
    [id, q.empresaId]
  );
  const p = rows[0];
  if (!p) throw new ErrorV2("Pedido no encontrado", 404);
  if (p.estado === nuevo) return p;
  if (!opts.forzar && !transicionesPosibles(p.estado, p.modalidad).includes(nuevo)) {
    throw new ErrorV2(`No se puede pasar de "${p.estado}" a "${nuevo}"`);
  }
  if (nuevo === "cancelado" && !opts.motivo) throw new ErrorV2("Indicá el motivo de la cancelación");
  if (nuevo === "cancelado" && p.venta_id) throw new ErrorV2("Este pedido ya está cobrado. Anulá primero la venta en Caja y después cancelalo.");
  await c.query(
    `UPDATE neura.pedidos_venta SET estado = $2, motivo_cancelacion = COALESCE($3, motivo_cancelacion), updated_at = now() WHERE id = $1::uuid`,
    [id, nuevo, nuevo === "cancelado" ? opts.motivo : null]
  );
  await c.query(
    `INSERT INTO neura.pedido_venta_eventos (pedido_id, estado, detalle, usuario_nombre) VALUES ($1::uuid, $2, $3, $4)`,
    [id, nuevo, opts.detalle ?? (nuevo === "cancelado" ? `Cancelado: ${opts.motivo}` : null), q.nombre]
  );
  // Al confirmar un delivery nace su entrega (pendiente de asignar).
  if (nuevo === "confirmado" && p.modalidad === "delivery") {
    await c.query(
      `INSERT INTO neura.entregas (empresa_id, pedido_id, estado, fecha) VALUES ($1::uuid, $2::uuid, 'pendiente', $3::date)
       ON CONFLICT (pedido_id) DO NOTHING`,
      [q.empresaId, id, p.fecha_entrega]
    );
  }
  await reflejarEnWeb(c, p.nm_pedido_id, etiquetaWeb(nuevo, p.modalidad));
  if (nuevo === "entregado" || nuevo === "facturado") {
    await asignarVendedorQueCierra(c, {
      pedidoId: id, nmPedidoId: p.nm_pedido_id, usuarioId: esUuid(q.usuarioId) ? q.usuarioId : null, empresaId: q.empresaId,
    });
  }
  return { ...p, estado: nuevo };
}

export async function cambiarEstado(pool: Pool, q: Quien, id: string, b: Record<string, unknown>) {
  if (!esUuid(id)) throw new ErrorV2("Pedido no encontrado", 404);
  const nuevo = String(b.estado ?? "") as EstadoPedido;
  if (!ESTADOS_PEDIDO.includes(nuevo)) throw new ErrorV2("Estado inválido");
  if (nuevo === "pedido_proveedor") throw new ErrorV2('Usá "Pedir a Fastrax" para pasar a pedido al proveedor');
  return enTransaccion(pool, (c) => cambiarEstadoEnTx(c, q, id, nuevo, { motivo: txt(b.motivo, 300), detalle: txt(b.detalle, 300) }));
}

/** Edita datos de entrega/observaciones (no los ítems) mientras el pedido no está cerrado. */
export async function editarPedido(pool: Pool, q: Quien, id: string, b: Record<string, unknown>) {
  if (!esUuid(id)) throw new ErrorV2("Pedido no encontrado", 404);
  return enTransaccion(pool, async (c) => {
    const { rows } = await c.query(`SELECT estado, modalidad FROM neura.pedidos_venta WHERE id = $1::uuid AND empresa_id = $2::uuid FOR UPDATE`, [id, q.empresaId]);
    if (!rows[0]) throw new ErrorV2("Pedido no encontrado", 404);
    if (["entregado", "facturado", "cancelado"].includes(rows[0].estado)) throw new ErrorV2("El pedido ya está cerrado");
    const sets: string[] = [];
    const args: unknown[] = [id];
    const set = (col: string, v: unknown, cast = "") => { args.push(v); sets.push(`${col} = $${args.length}${cast}`); };
    if (b.fecha_entrega !== undefined) set("fecha_entrega", esFecha(b.fecha_entrega) ? b.fecha_entrega : null, "::date");
    for (const [k, max] of [["direccion", 300], ["ciudad", 80], ["referencia", 300], ["observaciones", 1000], ["metodo_pago", 40], ["cliente_telefono", 30]] as const) {
      if (b[k] !== undefined) set(k, txt(b[k], max));
    }
    if (b.cobrar_al_entregar !== undefined) set("cobrar_al_entregar", b.cobrar_al_entregar === true);
    if (sets.length === 0) return { id };
    await c.query(`UPDATE neura.pedidos_venta SET ${sets.join(", ")}, updated_at = now() WHERE id = $1::uuid`, args);
    if (b.fecha_entrega !== undefined && esFecha(b.fecha_entrega)) {
      await c.query(`UPDATE neura.entregas SET fecha = $2::date, updated_at = now() WHERE pedido_id = $1::uuid AND estado IN ('pendiente', 'asignado', 'no_entregado')`, [id, b.fecha_entrega]);
    }
    await c.query(
      `INSERT INTO neura.pedido_venta_eventos (pedido_id, estado, detalle, usuario_nombre) VALUES ($1::uuid, $2, 'Datos de entrega actualizados', $3)`,
      [id, rows[0].estado, q.nombre]
    );
    return { id };
  });
}

/** Producto de Fastrax = SKU numérico (API) o FTX-… (catálogo anterior). */
const esSkuFastrax = (sku: unknown) => /^(\d+|FTX-.*)$/i.test(String(sku ?? "").trim());

/** Lo que se puede pedir por la API de Fastrax: solo SKU numérico. */
const esSkuApiFastrax = (sku: unknown) => /^\d+$/.test(String(sku ?? "").trim());

const hoyPy = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Asuncion" });

/**
 * "Pedir a Fastrax": orden de compra borrador tipo pedido_cliente con los ítems de Fastrax del
 * pedido (cantidad completa), al proveedor Fastrax. El pedido pasa a pedido_proveedor.
 * La orden usa el id del pedido como idempotency_key: un doble clic no duplica.
 *
 * Además deja el pedido en la cola de envío a Fastrax (`pedido_fastrax_envios`, 'pendiente'):
 * el worker lo manda de verdad (op 12) dentro del minuto y guarda el número de Fastrax.
 */
export async function pedirProveedor(pool: Pool, q: Quien, id: string) {
  const pedido = await unPedido(pool, q.empresaId, id);
  if (!["confirmado", "listo"].includes(pedido.estado) || pedido.venta_id) throw new ErrorV2("Solo se pide al proveedor un pedido confirmado o listo, todavía sin cobrar");
  if (pedido.orden_compra_id) throw new ErrorV2("Este pedido ya tiene una orden de compra");
  const ftx = (pedido.items as { producto_id: string; producto_nombre: string; sku: string | null; cantidad: number; precio_unitario: number }[])
    .filter((i) => esSkuFastrax(i.sku));
  if (ftx.length === 0) throw new ErrorV2("El pedido no tiene productos de Fastrax");
  const { rows: prov } = await pool.query(
    `SELECT id, nombre FROM neura.proveedores WHERE empresa_id = $1::uuid AND nombre ILIKE 'fastrax%' ORDER BY created_at LIMIT 1`,
    [q.empresaId]
  );
  if (!prov[0]) throw new ErrorV2("No hay un proveedor Fastrax cargado");
  const { rows: costos } = await pool.query<{ id: string; costo: number }>(
    `SELECT id, COALESCE(costo_promedio, 0)::float AS costo FROM neura.productos WHERE id = ANY($1::uuid[])`,
    [ftx.map((i) => i.producto_id)]
  );
  const costo = new Map(costos.map((r) => [r.id, r.costo]));
  const orden = await createOrden("neura", q.empresaId, {
    proveedor_id: prov[0].id,
    proveedor_nombre: prov[0].nombre,
    fecha: hoyPy(),
    fecha_estimada: pedido.fecha_entrega ?? null,
    observaciones: `Pedido de venta #${pedido.numero}${pedido.codigo_web ? ` (${pedido.codigo_web})` : ""} — ${pedido.cliente_nombre}`,
    moneda: "PYG",
    tipo_cambio: 1,
    items: ftx.map((i) => ({
      producto_id: i.producto_id,
      producto_nombre: i.producto_nombre,
      descripcion: null,
      cantidad: i.cantidad,
      costo_unitario_estimado: costo.get(i.producto_id) ?? 0,
      iva_tipo: "10" as const,
      cuenta_contable_id: null,
      precio_venta: i.precio_unitario,
    })),
    idempotency_key: id,
    created_by: q.usuarioId,
    usuario_nombre: q.nombre,
    estado: "borrador",
    tipo: "pedido_cliente",
    cliente_id: pedido.cliente_id ?? null,
  });
  await enTransaccion(pool, async (c) => {
    await c.query(`UPDATE neura.pedidos_venta SET orden_compra_id = $2::uuid, updated_at = now() WHERE id = $1::uuid`, [id, orden.id]);
    await cambiarEstadoEnTx(c, q, id, "pedido_proveedor", { detalle: `Orden de compra ${orden.numero} a ${prov[0].nombre}`, forzar: true });
    if (ftx.some((i) => esSkuApiFastrax(i.sku))) {
      // Código del pedido en Fastrax: el de la web si vino de ahí; si no, NE-<fecha>-P<número>.
      const codigo = pedido.codigo_web || `NE-${hoyPy().slice(2).replace(/-/g, "")}-P${pedido.numero}`;
      await c.query(
        `INSERT INTO neura.pedido_fastrax_envios (empresa_id, pedido_id, codigo, solicitado_por, solicitado_nombre)
         VALUES ($1::uuid, $2::uuid, $3, $4::uuid, $5) ON CONFLICT (pedido_id) DO NOTHING`,
        [q.empresaId, id, codigo, esUuid(q.usuarioId) ? q.usuarioId : null, q.nombre]
      );
      await c.query(
        `INSERT INTO neura.pedido_venta_eventos (pedido_id, estado, detalle, usuario_nombre) VALUES ($1::uuid, 'pedido_proveedor', $2, $3)`,
        [id, `Pidió enviar el pedido a Fastrax (código ${codigo})`, q.nombre]
      );
    }
  });
  return { orden_compra_id: orden.id, numero: orden.numero };
}

/** Vuelve a poner en la cola un envío a Fastrax que quedó con error. */
export async function reintentarFastrax(pool: Pool, q: Quien, id: string) {
  if (!esUuid(id)) throw new ErrorV2("Pedido no encontrado", 404);
  return enTransaccion(pool, async (c) => {
    const { rows } = await c.query(
      `UPDATE neura.pedido_fastrax_envios f SET estado = 'pendiente', intentos = 0, ultimo_error = NULL, solicitado_por = $3::uuid,
              solicitado_nombre = $4, solicitado_at = now(), updated_at = now()
         FROM neura.pedidos_venta p
        WHERE f.pedido_id = $1::uuid AND p.id = f.pedido_id AND p.empresa_id = $2::uuid AND f.estado = 'error' AND p.estado <> 'cancelado'
        RETURNING f.codigo`,
      [id, q.empresaId, esUuid(q.usuarioId) ? q.usuarioId : null, q.nombre]
    );
    if (!rows[0]) throw new ErrorV2("Este pedido no tiene un envío a Fastrax con error para reintentar");
    await c.query(
      `INSERT INTO neura.pedido_venta_eventos (pedido_id, estado, detalle, usuario_nombre)
       SELECT p.id, p.estado, 'Reintentó el envío a Fastrax', $2 FROM neura.pedidos_venta p WHERE p.id = $1::uuid`,
      [id, q.nombre]
    );
    return { ok: true };
  });
}

/** Otras formas de pedir lo mismo: el vendedor escribe "laptop" y el catálogo dice "NOTEBOOK". */
const SINONIMOS: Record<string, string[]> = {
  laptop: ["notebook"], laptops: ["notebook"], portatil: ["notebook"], compu: ["computadora", "notebook"], pc: ["computadora"],
  tele: ["televisor"], tv: ["televisor"], television: ["televisor"], smarttv: ["televisor"],
  audifono: ["auricular"], audifonos: ["auricular"], headset: ["auricular"], auriculares: ["auricular"],
  altavoz: ["parlante"], bocina: ["parlante"], speaker: ["parlante"], parlantes: ["parlante"],
  celular: ["smartphone", "telefono"], celu: ["smartphone", "telefono"], reloj: ["smartwatch"],
  heladera: ["refrigerador", "conservadora"], usb: ["pendrive"], cartucho: ["tinta", "toner"],
  notebooks: ["notebook"], teclados: ["teclado"], impresoras: ["impresora"], monitores: ["monitor"], televisores: ["televisor"],
};

/** minúsculas y sin tildes, igual que unaccent(lower()) en la base. */
const plano = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/**
 * Buscador de productos para cargar pedidos (con stock y el tilde de delivery).
 * Inteligente: sin tildes, palabras en cualquier orden, en nombre / SKU / código de barras /
 * palabras clave / marca / categoría, con sinónimos y tolerancia a errores de tipeo (pg_trgm).
 * Orden por relevancia: lo que ES el producto buscado va primero ("NOTEBOOK DELL…" antes que
 * "FUNDA PARA NOTEBOOK") y, dentro de eso, lo que tiene stock.
 */
export async function buscarProductos(pool: Pool, empresaId: string, q: string) {
  const texto = plano(q.replace(/[%_\\]/g, " ")).trim().slice(0, 120);
  const palabras = texto.split(/\s+/).filter(Boolean).slice(0, 6);
  if (palabras.length === 0) return [];
  const args: unknown[] = [empresaId, texto];
  const N = "unaccent(lower(p.nombre))";
  const EXTRA = "unaccent(lower(COALESCE(p.palabras_clave, '') || ' ' || COALESCE(p.marca, '') || ' ' || COALESCE(c.nombre, '') || ' ' || COALESCE(cp.nombre, '')))";
  const alguna = (n: number, cond: string) => `EXISTS (SELECT 1 FROM unnest($${n}::text[]) a WHERE ${cond})`;
  let filtro = "";
  const enNombre: string[] = [];
  const inicioPalabra: string[] = [];
  let primera = "";
  for (const p of palabras) {
    args.push([p, ...(SINONIMOS[p] ?? [])]);
    const n = args.length;
    filtro += ` AND ${alguna(n, `${N} LIKE '%' || a || '%'
        OR lower(p.sku) LIKE '%' || a || '%'
        OR COALESCE(p.codigo_barras, '') LIKE '%' || a || '%'
        OR ${EXTRA} LIKE '%' || a || '%'
        OR (length(a) >= 4 AND a ~ '[a-z]' AND extensions.word_similarity(a, ${N}) >= 0.45)`)}`;
    enNombre.push(`${alguna(n, `${N} LIKE '%' || a || '%'`)}::int`);
    inicioPalabra.push(`${alguna(n, `(' ' || ${N}) LIKE '% ' || a || '%'`)}::int`);
    // El nombre EMPIEZA con lo buscado (también con un error de tipeo: "notebok").
    if (!primera) primera = alguna(n, `${N} LIKE a || '%' OR (length(a) >= 4 AND extensions.similarity(a, split_part(${N}, ' ', 1)) >= 0.45)`);
  }
  const { rows } = await pool.query(
    `SELECT p.id, p.nombre, p.sku, COALESCE(p.precio_venta, 0)::float AS precio_venta, COALESCE(p.stock_actual, 0)::float AS stock_actual,
            p.apto_delivery_rapido, p.especificaciones, p.marca, COALESCE(c.nombre, '') AS categoria,
            COALESCE(NULLIF(p.foto_portada_url, ''), CASE WHEN NULLIF(p.imagen_path, '') IS NOT NULL THEN 'https://api.neura.com.py/storage/v1/object/public/productos-imagenes/' || p.imagen_path END, NULLIF(p.imagen_url, '')) AS foto
       FROM neura.productos p
       LEFT JOIN neura.categorias_productos c ON c.id = p.categoria_principal_id
       LEFT JOIN neura.categorias_productos cp ON cp.id = c.parent_id
      WHERE p.empresa_id = $1::uuid AND COALESCE(p.activo, true) ${filtro}
      ORDER BY (lower(p.sku) = $2::text OR COALESCE(p.codigo_barras, '') = $2::text) DESC,
               (${primera}) DESC,
               (${inicioPalabra.join(" + ")}) DESC,
               (${enNombre.join(" + ")}) DESC,
               (COALESCE(p.stock_actual, 0) > 0) DESC,
               extensions.word_similarity($2::text, ${N}) DESC,
               lower(p.nombre)
      LIMIT 40`,
    args
  );
  return rows;
}

// ── Cobrar en caja ────────────────────────────────────────────────────────────
// El pedido se convierte en venta en Caja (descuenta stock y factura como cualquier venta).
// Al cobrar, el pedido queda "facturado" y ligado a su venta.

/**
 * Se cobra desde que está confirmado (sin pasar antes por "enviar a caja"), sea retiro o delivery.
 * La lista de Caja muestra solo los que se mandaron a caja (listo) o ya se entregaron. Un delivery se puede cobrar
 * antes de enviarlo (cobro adelantado) o después de entregado (cobró el repartidor).
 */
function puedeCobrarse(p: { estado: string; modalidad: string; venta_id: string | null }) {
  if (p.venta_id) return false;
  return ["confirmado", "pedido_proveedor", "listo", "entregado"].includes(p.estado);
}

/**
 * Pedidos que ya se pueden cobrar y todavía no tienen venta (Caja → "Pedidos por cobrar").
 * Misma regla que `puedeCobrarse`. `pagado_web`: el cliente ya pagó por la web (falta facturar).
 */
export async function listarPorCobrar(pool: Pool, empresaId: string) {
  const ftxArriba = await fastraxDisponible(pool, empresaId);
  const { rows } = await pool.query(
    `SELECT p.id, p.numero, p.origen, p.codigo_web, p.estado, p.modalidad, p.cliente_nombre, p.total::float AS total,
            p.metodo_pago, p.cobrar_al_entregar, u.nombre AS vendedor_nombre, p.updated_at,
            (SELECT count(*)::int FROM neura.pedido_venta_items i WHERE i.pedido_id = p.id) AS items,
            (SELECT i.producto_nombre FROM neura.pedido_venta_items i WHERE i.pedido_id = p.id ORDER BY i.orden, i.producto_nombre LIMIT 1) AS primer_producto,
            e.cobrado_monto::float AS cobrado_entrega,
            EXISTS (SELECT 1 FROM neura.pedido_venta_eventos ev WHERE ev.pedido_id = p.id AND ev.estado = 'pagado'
                       AND NOT EXISTS (SELECT 1 FROM neura.pedido_venta_eventos a WHERE a.pedido_id = p.id AND a.estado = 'pago_anulado' AND a.created_at > ev.created_at)) AS pagado_web
       FROM neura.pedidos_venta p
       LEFT JOIN neura.usuarios u ON u.id = p.vendedor_usuario_id
       LEFT JOIN neura.entregas e ON e.pedido_id = p.id
      WHERE p.empresa_id = $1::uuid AND p.venta_id IS NULL
        AND p.estado IN ('entregado', 'listo', 'confirmado', 'pedido_proveedor')
        -- Con productos de Fastrax sin pedir, todavía no se cobra.
        AND (${ftxArriba ? "false" : "true"} OR p.estado = 'entregado' OR p.orden_compra_id IS NOT NULL OR NOT EXISTS (SELECT 1 FROM neura.pedido_venta_items fi WHERE fi.pedido_id = p.id AND trim(COALESCE(fi.sku, '')) ~* '^([0-9]+|FTX-.*)$'))
      ORDER BY p.updated_at
      LIMIT 100`,
    [empresaId]
  );
  return { rows };
}

/** Lo que Caja carga en el carrito. Falla si el pedido no se puede cobrar. */
export async function pedidoParaCaja(pool: Pool, empresaId: string, id: string) {
  const p = await unPedido(pool, empresaId, id);
  if (p.falta_pedir_fastrax) throw new ErrorV2(`El pedido #${p.numero} tiene productos de Fastrax: primero hay que pedirlos ("Pedir a Fastrax") y después se cobra.`);
  if (!puedeCobrarse(p)) {
    throw new ErrorV2(
      p.venta_id ? `El pedido #${p.numero} ya está cobrado.`
        : `El pedido #${p.numero} se cobra cuando está confirmado.`
    );
  }
  let envio: { producto_id: string; monto: number } | null = null;
  if (Number(p.costo_envio) > 0) {
    const { rows } = await pool.query(
      `SELECT id FROM neura.productos WHERE empresa_id = $1::uuid AND sku = 'ENVIO' AND COALESCE(activo, true) LIMIT 1`,
      [empresaId]
    );
    if (!rows[0]) throw new ErrorV2('Falta el producto "Envío a domicilio" (SKU ENVIO) en Inventario.');
    envio = { producto_id: rows[0].id as string, monto: Number(p.costo_envio) };
  }
  return {
    id: p.id as string,
    numero: p.numero as number,
    cliente_id: (p.cliente_id as string | null) ?? null,
    cliente_nombre: p.cliente_nombre as string,
    cobrado_entrega: p.entrega?.cobrado_monto ?? null,
    items: (p.items as { producto_id: string | null; producto_nombre: string; cantidad: number; precio_unitario: number }[]).map((i) => ({
      producto_id: i.producto_id, producto_nombre: i.producto_nombre, cantidad: i.cantidad, precio_unitario: i.precio_unitario,
    })),
    envio,
  };
}

/** Antes de crear la venta. */
export async function validarPedidoCobrable(pool: Pool, empresaId: string, id: string) {
  await pedidoParaCaja(pool, empresaId, id);
}

/** Después de crear la venta: el pedido queda facturado con su venta (si otro lo ganó, no pisa). */
export async function marcarPedidoFacturado(pool: Pool, q: Quien, id: string, ventaId: string, numeroVenta: string) {
  await enTransaccion(pool, async (c) => {
    const { rowCount } = await c.query(
      `UPDATE neura.pedidos_venta SET venta_id = $3::uuid, updated_at = now()
        WHERE id = $1::uuid AND empresa_id = $2::uuid AND venta_id IS NULL`,
      [id, q.empresaId, ventaId]
    );
    if (!rowCount) return;
    const { rows } = await c.query(`SELECT estado, modalidad FROM neura.pedidos_venta WHERE id = $1::uuid`, [id]);
    if (rows[0]?.modalidad === "delivery" && rows[0].estado !== "entregado") {
      // Delivery cobrado antes de enviarlo: sigue su camino de entrega (no pasa a "facturado" todavía)
      // y el repartidor ya no tiene que cobrar. Se cierra como facturado cuando se entrega.
      await c.query(`UPDATE neura.pedidos_venta SET cobrar_al_entregar = false WHERE id = $1::uuid`, [id]);
      await c.query(
        `INSERT INTO neura.pedido_venta_eventos (pedido_id, estado, detalle, usuario_nombre) VALUES ($1::uuid, $2, $3, $4)`,
        [id, rows[0].estado, `Cobrado en caja antes de enviar: venta ${numeroVenta}. Falta entregarlo.`, q.nombre]
      );
      return;
    }
    // Retiro: al cobrarlo el cliente se lo lleva, queda entregado y cobrado sin más pasos.
    await cambiarEstadoEnTx(c, q, id, "facturado", { forzar: true, detalle: `Cobrado en caja: venta ${numeroVenta}${rows[0]?.modalidad === "retiro" && rows[0].estado !== "entregado" ? ". Entregado al cliente." : ""}` });
  });
}
