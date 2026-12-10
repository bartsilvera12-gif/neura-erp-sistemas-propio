import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { pedidoParaCaja } from "@/lib/pedidos/server/pedidos-pg";

export const runtime = "nodejs";
type P = { params: Promise<{ id: string }> };

/** GET /api/v2/pedidos/[id]/caja — lo que Caja carga en el carrito ("Cobrar en caja"). */
export async function GET(request: Request, { params }: P) {
  try {
    const c = await ctxV2(request, "ventas");
    const { id } = await params;
    return ok(await pedidoParaCaja(c.pool, c.empresaId, id));
  } catch (err) {
    return fallo(err, "GET /pedidos/[id]/caja");
  }
}
