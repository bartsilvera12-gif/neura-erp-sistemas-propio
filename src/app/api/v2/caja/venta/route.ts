import type { Pool } from "pg";
import { ctxV2, ErrorV2, esUuid, fallo, ok } from "@/lib/erp2/server";
import { crearVenta, usrCaja, type VentaInput } from "@/lib/erp2/caja";
import { registrarComisionVenta } from "@/lib/erp2/comisiones-venta";
import { enviarVentaAPorPagar } from "@/lib/pedidos/server/orden-de-venta";
import { marcarPedidoVendido, validarPedidoVendible } from "@/lib/erp2/ordenes";
import { marcarPedidoFacturado, validarPedidoCobrable } from "@/lib/pedidos/server/pedidos-pg";
import { marcarPresupuestoVendido, presupuestoParaCaja } from "@/lib/presupuestos/server/presupuestos-pg";
import { ESTADOS_IMPRIMIBLES, prepararFacturaElectronica } from "@/lib/sifen/preparar-factura-electronica";

export const runtime = "nodejs";

/** La empresa factura con SIFEN (modo "sifen" y configuración SIFEN activa). */
async function facturaConSifen(pool: Pool, empresaId: string): Promise<boolean> {
  try {
    const { rows } = await pool.query(
      `SELECT 1 FROM neura.empresa_facturacion_modo m
         JOIN neura.empresa_sifen_config s ON s.empresa_id = m.empresa_id AND s.activo
        WHERE m.empresa_id = $1::uuid AND m.modo = 'sifen' AND m.activo`,
      [empresaId]
    );
    return rows.length > 0;
  } catch {
    return false;
  }
}

/**
 * Venta del POS. Con factura: crea la factura de Neura (se emite a SIFEN desde Facturas) y, al
 * contado, su cobro. Ver `crearVenta`.
 *
 * `orden_compra_id` (opcional): la venta viene de un pedido de Comercial ya recibido
 * (Órdenes de venta → "Vender"). Se valida ANTES de cobrar que el pedido siga por vender
 * y que el usuario pueda venderlo; después de cobrar, el pedido queda 'vendida' con su venta.
 *
 * `pedido_venta_id` (opcional): Ventas → Pedidos → "Cobrar en caja". Igual: se valida antes y,
 * hecha la venta, el pedido queda 'facturado' ligado a ella.
 *
 * `presupuesto_venta_id` (opcional): Ventas → Presupuestos → "Cobrar en caja". Se valida antes y,
 * hecha la venta, el presupuesto queda 'convertido' ligado a ella; la comisión es de su vendedor.
 */
export async function POST(request: Request) {
  try {
    const c = await ctxV2(request, "ventas");
    const b = (await request.json().catch(() => null)) as (VentaInput & { orden_compra_id?: string | null; pedido_venta_id?: string | null; presupuesto_venta_id?: string | null }) | null;
    if (!b) throw new ErrorV2("Faltan los datos de la venta");
    const quien = { empresaId: c.empresaId, usuarioId: c.usuarioId, esAdmin: c.esAdmin };
    const ordenId = esUuid(b.orden_compra_id) ? (b.orden_compra_id as string) : null;
    if (ordenId) await validarPedidoVendible(c.pool, quien, ordenId);
    const pedidoVentaId = esUuid(b.pedido_venta_id) ? (b.pedido_venta_id as string) : null;
    if (pedidoVentaId) await validarPedidoCobrable(c.pool, c.empresaId, pedidoVentaId);
    const presupuestoVentaId = esUuid(b.presupuesto_venta_id) ? (b.presupuesto_venta_id as string) : null;
    const presu = presupuestoVentaId ? await presupuestoParaCaja(c.pool, c.empresaId, presupuestoVentaId) : null;
    const venta = await crearVenta(c.pool, usrCaja(c), b);
    let aviso_pedido: string | undefined;
    if (ordenId) {
      // La venta ya está hecha: si falla el enlace no se pierde, solo queda el pedido "por vender".
      try {
        await marcarPedidoVendido(c.pool, quien, ordenId, venta.venta_id);
        aviso_pedido = "El pedido quedó como vendido.";
      } catch (e) {
        console.error("[POST /caja/venta] marcarPedidoVendido", e instanceof Error ? e.message : e);
      }
    }
    if (pedidoVentaId) {
      try {
        await marcarPedidoFacturado(c.pool, { empresaId: c.empresaId, usuarioId: c.usuarioId, nombre: c.nombre }, pedidoVentaId, venta.venta_id, venta.numero_control);
        aviso_pedido = "El pedido quedó como facturado.";
      } catch (e) {
        console.error("[POST /caja/venta] marcarPedidoFacturado", e instanceof Error ? e.message : e);
        aviso_pedido = "La venta se hizo, pero el pedido no se pudo marcar como facturado: avisá a soporte.";
      }
    }
    if (presu) {
      try {
        await marcarPresupuestoVendido(c.pool, { empresaId: c.empresaId, usuarioId: c.usuarioId, nombre: c.nombre }, presu.id, venta.venta_id, venta.numero_control);
        aviso_pedido = `El presupuesto #${presu.numero} quedó como vendido.`;
      } catch (e) {
        console.error("[POST /caja/venta] marcarPresupuestoVendido", e instanceof Error ? e.message : e);
        aviso_pedido = "La venta se hizo, pero el presupuesto no se pudo marcar como vendido: avisá a soporte.";
      }
    }
    // Comisión del vendedor (3 % de los productos): se gana al cobrar. Si falla, la venta no se toca.
    let comision: { vendedor_nombre: string; monto: number } | null = null;
    if (!venta.reusada) {
      try {
        comision = await registrarComisionVenta(c.pool, { empresaId: c.empresaId, ventaId: venta.venta_id, pedidoVentaId, cajeroId: c.usuarioId, vendedorId: presu?.vendedor_usuario_id ?? null });
        if (comision && aviso_pedido) aviso_pedido += ` Comisión de ${comision.vendedor_nombre}: Gs. ${Math.round(comision.monto).toLocaleString("es-PY")}.`;
      } catch (e) {
        console.error("[POST /caja/venta] registrarComisionVenta", e instanceof Error ? e.message : e);
      }
    }
    // Compras: la venta genera su solicitud de compra; se aprueba (Solicitudes) y después pasa a "Por pagar".
    if (!venta.reusada && (pedidoVentaId || presu)) {
      try {
        const oc = await enviarVentaAPorPagar(c.pool, { empresaId: c.empresaId, ventaId: venta.venta_id, pedidoId: pedidoVentaId, usuarioId: c.usuarioId, nombre: c.nombre });
        if (oc && aviso_pedido) aviso_pedido += ` La compra ${oc.numero} pasó a aprobación.`;
      } catch (e) {
        console.error("[POST /caja/venta] enviarVentaAPorPagar", e instanceof Error ? e.message : e);
      }
    }
    // Factura electrónica: se genera y firma ya (para imprimirla al instante); a SIFEN se manda
    // con el envío del final del día. Si falla, la venta no se toca: se reintenta desde Facturas.
    let factura_electronica: { estado: string | null; imprimible: boolean; error?: string } | undefined;
    if (venta.factura_id && !venta.reusada && (await facturaConSifen(c.pool, c.empresaId))) {
      const r = await prepararFacturaElectronica(request, venta.factura_id);
      factura_electronica = { ...r, imprimible: !!r.estado && ESTADOS_IMPRIMIBLES.has(r.estado) };
    }
    return ok({ ...venta, aviso_pedido, comision, factura_electronica }, 201);
  } catch (err) {
    return fallo(err, "POST /caja/venta");
  }
}
