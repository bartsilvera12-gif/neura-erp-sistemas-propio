/**
 * Venta cobrada en caja → solicitud de compra, igual que Gastos: primero la APRUEBA quien confirma
 * (Compras → Solicitudes) y recién aprobada le llega a quien paga (Guillermo, "Por pagar").
 *
 * Regla (Alan, 29/30-dic-2026): al finalizar la venta se piden TODOS los productos vendidos, con
 * los de Fastrax marcados, y pasa por aprobación antes de pagarse. Los demás proveedores se van
 * definiendo con el tiempo: mientras tanto quedan como "Proveedor por definir".
 *
 * - Si el pedido ya tenía su orden (la crea "Pedir a Fastrax", en borrador), se le suman los
 *   productos que faltan y pasa a solicitada (por aprobar).
 * - Si no, se crea una solicitud nueva (idempotente por venta).
 * - La orden queda como compra directa: la venta ya está hecha, así que se cierra al recibirla.
 * - Si la venta se anula y la orden sigue sin pagar, `anularVenta` la saca de "Por pagar".
 */
import type { Pool } from "pg";
import { enTransaccion, esUuid } from "@/lib/erp2/server";

const esFastrax = (sku: unknown) => /^(\d+|FTX-.*)$/i.test(String(sku ?? "").trim());
const PROVEEDOR_POR_DEFINIR = "Proveedor por definir";
const gs = (n: number) => `Gs. ${Math.round(n).toLocaleString("es-PY")}`;

export async function enviarVentaAPorPagar(
  pool: Pool,
  p: { empresaId: string; ventaId: string; pedidoId: string | null; usuarioId: string | null; nombre: string }
): Promise<{ orden_id: string; numero: string } | null> {
  if (!esUuid(p.ventaId)) return null;
  const actor = esUuid(p.usuarioId) ? p.usuarioId : null;
  return enTransaccion(pool, async (c) => {
    const { rows: vs } = await c.query(
      `SELECT v.id, v.numero_control, v.cliente_id, v.estado,
              COALESCE(NULLIF(cl.razon_social, ''), cl.nombre) AS cliente
         FROM neura.ventas v LEFT JOIN neura.clientes cl ON cl.id = v.cliente_id
        WHERE v.id = $1::uuid AND v.empresa_id = $2::uuid`,
      [p.ventaId, p.empresaId]
    );
    const venta = vs[0];
    if (!venta || venta.estado !== "completada") return null;
    const { rows: items } = await c.query<{ producto_id: string; producto_nombre: string; sku: string | null; cantidad: number; precio: number; costo: number }>(
      `SELECT i.producto_id, max(i.producto_nombre) AS producto_nombre, max(pr.sku) AS sku, sum(i.cantidad)::float AS cantidad,
              max(i.precio_venta)::float AS precio, COALESCE(max(pr.costo_promedio), 0)::float AS costo
         FROM neura.ventas_items i JOIN neura.productos pr ON pr.id = i.producto_id
        WHERE i.venta_id = $1::uuid AND COALESCE(pr.sku, '') <> 'ENVIO'
        GROUP BY i.producto_id ORDER BY min(i.created_at)`,
      [p.ventaId]
    );
    if (items.length === 0) return null;

    const pedido = p.pedidoId && esUuid(p.pedidoId)
      ? (await c.query(
          `SELECT id, numero, cliente_nombre, orden_compra_id, vendedor_usuario_id FROM neura.pedidos_venta WHERE id = $1::uuid AND empresa_id = $2::uuid FOR UPDATE`,
          [p.pedidoId, p.empresaId]
        )).rows[0] ?? null
      : null;
    // Quién la pide: el vendedor del pedido (le avisa cuando se aprueba o rechaza); si no hay, quien cobró.
    const solicitante = (pedido?.vendedor_usuario_id as string | null) ?? actor;
    const cliente = String(pedido?.cliente_nombre ?? venta.cliente ?? "Cliente ocasional");
    const obs = `${pedido ? `Pedido de venta #${pedido.numero} — ` : ""}${cliente} · venta ${venta.numero_control}`;

    // ¿Ya tiene orden? (la del pedido, o una creada antes para esta misma venta)
    let orden: { id: string; numero: string; estado: string; venta_id: string | null } | null = null;
    if (pedido?.orden_compra_id) {
      orden = (await c.query(`SELECT id, numero, estado, venta_id FROM neura.ordenes_compra WHERE id = $1::uuid AND empresa_id = $2::uuid FOR UPDATE`, [pedido.orden_compra_id, p.empresaId])).rows[0] ?? null;
      if (orden && ["cancelada", "rechazada"].includes(orden.estado)) orden = null;
    }
    if (!orden) {
      orden = (await c.query(`SELECT id, numero, estado, venta_id FROM neura.ordenes_compra WHERE idempotency_key = $1::uuid AND empresa_id = $2::uuid FOR UPDATE`, [p.ventaId, p.empresaId])).rows[0] ?? null;
    }
    if (orden?.venta_id === p.ventaId) return { orden_id: orden.id, numero: orden.numero };

    if (orden) {
      // Suma los productos de la venta que la orden todavía no tiene.
      const { rows: ya } = await c.query<{ producto_id: string | null; linea: number }>(`SELECT producto_id, orden_linea AS linea FROM neura.orden_compra_items WHERE orden_id = $1::uuid`, [orden.id]);
      const tiene = new Set(ya.map((r) => r.producto_id));
      let linea = ya.reduce((m, r) => Math.max(m, Number(r.linea) || 0), 0);
      for (const it of items.filter((i) => !tiene.has(i.producto_id))) {
        await c.query(
          `INSERT INTO neura.orden_compra_items (empresa_id, orden_id, producto_id, producto_nombre, cantidad, costo_unitario_estimado, iva_tipo, orden_linea, precio_venta)
           VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, '10', $7, $8)`,
          [p.empresaId, orden.id, it.producto_id, it.producto_nombre, it.cantidad, it.costo, ++linea, it.precio > 0 ? it.precio : null]
        );
      }
      await c.query(
        `UPDATE neura.ordenes_compra o
            SET venta_id = $2::uuid, tipo = 'directa', observaciones = $4,
                estado = CASE WHEN o.estado = 'borrador' THEN 'solicitada' ELSE o.estado END,
                solicitada_by = COALESCE(o.solicitada_by, $3::uuid),
                total_estimado = (SELECT COALESCE(sum(i.cantidad * i.costo_unitario_estimado), 0) FROM neura.orden_compra_items i WHERE i.orden_id = o.id),
                updated_at = now()
          WHERE o.id = $1::uuid`,
        [orden.id, p.ventaId, solicitante, obs]
      );
    } else {
      // Proveedor: Fastrax si la venta lleva productos de Fastrax; si no, "por definir".
      let prov: { id: string; nombre: string } | null = null;
      if (items.some((i) => esFastrax(i.sku))) {
        prov = (await c.query(`SELECT id, nombre FROM neura.proveedores WHERE empresa_id = $1::uuid AND nombre ILIKE 'fastrax%' ORDER BY created_at LIMIT 1`, [p.empresaId])).rows[0] ?? null;
      }
      if (!prov) {
        prov = (await c.query(`SELECT id, nombre FROM neura.proveedores WHERE empresa_id = $1::uuid AND lower(nombre) = lower($2) ORDER BY created_at LIMIT 1`, [p.empresaId, PROVEEDOR_POR_DEFINIR])).rows[0]
          ?? (await c.query(`INSERT INTO neura.proveedores (empresa_id, nombre) VALUES ($1::uuid, $2) RETURNING id, nombre`, [p.empresaId, PROVEEDOR_POR_DEFINIR])).rows[0];
      }
      const { rows: num } = await c.query<{ numero: string }>(`SELECT neura.next_numero_orden_empresa($1::uuid) AS numero`, [p.empresaId]);
      const total = items.reduce((s, i) => s + i.cantidad * i.costo, 0);
      const { rows: nueva } = await c.query(
        `INSERT INTO neura.ordenes_compra (empresa_id, numero, proveedor_id, proveedor_nombre, fecha, observaciones, moneda, tipo_cambio, total_estimado,
            estado, idempotency_key, created_by, usuario_nombre, tipo, cliente_id, venta_id, solicitada_by)
         VALUES ($1::uuid, $2, $3::uuid, $4, (now() AT TIME ZONE 'America/Asuncion')::date, $5, 'PYG', 1, $6,
            'solicitada', $7::uuid, $8::uuid, $9, 'directa', $10::uuid, $7::uuid, $11::uuid)
         RETURNING id, numero, estado, venta_id`,
        [p.empresaId, num[0].numero, prov!.id, prov!.nombre, obs, total, p.ventaId, actor, p.nombre, venta.cliente_id ?? null, solicitante]
      );
      orden = nueva[0];
      let linea = 0;
      for (const it of items) {
        await c.query(
          `INSERT INTO neura.orden_compra_items (empresa_id, orden_id, producto_id, producto_nombre, cantidad, costo_unitario_estimado, iva_tipo, orden_linea, precio_venta)
           VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, '10', $7, $8)`,
          [p.empresaId, orden!.id, it.producto_id, it.producto_nombre, it.cantidad, it.costo, ++linea, it.precio > 0 ? it.precio : null]
        );
      }
      if (pedido) await c.query(`UPDATE neura.pedidos_venta SET orden_compra_id = $2::uuid, updated_at = now() WHERE id = $1::uuid`, [pedido.id, orden!.id]);
    }

    const { rows: tot } = await c.query<{ total: number; ftx: number }>(
      `SELECT COALESCE(sum(i.cantidad * i.costo_unitario_estimado), 0)::float AS total,
              COALESCE(sum(i.cantidad * i.costo_unitario_estimado) FILTER (WHERE trim(COALESCE(pr.sku, '')) ~* '^([0-9]+|FTX-.*)$'), 0)::float AS ftx
         FROM neura.orden_compra_items i LEFT JOIN neura.productos pr ON pr.id = i.producto_id WHERE i.orden_id = $1::uuid`,
      [orden!.id]
    );
    if (pedido) {
      await c.query(
        `INSERT INTO neura.pedido_venta_eventos (pedido_id, estado, detalle, usuario_nombre)
         SELECT pv.id, pv.estado, $2, $3 FROM neura.pedidos_venta pv WHERE pv.id = $1::uuid`,
        [pedido.id, `Compra ${orden!.numero} enviada a aprobación (${gs(tot[0].total)})`, p.nombre]
      );
    }
    // Aviso (con sonido) a quien aprueba; abre Compras → Solicitudes. Al aprobar, el flujo de siempre le avisa a quien paga.
    await c.query(
      `INSERT INTO neura.usuario_notificaciones (empresa_id, usuario_id, tipo, titulo, cuerpo, actor_id, metadata)
       SELECT $1::uuid, r.usuario_id, 'compra_solicitud', $2, $3, $4::uuid, $5::jsonb
         FROM neura.compras_flujo_roles r
        WHERE r.empresa_id = $1::uuid AND r.confirma AND ($4::uuid IS NULL OR r.usuario_id <> $4::uuid)`,
      [p.empresaId, "Venta cobrada: compra por aprobar",
       `${orden!.numero} · ${obs} — costo ${gs(tot[0].total)}${tot[0].ftx > 0 ? ` (Fastrax ${gs(tot[0].ftx)})` : ""}. Aprobala para que pase a pago.`.slice(0, 900),
       actor, JSON.stringify({ orden_id: orden!.id, bandeja: "solicitudes" })]
    );
    return { orden_id: orden!.id, numero: orden!.numero };
  });
}
