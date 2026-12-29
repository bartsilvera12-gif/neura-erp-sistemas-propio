/**
 * Comisión del vendedor por venta de caja (`neura.comisiones_venta`).
 *
 * Regla (Alan, 29-dic-2026): 3 % sobre todos los productos de la venta, sin el envío, y se gana
 * al cobrarse la venta en caja. Si la venta se anula, la comisión se anula (`anularVenta`).
 *
 * Vendedor: el del presupuesto o el pedido que se cobra; si la venta no viene de ninguno (o no
 * tienen vendedor), quien cobra, siempre que sea del área de ventas y no administrador.
 */
import type { Pool } from "pg";
import { COMISION_VENDEDOR_FASTRAX } from "@/lib/fastrax/precio";

/** Mismo porcentaje que la comisión de Neura Market. */
export const COMISION_VENTA_PCT = COMISION_VENDEDOR_FASTRAX;

export async function registrarComisionVenta(
  pool: Pool,
  p: { empresaId: string; ventaId: string; pedidoVentaId: string | null; cajeroId: string | null; vendedorId?: string | null }
): Promise<{ vendedor_nombre: string; monto: number } | null> {
  const { rows } = await pool.query(
    `WITH vend AS (
       SELECT COALESCE(
         (SELECT u.id FROM neura.usuarios u WHERE u.id = $6::uuid AND u.empresa_id = $1::uuid),
         (SELECT pv.vendedor_usuario_id FROM neura.pedidos_venta pv WHERE pv.id = $3::uuid AND pv.empresa_id = $1::uuid),
         (SELECT u.id FROM neura.usuarios u
           WHERE u.id = $4::uuid AND u.empresa_id = $1::uuid AND u.area = 'ventas'
             AND lower(u.rol) NOT IN ('admin', 'administrador', 'super_admin'))) AS id)
     INSERT INTO neura.comisiones_venta (empresa_id, venta_id, pedido_id, vendedor_usuario_id, vendedor_nombre, base, porcentaje, monto)
     SELECT $1::uuid, ve.id, $3::uuid, u.id, u.nombre, b.base, $5::numeric, round(b.base * $5::numeric)
       FROM neura.ventas ve
       JOIN vend ON true
       JOIN neura.usuarios u ON u.id = vend.id
       CROSS JOIN LATERAL (SELECT COALESCE(sum(i.total_linea), 0) AS base FROM neura.ventas_items i
                            WHERE i.venta_id = ve.id AND COALESCE(i.sku, '') <> 'ENVIO') b
      WHERE ve.id = $2::uuid AND ve.empresa_id = $1::uuid AND ve.estado = 'completada' AND b.base > 0
     ON CONFLICT (venta_id) DO NOTHING
     RETURNING vendedor_nombre, monto::float AS monto`,
    [p.empresaId, p.ventaId, p.pedidoVentaId, p.cajeroId, COMISION_VENTA_PCT, p.vendedorId ?? null]
  );
  return rows[0] ? { vendedor_nombre: String(rows[0].vendedor_nombre ?? ""), monto: Number(rows[0].monto) || 0 } : null;
}
