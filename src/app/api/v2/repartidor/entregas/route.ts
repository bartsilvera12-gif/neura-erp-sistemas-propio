import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { entregasDelRepartidor } from "@/lib/delivery/server/delivery-pg";

export const runtime = "nodejs";

/** GET /api/v2/repartidor/entregas?fecha= — solo las entregas asignadas a quien consulta. */
export async function GET(request: Request) {
  try {
    const c = await ctxV2(request, null);
    const f = new URL(request.url).searchParams.get("fecha");
    const fecha = f && /^\d{4}-\d{2}-\d{2}$/.test(f) ? f : new Date().toLocaleDateString("en-CA", { timeZone: "America/Asuncion" });
    return ok({ fecha, entregas: await entregasDelRepartidor(c.pool, c.empresaId, c.usuarioId, fecha), nombre: c.nombre });
  } catch (err) {
    return fallo(err, "GET /repartidor/entregas");
  }
}
