/**
 * Ventas que comisionan (Neura Market y caja), y quién las vendió.
 *
 * Venta cobrada en caja (`neura.comisiones_venta`): 3 % de todos los productos, sin el envío.
 * Pedido web o del ERP que se cerró sin pasar por caja: 3 % de sus productos de Fastrax.
 * Un pedido cobrado en caja cuenta una sola vez, por su venta de caja.
 *
 * Una venta entra a Comisiones sola cuando se cierra (entregada o facturada) o cuando el
 * cliente la paga. El pago se lee del historial del pedido (evento "pagado"), NO de
 * nm_pedidos.estado: el sync de Fastrax también escribe "Pagado" ahí, y eso quiere decir
 * que nosotros le pagamos a Fastrax, no que el cliente nos pagó.
 */
export interface Consultable {
  query(sql: string, args?: unknown[]): Promise<{ rows: Record<string, unknown>[]; rowCount: number | null }>;
}

/** $1 empresa · $2 desde · $3 hasta (excluido) · $4 vendedor o null (todos). El mes es el del cierre o pago. */
export const SQL_VENTAS_COMISION = `
WITH ev AS (
  SELECT e.pedido_id,
         bool_or(e.estado = 'pagado') AS pagado,
         min(e.created_at) AS cerrado_at
    FROM neura.pedido_venta_eventos e
   WHERE e.estado IN ('pagado', 'entregado', 'facturado')
     AND NOT EXISTS (SELECT 1 FROM neura.pedido_venta_eventos a
                      WHERE a.pedido_id = e.pedido_id AND a.estado = 'pago_anulado' AND a.created_at > e.created_at)
   GROUP BY e.pedido_id
), web AS (
  SELECT 'web'::text AS origen, p.id::text AS ref_id, p.codigo,
         COALESCE(ev.cerrado_at, p.creado) AS fecha,
         NULLIF(trim(concat_ws(' ', p.cliente->>'nombre', p.cliente->>'apellido')), '') AS cliente,
         p.vendedor_usuario_id AS vendedor,
         (SELECT COALESCE(sum(i.precio::numeric * i.cantidad), 0)
            FROM neura_market.nm_pedido_items i
            JOIN neura.productos pr ON pr.id::text = i.producto AND pr.empresa_id = $1::uuid
           WHERE i.pedido = p.id AND (pr.sku ~ '^[0-9]+$' OR pr.sku LIKE 'FTX-%')) AS base
    FROM neura_market.nm_pedidos p
    LEFT JOIN neura.pedidos_venta pv ON pv.nm_pedido_id = p.id
    LEFT JOIN ev ON ev.pedido_id = pv.id
   WHERE p.estado <> 'Cancelado'
     AND COALESCE(pv.estado, '') NOT IN ('cancelado', 'anulado')
     AND (p.estado = 'Entregado' OR pv.estado IN ('entregado', 'facturado') OR ev.pagado)
     -- Si se cobró en caja, comisiona por la venta de caja (abajo), no dos veces.
     AND NOT EXISTS (SELECT 1 FROM neura.comisiones_venta cv WHERE cv.pedido_id = pv.id AND cv.estado = 'vigente')
), caja AS (
  -- Ventas cobradas en caja: 3 % de todos los productos (sin envío), para el vendedor de la venta.
  SELECT 'caja'::text, cv.venta_id::text, ve.numero_control::text, cv.created_at,
         COALESCE(pc.cliente_nombre, NULLIF(cl.razon_social, ''), cl.nombre)::text,
         cv.vendedor_usuario_id, cv.base
    FROM neura.comisiones_venta cv
    JOIN neura.ventas ve ON ve.id = cv.venta_id
    LEFT JOIN neura.pedidos_venta pc ON pc.id = cv.pedido_id
    LEFT JOIN neura.clientes cl ON cl.id = ve.cliente_id
   WHERE cv.empresa_id = $1::uuid AND cv.estado = 'vigente'
), erp AS (
  SELECT 'erp'::text, pv.id::text, COALESCE(pv.numero_pv, pv.numero::text),
         COALESCE(ev.cerrado_at, pv.cerrado_at, pv.fecha::timestamp AT TIME ZONE 'America/Asuncion', pv.created_at),
         pv.cliente_nombre, pv.vendedor_usuario_id,
         (SELECT COALESCE(sum(it.subtotal), 0)
            -- "Pedidos de venta" y la bandeja "Pedidos" guardan sus productos en tablas distintas.
            FROM (SELECT pedido_id, producto_id, subtotal FROM neura.pedidos_venta_items
                  UNION ALL
                  SELECT pedido_id, producto_id, subtotal FROM neura.pedido_venta_items) it
            JOIN neura.productos pr ON pr.id = it.producto_id
           WHERE it.pedido_id = pv.id AND (pr.sku ~ '^[0-9]+$' OR pr.sku LIKE 'FTX-%'))
    FROM neura.pedidos_venta pv
    LEFT JOIN ev ON ev.pedido_id = pv.id
   WHERE pv.empresa_id = $1::uuid AND pv.origen = 'erp' AND pv.estado IN ('entregado', 'facturado')
     AND NOT EXISTS (SELECT 1 FROM neura.comisiones_venta cv WHERE cv.pedido_id = pv.id AND cv.estado = 'vigente')
)
SELECT v.*, u.nombre AS vendedor_nombre
  FROM (SELECT * FROM web UNION ALL SELECT * FROM caja UNION ALL SELECT * FROM erp) v
  LEFT JOIN neura.usuarios u ON u.id = v.vendedor
 WHERE v.base > 0
   AND (v.fecha AT TIME ZONE 'America/Asuncion') >= $2::date
   AND (v.fecha AT TIME ZONE 'America/Asuncion') < $3::date
   AND ($4::uuid IS NULL OR v.vendedor = $4::uuid)
 ORDER BY v.fecha`;

/**
 * Si el pedido no tiene vendedor, queda para quien lo cierra, siempre que sea del área de
 * ventas y no administrador (un admin suele cerrar ventas de otros: ahí se asigna a mano).
 */
export async function asignarVendedorQueCierra(
  c: Consultable,
  p: { pedidoId?: string | null; nmPedidoId?: string | number | null; usuarioId: string | null; empresaId: string }
) {
  if (!p.usuarioId) return;
  const web = p.nmPedidoId !== null && p.nmPedidoId !== undefined;
  const id = web ? p.nmPedidoId : p.pedidoId;
  if (id === null || id === undefined) return;
  await c.query(
    `UPDATE ${web ? "neura_market.nm_pedidos" : "neura.pedidos_venta"} x SET vendedor_usuario_id = u.id
       FROM neura.usuarios u
      WHERE x.id = $1::${web ? "bigint" : "uuid"} AND x.vendedor_usuario_id IS NULL
        AND u.id = $2::uuid AND u.empresa_id = $3::uuid AND u.area = 'ventas'
        AND lower(u.rol) NOT IN ('admin', 'administrador', 'super_admin')`,
    [id, p.usuarioId, p.empresaId]
  );
}

/** Estados de Pedidos web anteriores al pago: volver a uno de ellos anula el pago registrado. */
const ANTES_DEL_PAGO = ["Pendiente de confirmación", "Confirmado", "Cancelado"];

/** Deja en el historial el pago o la entrega marcados a mano en Pedidos web (o su anulación). */
export async function registrarCierreWeb(c: Consultable, nmPedidoId: string | number, estado: string, usuarioNombre: string | null) {
  const cierre = estado === "Pagado" ? "pagado" : estado === "Entregado" ? "entregado" : null;
  if (cierre) {
    await c.query(
      `INSERT INTO neura.pedido_venta_eventos (pedido_id, estado, detalle, usuario_nombre)
       SELECT pv.id, $2, $3, $4 FROM neura.pedidos_venta pv WHERE pv.nm_pedido_id = $1::bigint`,
      [nmPedidoId, cierre, cierre === "pagado" ? "El cliente pagó (Pedidos web)" : "Entregado (Pedidos web)", usuarioNombre]
    );
  } else if (ANTES_DEL_PAGO.includes(estado)) {
    await c.query(
      `INSERT INTO neura.pedido_venta_eventos (pedido_id, estado, detalle, usuario_nombre)
       SELECT pv.id, 'pago_anulado', $2, $3 FROM neura.pedidos_venta pv
        WHERE pv.nm_pedido_id = $1::bigint
          AND (SELECT e.estado FROM neura.pedido_venta_eventos e
                WHERE e.pedido_id = pv.id AND e.estado IN ('pagado', 'entregado', 'facturado', 'pago_anulado')
                ORDER BY e.created_at DESC LIMIT 1) <> 'pago_anulado'`,
      [nmPedidoId, `Volvió a "${estado}" (Pedidos web)`, usuarioNombre]
    );
  }
}
