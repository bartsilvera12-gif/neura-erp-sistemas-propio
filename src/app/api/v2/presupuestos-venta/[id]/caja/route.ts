import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { asegurarClienteDeVenta } from "@/lib/pedidos/server/cliente-venta";
import { presupuestoParaCaja } from "@/lib/presupuestos/server/presupuestos-pg";

export const runtime = "nodejs";
type P = { params: Promise<{ id: string }> };

/** GET /api/v2/presupuestos-venta/[id]/caja — lo que Caja carga en el carrito ("Cobrar en caja"). */
export async function GET(request: Request, { params }: P) {
  try {
    const c = await ctxV2(request, "ventas");
    const { id } = await params;
    // El cliente cargado a mano pasa a Clientes (o se completa su cédula/RUC) para poder facturarle.
    await asegurarClienteDeVenta(c.pool, c.empresaId, "presupuestos_venta", id).catch((e) => console.error("[caja] cliente de la venta:", e));
    return ok(await presupuestoParaCaja(c.pool, c.empresaId, id));
  } catch (err) {
    return fallo(err, "GET /presupuestos-venta/[id]/caja");
  }
}
