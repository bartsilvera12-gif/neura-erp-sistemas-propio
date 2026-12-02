import { ctxV2, ErrorV2, esUuid, fallo, ok } from "@/lib/erp2/server";
import { crearVenta, usrCaja, type VentaInput } from "@/lib/erp2/caja";
import { marcarPedidoVendido, validarPedidoVendible } from "@/lib/erp2/ordenes";

export const runtime = "nodejs";

/**
 * Venta del POS. Con factura: crea la factura de Neura (se emite a SIFEN desde Facturas) y, al
 * contado, su cobro. Ver `crearVenta`.
 *
 * `orden_compra_id` (opcional): la venta viene de un pedido de Comercial ya recibido
 * (Órdenes de venta → "Vender"). Se valida ANTES de cobrar que el pedido siga por vender
 * y que el usuario pueda venderlo; después de cobrar, el pedido queda 'vendida' con su venta.
 */
export async function POST(request: Request) {
  try {
    const c = await ctxV2(request, "ventas");
    const b = (await request.json().catch(() => null)) as (VentaInput & { orden_compra_id?: string | null }) | null;
    if (!b) throw new ErrorV2("Faltan los datos de la venta");
    const quien = { empresaId: c.empresaId, usuarioId: c.usuarioId, esAdmin: c.esAdmin };
    const ordenId = esUuid(b.orden_compra_id) ? (b.orden_compra_id as string) : null;
    if (ordenId) await validarPedidoVendible(c.pool, quien, ordenId);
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
    return ok({ ...venta, aviso_pedido }, 201);
  } catch (err) {
    return fallo(err, "POST /caja/venta");
  }
}
