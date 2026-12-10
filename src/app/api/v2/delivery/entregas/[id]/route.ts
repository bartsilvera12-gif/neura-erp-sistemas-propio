import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { asignarEntrega } from "@/lib/delivery/server/delivery-pg";

export const runtime = "nodejs";
type P = { params: Promise<{ id: string }> };

/** PATCH /api/v2/delivery/entregas/[id] — { repartidor_usuario_id?, fecha?, orden_ruta? }. */
export async function PATCH(request: Request, { params }: P) {
  try {
    const c = await ctxV2(request, "ventas");
    const { id } = await params;
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return ok(await asignarEntrega(c.pool, { empresaId: c.empresaId, usuarioId: c.usuarioId, nombre: c.nombre }, id, b));
  } catch (err) {
    return fallo(err, "PATCH /delivery/entregas/[id]");
  }
}
