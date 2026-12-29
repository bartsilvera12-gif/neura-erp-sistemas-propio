/**
 * Seguimiento de ventas: el recorrido completo en una pantalla.
 *   1. Presupuestos por cerrar → 2. Pedidos en curso → 3. Por cobrar en caja → 4. Vendido en el mes.
 * Solo lee. Un vendedor ve lo suyo; un administrador elige de quién.
 */
import type { Pool } from "pg";
import { esUuid } from "@/lib/erp2/server";
import { listarVendedores } from "@/lib/presupuestos/server/presupuestos-pg";

const HOY = "(now() AT TIME ZONE 'America/Asuncion')::date";

export async function seguimientoVentas(pool: Pool, empresaId: string, f: { vendedor?: string | null; mes?: string | null }) {
  const v = esUuid(f.vendedor) ? f.vendedor : null;
  const mes = /^\d{4}-\d{2}$/.test(f.mes ?? "") ? (f.mes as string) : new Date().toLocaleDateString("en-CA", { timeZone: "America/Asuncion" }).slice(0, 7);
  const [presupuestos, pedidos, vendidos, vendedores] = await Promise.all([
    pool.query(
      `SELECT p.id, p.numero, CASE WHEN p.estado = 'pendiente' AND p.valido_hasta < ${HOY} THEN 'vencido' ELSE p.estado END AS estado,
              p.cliente_nombre, p.total::float AS total, p.vendedor_nombre, (p.valido_hasta - ${HOY})::int AS dias_para_vencer, p.enviado_at, p.created_at
         FROM neura.presupuestos_venta p
        WHERE p.empresa_id = $1::uuid AND p.estado IN ('pendiente', 'aceptado') AND ($2::uuid IS NULL OR p.vendedor_usuario_id = $2::uuid)
        ORDER BY (p.estado = 'aceptado') DESC, p.valido_hasta
        LIMIT 200`,
      [empresaId, v]
    ),
    pool.query(
      `SELECT p.id, p.numero, p.estado, p.modalidad, p.origen, p.cliente_nombre, p.total::float AS total, u.nombre AS vendedor_nombre,
              to_char(p.fecha_entrega, 'YYYY-MM-DD') AS fecha_entrega, p.created_at,
              (p.estado = 'entregado' OR (p.estado = 'listo' AND p.modalidad = 'retiro')) AS por_cobrar,
              fx.estado AS fastrax_estado, fx.fastrax_pedido_id,
              EXISTS (SELECT 1 FROM neura.pedido_venta_items i WHERE i.pedido_id = p.id AND trim(COALESCE(i.sku, '')) ~ '^[0-9]+$') AS tiene_fastrax
         FROM neura.pedidos_venta p
         LEFT JOIN neura.usuarios u ON u.id = p.vendedor_usuario_id
         LEFT JOIN neura.pedido_fastrax_envios fx ON fx.pedido_id = p.id
        WHERE p.empresa_id = $1::uuid AND p.venta_id IS NULL AND p.estado NOT IN ('cancelado', 'facturado')
          AND ($2::uuid IS NULL OR p.vendedor_usuario_id = $2::uuid)
        ORDER BY p.created_at
        LIMIT 300`,
      [empresaId, v]
    ),
    pool.query(
      `SELECT ve.id AS venta_id, ve.numero_control, ve.total::float AS total, ve.created_at, cv.vendedor_nombre, cv.monto::float AS comision,
              COALESCE(pv.cliente_nombre, pr.cliente_nombre, NULLIF(cl.razon_social, ''), NULLIF(cl.nombre, ''), cl.nombre_contacto, 'Cliente ocasional') AS cliente_nombre,
              pv.id AS pedido_id, pv.numero AS pedido_numero, COALESCE(pr.id, pr2.id) AS presupuesto_id, COALESCE(pr.numero, pr2.numero) AS presupuesto_numero
         FROM neura.comisiones_venta cv
         JOIN neura.ventas ve ON ve.id = cv.venta_id
         LEFT JOIN neura.pedidos_venta pv ON pv.venta_id = ve.id
         LEFT JOIN neura.presupuestos_venta pr ON pr.venta_id = ve.id
         LEFT JOIN neura.presupuestos_venta pr2 ON pr2.pedido_id = pv.id
         LEFT JOIN neura.clientes cl ON cl.id = ve.cliente_id
        WHERE cv.empresa_id = $1::uuid AND cv.estado = 'vigente' AND ($2::uuid IS NULL OR cv.vendedor_usuario_id = $2::uuid)
          AND to_char(ve.created_at AT TIME ZONE 'America/Asuncion', 'YYYY-MM') = $3
        ORDER BY ve.created_at DESC
        LIMIT 300`,
      [empresaId, v, mes]
    ),
    listarVendedores(pool, empresaId),
  ]);
  return {
    mes,
    vendedores,
    presupuestos: presupuestos.rows,
    en_curso: pedidos.rows.filter((p) => !p.por_cobrar),
    por_cobrar: pedidos.rows.filter((p) => p.por_cobrar),
    vendidos: vendidos.rows,
  };
}
