import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { editarPedido, unPedido } from "@/lib/pedidos/server/pedidos-pg";

export const runtime = "nodejs";
type P = { params: Promise<{ id: string }> };

/** GET /api/v2/pedidos/[id] — detalle con ítems, historial y entrega. */
export async function GET(request: Request, { params }: P) {
  try {
    const c = await ctxV2(request, "ventas");
    const { id } = await params;
    return ok(await unPedido(c.pool, c.empresaId, id));
  } catch (err) {
    return fallo(err, "GET /pedidos/[id]");
  }
}

/** PATCH /api/v2/pedidos/[id] — datos de entrega, fecha y observaciones. */
export async function PATCH(request: Request, { params }: P) {
  try {
    const c = await ctxV2(request, "ventas");
    const { id } = await params;
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return ok(await editarPedido(c.pool, { empresaId: c.empresaId, usuarioId: c.usuarioId, nombre: c.nombre }, id, b));
  } catch (err) {
    return fallo(err, "PATCH /pedidos/[id]");
  }
}
