import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { pedidoParaCaja } from "@/lib/erp2/ordenes";

export const runtime = "nodejs";

/** GET /api/v2/compras/por-vender/[id] — lo recibido del pedido, para abrir la Caja con todo cargado. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const c = await ctxV2(request, "ventas");
    const { id } = await params;
    return ok(await pedidoParaCaja(c.pool, { empresaId: c.empresaId, usuarioId: c.usuarioId, esAdmin: c.esAdmin }, id));
  } catch (err) {
    return fallo(err, "GET /compras/por-vender/[id]");
  }
}
