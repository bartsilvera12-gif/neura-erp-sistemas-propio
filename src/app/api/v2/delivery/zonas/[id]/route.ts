import { ctxV2, ErrorV2, fallo, ok } from "@/lib/erp2/server";
import { borrarZona } from "@/lib/delivery/server/delivery-pg";

export const runtime = "nodejs";
type P = { params: Promise<{ id: string }> };

/** DELETE /api/v2/delivery/zonas/[id] — borra (o desactiva si ya se usó). */
export async function DELETE(request: Request, { params }: P) {
  try {
    const c = await ctxV2(request, "ventas");
    if (!c.esAdmin) throw new ErrorV2("Solo un administrador puede editar las zonas.", 403);
    const { id } = await params;
    return ok(await borrarZona(c.pool, c.empresaId, id));
  } catch (err) {
    return fallo(err, "DELETE /delivery/zonas/[id]");
  }
}
