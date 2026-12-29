/**
 * Presupuestos de venta (Ventas → Presupuestos) sobre `neura.presupuestos_venta`.
 *
 * Flujo: pendiente → aceptado / rechazado → convertido (pasó a un pedido o se cobró en caja).
 * "Vencido" no se guarda: es un pendiente con la validez pasada. El presupuesto es opcional:
 * los pedidos y las ventas pueden nacer sin él.
 */
import type { Pool, PoolClient } from "pg";
import { ErrorV2, enTransaccion, esUuid } from "@/lib/erp2/server";

export interface Quien {
  empresaId: string;
  usuarioId: string;
  nombre: string;
}

export const ESTADOS_PRESUPUESTO = ["pendiente", "aceptado", "rechazado", "vencido", "convertido"] as const;
const VALIDEZ_DIAS = 15;

const HOY = "(now() AT TIME ZONE 'America/Asuncion')::date";
const EFECTIVO = `CASE WHEN p.estado = 'pendiente' AND p.valido_hasta < ${HOY} THEN 'vencido' ELSE p.estado END`;
const FOTO = `COALESCE(NULLIF(pr.foto_portada_url, ''), CASE WHEN NULLIF(pr.imagen_path, '') IS NOT NULL THEN 'https://api.neura.com.py/storage/v1/object/public/productos-imagenes/' || pr.imagen_path END, NULLIF(pr.imagen_url, ''))`;
const COLS = `p.id, p.numero, ${EFECTIVO} AS estado, p.estado AS estado_guardado, p.cliente_id, p.cliente_nombre, p.cliente_telefono,
  p.cliente_email, p.cliente_documento, to_char(p.valido_hasta, 'YYYY-MM-DD') AS valido_hasta, (p.valido_hasta - ${HOY})::int AS dias_para_vencer,
  p.subtotal::float AS subtotal, p.total::float AS total, p.condiciones, p.notas_internas, p.vendedor_usuario_id, p.vendedor_nombre,
  p.usuario_nombre, p.enviado_at, p.rechazo_motivo, p.pedido_id, p.venta_id, p.created_at, p.updated_at`;

const esFecha = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const txt = (v: unknown, max: number) => {
  const s = v === null || v === undefined ? "" : String(v).trim().slice(0, max);
  return s || null;
};
const evento = (c: Pool | PoolClient, id: string, detalle: string, nombre: string | null) =>
  c.query(`INSERT INTO neura.presupuesto_venta_eventos (presupuesto_id, detalle, usuario_nombre) VALUES ($1::uuid, $2, $3)`, [id, detalle, nombre]);

export async function listarPresupuestos(pool: Pool, empresaId: string, f: { estado?: string | null; texto?: string | null }) {
  const where = ["p.empresa_id = $1::uuid"];
  const args: unknown[] = [empresaId];
  const arg = (v: unknown) => { args.push(v); return `$${args.length}`; };
  // Buscador: cada palabra tiene que estar en el cliente, el teléfono, el vendedor, el número o algún producto (sin tildes).
  for (const palabra of (f.texto ?? "").trim().slice(0, 80).replace(/[%_\\#]/g, " ").split(/\s+/).filter(Boolean).slice(0, 6)) {
    const a = arg(palabra);
    where.push(`(unaccent(lower(p.cliente_nombre || ' ' || COALESCE(p.cliente_telefono, '') || ' ' || COALESCE(p.cliente_documento, '') || ' ' || COALESCE(p.vendedor_nombre, '') || ' ' || p.numero::text)) LIKE '%' || unaccent(lower(${a})) || '%'
      OR EXISTS (SELECT 1 FROM neura.presupuesto_venta_items i WHERE i.presupuesto_id = p.id
                  AND unaccent(lower(i.producto_nombre || ' ' || COALESCE(i.sku, ''))) LIKE '%' || unaccent(lower(${a})) || '%'))`);
  }
  const base = where.join(" AND ");
  const conEstado = f.estado && (ESTADOS_PRESUPUESTO as readonly string[]).includes(f.estado) ? `${base} AND (${EFECTIVO}) = ${arg(f.estado)}` : base;
  const { rows } = await pool.query(
    `SELECT ${COLS}, pv.numero AS pedido_numero, v.numero_control AS venta_numero,
            (SELECT count(*)::int FROM neura.presupuesto_venta_items i WHERE i.presupuesto_id = p.id) AS items,
            (SELECT i.producto_nombre FROM neura.presupuesto_venta_items i WHERE i.presupuesto_id = p.id ORDER BY i.orden LIMIT 1) AS primer_producto,
            (SELECT ${FOTO} FROM neura.presupuesto_venta_items i JOIN neura.productos pr ON pr.id = i.producto_id
              WHERE i.presupuesto_id = p.id ORDER BY i.orden LIMIT 1) AS foto
       FROM neura.presupuestos_venta p
       LEFT JOIN neura.pedidos_venta pv ON pv.id = p.pedido_id
       LEFT JOIN neura.ventas v ON v.id = p.venta_id
      WHERE ${conEstado}
      ORDER BY p.created_at DESC
      LIMIT 300`,
    args
  );
  const { rows: conteo } = await pool.query<{ estado: string; n: number }>(
    `SELECT ${EFECTIVO} AS estado, count(*)::int AS n FROM neura.presupuestos_venta p WHERE ${base} GROUP BY 1`,
    f.estado && (ESTADOS_PRESUPUESTO as readonly string[]).includes(f.estado) ? args.slice(0, -1) : args
  );
  return { presupuestos: rows, conteo: Object.fromEntries(conteo.map((c) => [c.estado, c.n])) };
}

export async function unPresupuesto(pool: Pool | PoolClient, empresaId: string, id: string) {
  if (!esUuid(id)) throw new ErrorV2("Presupuesto no encontrado", 404);
  const { rows } = await pool.query(`SELECT ${COLS} FROM neura.presupuestos_venta p WHERE p.id = $1::uuid AND p.empresa_id = $2::uuid`, [id, empresaId]);
  const p = rows[0];
  if (!p) throw new ErrorV2("Presupuesto no encontrado", 404);
  const [items, eventos, pedido, venta, comision] = await Promise.all([
    pool.query(
      `SELECT i.id, i.producto_id, i.producto_nombre, i.sku, i.cantidad::float AS cantidad, i.precio_unitario::float AS precio_unitario,
              i.subtotal::float AS subtotal, COALESCE(pr.precio_venta, 0)::float AS precio_venta, COALESCE(pr.stock_actual, 0)::float AS stock_actual,
              COALESCE(pr.apto_delivery_rapido, false) AS apto_delivery_rapido, pr.especificaciones, ${FOTO} AS foto
         FROM neura.presupuesto_venta_items i
         LEFT JOIN neura.productos pr ON pr.id = i.producto_id
        WHERE i.presupuesto_id = $1::uuid ORDER BY i.orden, i.producto_nombre`,
      [id]
    ),
    pool.query(`SELECT id, detalle, usuario_nombre, created_at FROM neura.presupuesto_venta_eventos WHERE presupuesto_id = $1::uuid ORDER BY created_at`, [id]),
    p.pedido_id ? pool.query(`SELECT id, numero, estado FROM neura.pedidos_venta WHERE id = $1::uuid`, [p.pedido_id]) : Promise.resolve({ rows: [] as unknown[] }),
    p.venta_id ? pool.query(`SELECT id, numero_control, estado FROM neura.ventas WHERE id = $1::uuid`, [p.venta_id]) : Promise.resolve({ rows: [] as unknown[] }),
    // Comisión ya ganada: la de su venta directa o la de la venta de su pedido.
    pool.query(
      `SELECT cv.vendedor_nombre, cv.monto::float AS monto, cv.base::float AS base
         FROM neura.comisiones_venta cv
        WHERE cv.estado = 'vigente' AND cv.venta_id = COALESCE($1::uuid, (SELECT pv.venta_id FROM neura.pedidos_venta pv WHERE pv.id = $2::uuid))`,
      [p.venta_id, p.pedido_id]
    ),
  ]);
  return { ...p, items: items.rows, eventos: eventos.rows, pedido: pedido.rows[0] ?? null, venta: venta.rows[0] ?? null, comision: comision.rows[0] ?? null };
}

/** Vendedores que se pueden elegir al cargar (área de ventas, activos). */
export async function listarVendedores(pool: Pool, empresaId: string) {
  const { rows } = await pool.query<{ id: string; nombre: string }>(
    `SELECT id, nombre FROM neura.usuarios WHERE empresa_id = $1::uuid AND area = 'ventas' AND COALESCE(estado, 'activo') = 'activo' ORDER BY nombre`,
    [empresaId]
  );
  return rows;
}

/**
 * Vendedor de un presupuesto o un pedido nuevo.
 *  - `b.vendedor_id` viene solo si lo eligió un administrador (la ruta lo quita a los demás):
 *    un usuario de ventas, o null = sin vendedor (no comisiona).
 *  - Si no viene: el del presupuesto del que nace; si no, quien lo carga, si es del área de ventas.
 */
export async function resolverVendedor(c: Pool | PoolClient, q: Quien, b: Record<string, unknown>): Promise<{ id: string; nombre: string } | null> {
  const buscar = async (id: unknown) => {
    if (!esUuid(id)) return null;
    const { rows } = await c.query<{ id: string; nombre: string }>(
      `SELECT id, nombre FROM neura.usuarios WHERE id = $1::uuid AND empresa_id = $2::uuid AND area = 'ventas'`,
      [id, q.empresaId]
    );
    return rows[0] ?? null;
  };
  if (b.vendedor_id !== undefined) {
    if (b.vendedor_id === null || b.vendedor_id === "") return null;
    const v = await buscar(b.vendedor_id);
    if (!v) throw new ErrorV2("El vendedor elegido no es del área de ventas");
    return v;
  }
  if (esUuid(b.presupuesto_id)) {
    const { rows } = await c.query(`SELECT vendedor_usuario_id FROM neura.presupuestos_venta WHERE id = $1::uuid AND empresa_id = $2::uuid`, [b.presupuesto_id, q.empresaId]);
    const v = await buscar(rows[0]?.vendedor_usuario_id);
    if (v) return v;
  }
  return buscar(q.usuarioId);
}

type ItemListo = { producto_id: string; producto_nombre: string; sku: string | null; cantidad: number; precio: number; subtotal: number; orden: number };

/** Cliente e ítems validados contra la base (mismo criterio que un pedido). */
async function preparar(c: PoolClient, q: Quien, b: Record<string, unknown>) {
  const itemsIn = Array.isArray(b.items) ? (b.items as Record<string, unknown>[]) : [];
  if (itemsIn.length === 0) throw new ErrorV2("Agregá al menos un producto");
  if (itemsIn.length > 100) throw new ErrorV2("Demasiados productos en un presupuesto");
  let cliente = {
    id: null as string | null, nombre: txt(b.cliente_nombre, 120), telefono: txt(b.cliente_telefono, 30),
    email: txt(b.cliente_email, 120), documento: txt(b.cliente_documento, 30),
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
      id: rows[0].id, nombre: cliente.nombre ?? rows[0].nombre, telefono: cliente.telefono ?? rows[0].telefono,
      email: cliente.email ?? rows[0].email, documento: cliente.documento ?? rows[0].documento,
    };
  }
  if (!cliente.nombre) throw new ErrorV2("Indicá el cliente o su nombre");
  // Cliente nuevo (no elegido de la lista): el teléfono es obligatorio, para poder avisarle.
  if (!cliente.id && (cliente.telefono ?? "").replace(/\D/g, "").length < 6) throw new ErrorV2("Cargá el teléfono del cliente nuevo");
  const ids = itemsIn.map((i) => i.producto_id).filter(esUuid);
  const { rows: prods } = await c.query(
    `SELECT id, nombre, sku, COALESCE(precio_venta, 0)::float AS precio_venta FROM neura.productos WHERE empresa_id = $1::uuid AND id = ANY($2::uuid[])`,
    [q.empresaId, ids]
  );
  const porId = new Map(prods.map((p) => [p.id as string, p]));
  const items: ItemListo[] = itemsIn.map((it, i) => {
    const p = esUuid(it.producto_id) ? porId.get(it.producto_id) : undefined;
    if (!p) throw new ErrorV2(`Ítem ${i + 1}: elegí un producto del inventario`);
    const cantidad = Number(it.cantidad);
    if (!Number.isFinite(cantidad) || cantidad <= 0 || cantidad > 100000) throw new ErrorV2(`Ítem ${i + 1}: cantidad inválida`);
    const precio = it.precio_unitario === undefined || it.precio_unitario === null || it.precio_unitario === "" ? p.precio_venta : Number(it.precio_unitario);
    if (!Number.isFinite(precio) || precio < 0) throw new ErrorV2(`Ítem ${i + 1}: precio inválido`);
    return { producto_id: p.id as string, producto_nombre: p.nombre as string, sku: p.sku as string | null, cantidad, precio, subtotal: Math.round(cantidad * precio), orden: i };
  });
  return { cliente, items, total: items.reduce((s, i) => s + i.subtotal, 0) };
}

async function guardarItems(c: PoolClient, id: string, items: ItemListo[]) {
  for (const it of items) {
    await c.query(
      `INSERT INTO neura.presupuesto_venta_items (presupuesto_id, producto_id, producto_nombre, sku, cantidad, precio_unitario, subtotal, orden)
       VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8)`,
      [id, it.producto_id, it.producto_nombre, it.sku, it.cantidad, it.precio, it.subtotal, it.orden]
    );
  }
}

async function siguienteNumero(c: PoolClient, empresaId: string) {
  await c.query(`SELECT pg_advisory_xact_lock(hashtext('presupuestos_venta:' || $1::text))`, [empresaId]);
  const { rows } = await c.query<{ n: number }>(`SELECT COALESCE(max(numero), 0)::int + 1 AS n FROM neura.presupuestos_venta WHERE empresa_id = $1::uuid`, [empresaId]);
  return rows[0].n;
}

/** Alta. Idempotente por `idempotency_key`. El vendedor es quien lo carga, si es del área de ventas. */
export async function crearPresupuesto(pool: Pool, q: Quien, b: Record<string, unknown>) {
  const idem = esUuid(b.idempotency_key) ? (b.idempotency_key as string) : null;
  if (idem) {
    const { rows } = await pool.query(`SELECT id, numero FROM neura.presupuestos_venta WHERE idempotency_key = $1::uuid AND empresa_id = $2::uuid`, [idem, q.empresaId]);
    if (rows[0]) return rows[0] as { id: string; numero: number };
  }
  return enTransaccion(pool, async (c) => {
    const d = await preparar(c, q, b);
    const vendedor = await resolverVendedor(c, q, b);
    const numero = await siguienteNumero(c, q.empresaId);
    const { rows } = await c.query<{ id: string }>(
      `INSERT INTO neura.presupuestos_venta (empresa_id, numero, cliente_id, cliente_nombre, cliente_telefono, cliente_email, cliente_documento,
         valido_hasta, subtotal, total, condiciones, notas_internas, idempotency_key, created_by, usuario_nombre, vendedor_usuario_id, vendedor_nombre)
       VALUES ($1::uuid, $2, $3::uuid, $4, $5, $6, $7, COALESCE($8::date, ${HOY} + ${VALIDEZ_DIAS}), $9, $9, $10, $11, $12::uuid, $13::uuid, $14, $15::uuid, $16)
       RETURNING id`,
      [q.empresaId, numero, d.cliente.id, d.cliente.nombre, d.cliente.telefono, d.cliente.email, d.cliente.documento,
       esFecha(b.valido_hasta) ? b.valido_hasta : null, d.total, txt(b.condiciones, 2000), txt(b.notas_internas, 2000), idem,
       esUuid(q.usuarioId) ? q.usuarioId : null, q.nombre, vendedor?.id ?? null, vendedor?.nombre ?? null]
    );
    const id = rows[0].id;
    await guardarItems(c, id, d.items);
    await evento(c, id, "Presupuesto creado", q.nombre);
    return { id, numero };
  });
}

/** Edición: mientras no haya pasado a pedido ni a venta. Un rechazado que se edita vuelve a pendiente. */
export async function actualizarPresupuesto(pool: Pool, q: Quien, id: string, b: Record<string, unknown>) {
  if (!esUuid(id)) throw new ErrorV2("Presupuesto no encontrado", 404);
  return enTransaccion(pool, async (c) => {
    const { rows: act } = await c.query(`SELECT estado, numero FROM neura.presupuestos_venta WHERE id = $1::uuid AND empresa_id = $2::uuid FOR UPDATE`, [id, q.empresaId]);
    if (!act[0]) throw new ErrorV2("Presupuesto no encontrado", 404);
    if (act[0].estado === "convertido") throw new ErrorV2("Este presupuesto ya pasó a pedido o a venta: no se puede editar. Duplicalo para armar otro.");
    const d = await preparar(c, q, b);
    await c.query(
      `UPDATE neura.presupuestos_venta SET cliente_id = $2::uuid, cliente_nombre = $3, cliente_telefono = $4, cliente_email = $5, cliente_documento = $6,
              valido_hasta = COALESCE($7::date, valido_hasta), subtotal = $8, total = $8, condiciones = $9, notas_internas = $10,
              estado = CASE WHEN estado = 'rechazado' THEN 'pendiente' ELSE estado END, rechazo_motivo = NULL, updated_at = now()
        WHERE id = $1::uuid`,
      [id, d.cliente.id, d.cliente.nombre, d.cliente.telefono, d.cliente.email, d.cliente.documento,
       esFecha(b.valido_hasta) ? b.valido_hasta : null, d.total, txt(b.condiciones, 2000), txt(b.notas_internas, 2000)]
    );
    // El vendedor solo cambia si un administrador lo eligió a mano.
    if (b.vendedor_id !== undefined) {
      const vendedor = await resolverVendedor(c, q, b);
      await c.query(`UPDATE neura.presupuestos_venta SET vendedor_usuario_id = $2::uuid, vendedor_nombre = $3 WHERE id = $1::uuid`, [id, vendedor?.id ?? null, vendedor?.nombre ?? null]);
    }
    await c.query(`DELETE FROM neura.presupuesto_venta_items WHERE presupuesto_id = $1::uuid`, [id]);
    await guardarItems(c, id, d.items);
    await evento(c, id, "Editó el presupuesto", q.nombre);
    return { id, numero: act[0].numero as number };
  });
}

/** Acciones de la ficha: enviado, aceptar, rechazar, reabrir, duplicar. */
export async function accionPresupuesto(pool: Pool, q: Quien, id: string, b: Record<string, unknown>) {
  if (!esUuid(id)) throw new ErrorV2("Presupuesto no encontrado", 404);
  const accion = String(b.accion ?? "");
  return enTransaccion(pool, async (c) => {
    const { rows } = await c.query(
      `SELECT p.estado, p.numero, p.pedido_id, p.venta_id, (p.valido_hasta < ${HOY}) AS vencido, pv.estado AS pedido_estado
         FROM neura.presupuestos_venta p LEFT JOIN neura.pedidos_venta pv ON pv.id = p.pedido_id
        WHERE p.id = $1::uuid AND p.empresa_id = $2::uuid FOR UPDATE OF p`,
      [id, q.empresaId]
    );
    const p = rows[0];
    if (!p) throw new ErrorV2("Presupuesto no encontrado", 404);
    const set = (sql: string, args: unknown[] = []) => c.query(`UPDATE neura.presupuestos_venta SET ${sql}, updated_at = now() WHERE id = $1::uuid`, [id, ...args]);

    if (accion === "enviado") {
      await set("enviado_at = now()");
      await evento(c, id, b.canal === "pdf" ? "Descargó el PDF" : "Lo envió por WhatsApp", q.nombre);
      return { id };
    }
    if (accion === "aceptar") {
      if (p.estado !== "pendiente") throw new ErrorV2("Solo se acepta un presupuesto pendiente");
      await set("estado = 'aceptado'");
      await evento(c, id, "El cliente aceptó", q.nombre);
      return { id };
    }
    if (accion === "rechazar") {
      if (p.estado === "convertido") throw new ErrorV2("Este presupuesto ya pasó a pedido o a venta");
      const motivo = txt(b.motivo, 300);
      if (!motivo) throw new ErrorV2("Escribí el motivo del rechazo");
      await set("estado = 'rechazado', rechazo_motivo = $2", [motivo]);
      await evento(c, id, `Rechazado: ${motivo}`, q.nombre);
      return { id };
    }
    if (accion === "reabrir") {
      const pedidoCancelado = p.estado === "convertido" && !p.venta_id && p.pedido_estado === "cancelado";
      if (!(p.estado === "rechazado" || (p.estado === "pendiente" && p.vencido) || pedidoCancelado)) throw new ErrorV2("Este presupuesto no se puede reabrir");
      // Vuelve a pendiente; si la validez ya pasó, se extiende una semana.
      await set(`estado = 'pendiente', rechazo_motivo = NULL, pedido_id = CASE WHEN $2::boolean THEN NULL ELSE pedido_id END,
                 valido_hasta = GREATEST(valido_hasta, ${HOY} + 7)`, [pedidoCancelado]);
      await evento(c, id, pedidoCancelado ? "Reabierto (su pedido se canceló)" : "Reabierto", q.nombre);
      return { id };
    }
    if (accion === "duplicar") {
      const numero = await siguienteNumero(c, q.empresaId);
      const { rows: nuevo } = await c.query<{ id: string }>(
        `INSERT INTO neura.presupuestos_venta (empresa_id, numero, cliente_id, cliente_nombre, cliente_telefono, cliente_email, cliente_documento,
           valido_hasta, subtotal, total, condiciones, notas_internas, created_by, usuario_nombre, vendedor_usuario_id, vendedor_nombre)
         SELECT o.empresa_id, $2, o.cliente_id, o.cliente_nombre, o.cliente_telefono, o.cliente_email, o.cliente_documento,
                ${HOY} + ${VALIDEZ_DIAS}, o.subtotal, o.total, o.condiciones, o.notas_internas, $3::uuid, $4,
                COALESCE(v.id, o.vendedor_usuario_id), COALESCE(v.nombre, o.vendedor_nombre)
           FROM neura.presupuestos_venta o
           LEFT JOIN neura.usuarios v ON v.id = $3::uuid AND v.empresa_id = o.empresa_id AND v.area = 'ventas'
          WHERE o.id = $1::uuid
         RETURNING id`,
        [id, numero, esUuid(q.usuarioId) ? q.usuarioId : null, q.nombre]
      );
      await c.query(
        `INSERT INTO neura.presupuesto_venta_items (presupuesto_id, producto_id, producto_nombre, sku, cantidad, precio_unitario, subtotal, orden)
         SELECT $2::uuid, producto_id, producto_nombre, sku, cantidad, precio_unitario, subtotal, orden FROM neura.presupuesto_venta_items WHERE presupuesto_id = $1::uuid`,
        [id, nuevo[0].id]
      );
      await evento(c, nuevo[0].id, `Copia del presupuesto #${p.numero}`, q.nombre);
      return { id: nuevo[0].id, numero };
    }
    throw new ErrorV2("Acción desconocida");
  });
}

/** Lo que Caja carga en el carrito ("Cobrar en caja"). Falla si el presupuesto no se puede cobrar. */
export async function presupuestoParaCaja(pool: Pool, empresaId: string, id: string) {
  const p = await unPresupuesto(pool, empresaId, id);
  if (p.estado_guardado === "convertido") throw new ErrorV2(`El presupuesto #${p.numero} ya pasó a ${p.venta_id ? "una venta" : "un pedido"}.`);
  if (p.estado_guardado === "rechazado") throw new ErrorV2(`El presupuesto #${p.numero} está rechazado: reabrilo antes de cobrarlo.`);
  return {
    id: p.id as string,
    numero: p.numero as number,
    cliente_id: (p.cliente_id as string | null) ?? null,
    cliente_nombre: p.cliente_nombre as string,
    vencido: p.estado === "vencido",
    vendedor_usuario_id: (p.vendedor_usuario_id as string | null) ?? null,
    items: (p.items as { producto_id: string | null; producto_nombre: string; cantidad: number; precio_unitario: number }[]).map((i) => ({
      producto_id: i.producto_id, producto_nombre: i.producto_nombre, cantidad: i.cantidad, precio_unitario: i.precio_unitario,
    })),
  };
}

/** Después de crear la venta: el presupuesto queda convertido con su venta (si otro lo ganó, no pisa). */
export async function marcarPresupuestoVendido(pool: Pool, q: Quien, id: string, ventaId: string, numeroVenta: string) {
  const { rowCount } = await pool.query(
    `UPDATE neura.presupuestos_venta SET estado = 'convertido', venta_id = $3::uuid, updated_at = now()
      WHERE id = $1::uuid AND empresa_id = $2::uuid AND estado <> 'convertido'`,
    [id, q.empresaId, ventaId]
  );
  if (rowCount) await evento(pool, id, `Cobrado en caja: venta ${numeroVenta}`, q.nombre);
}

/** Dentro del alta de un pedido: el presupuesto queda convertido y ligado a ese pedido. */
export async function ligarPresupuestoAPedido(c: PoolClient, q: Quien, presupuestoId: string, pedidoId: string, pedidoNumero: number) {
  const { rows } = await c.query<{ numero: number }>(
    `UPDATE neura.presupuestos_venta SET estado = 'convertido', pedido_id = $3::uuid, updated_at = now()
      WHERE id = $1::uuid AND empresa_id = $2::uuid AND estado <> 'convertido' RETURNING numero`,
    [presupuestoId, q.empresaId, pedidoId]
  );
  if (!rows[0]) throw new ErrorV2("Ese presupuesto ya pasó a un pedido o a una venta. Abrilo para ver cuál.");
  await evento(c, presupuestoId, `Pasó al pedido #${pedidoNumero}`, q.nombre);
  await c.query(
    `INSERT INTO neura.pedido_venta_eventos (pedido_id, estado, detalle, usuario_nombre) VALUES ($1::uuid, 'nuevo', $2, $3)`,
    [pedidoId, `Viene del presupuesto #${rows[0].numero}`, q.nombre]
  );
}

/** Datos de la empresa para el encabezado del PDF. */
export async function emisorPresupuesto(pool: Pool, empresaId: string) {
  const { rows } = await pool.query(
    `SELECT COALESCE(NULLIF(s.razon_social, ''), 'Neura') AS nombre, COALESCE(NULLIF(s.ruc, ''), e.ruc) AS ruc, e.telefono, e.email, e.direccion
       FROM neura.empresas e LEFT JOIN neura.empresa_sifen_config s ON s.empresa_id = e.id WHERE e.id = $1::uuid`,
    [empresaId]
  );
  return (rows[0] ?? { nombre: "Neura", ruc: null, telefono: null, email: null, direccion: null }) as {
    nombre: string; ruc: string | null; telefono: string | null; email: string | null; direccion: string | null;
  };
}
