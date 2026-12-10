import { ctxV2, ErrorV2, fallo, ok } from "@/lib/erp2/server";
import { guardarZona } from "@/lib/delivery/server/delivery-pg";

export const runtime = "nodejs";

/** POST /api/v2/delivery/zonas — alta o edición ({ id? , nombre, costo, activa, orden }) (solo admin). */
export async function POST(request: Request) {
  try {
    const c = await ctxV2(request, "ventas");
    if (!c.esAdmin) throw new ErrorV2("Solo un administrador puede editar las zonas.", 403);
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return ok(await guardarZona(c.pool, c.empresaId, b));
  } catch (err) {
    return fallo(err, "POST /delivery/zonas");
  }
}
