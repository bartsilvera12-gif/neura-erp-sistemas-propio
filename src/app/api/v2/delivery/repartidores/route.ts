import { ctxV2, ErrorV2, fallo, ok } from "@/lib/erp2/server";
import { guardarRepartidor } from "@/lib/delivery/server/delivery-pg";

export const runtime = "nodejs";

/** POST /api/v2/delivery/repartidores — { usuario_id, nombre?, telefono?, activo? } (solo admin). */
export async function POST(request: Request) {
  try {
    const c = await ctxV2(request, "ventas");
    if (!c.esAdmin) throw new ErrorV2("Solo un administrador puede editar los repartidores.", 403);
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return ok(await guardarRepartidor(c.pool, c.empresaId, b));
  } catch (err) {
    return fallo(err, "POST /delivery/repartidores");
  }
}
