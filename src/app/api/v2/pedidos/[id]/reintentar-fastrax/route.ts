import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { reintentarFastrax } from "@/lib/pedidos/server/pedidos-pg";

export const runtime = "nodejs";
type P = { params: Promise<{ id: string }> };

/** POST /api/v2/pedidos/[id]/reintentar-fastrax — vuelve a la cola un envío a Fastrax con error. */
export async function POST(request: Request, { params }: P) {
  try {
    const c = await ctxV2(request, "ventas");
    const { id } = await params;
    return ok(await reintentarFastrax(c.pool, { empresaId: c.empresaId, usuarioId: c.usuarioId, nombre: c.nombre }, id));
  } catch (err) {
    return fallo(err, "POST /pedidos/[id]/reintentar-fastrax");
  }
}
