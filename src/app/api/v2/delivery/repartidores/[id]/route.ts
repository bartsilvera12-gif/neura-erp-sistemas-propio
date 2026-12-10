import { ctxV2, ErrorV2, fallo, ok } from "@/lib/erp2/server";
import { borrarRepartidor } from "@/lib/delivery/server/delivery-pg";

export const runtime = "nodejs";
type P = { params: Promise<{ id: string }> };

/** DELETE /api/v2/delivery/repartidores/[id] — lo desactiva. */
export async function DELETE(request: Request, { params }: P) {
  try {
    const c = await ctxV2(request, "ventas");
    if (!c.esAdmin) throw new ErrorV2("Solo un administrador puede editar los repartidores.", 403);
    const { id } = await params;
    return ok(await borrarRepartidor(c.pool, c.empresaId, id));
  } catch (err) {
    return fallo(err, "DELETE /delivery/repartidores/[id]");
  }
}
