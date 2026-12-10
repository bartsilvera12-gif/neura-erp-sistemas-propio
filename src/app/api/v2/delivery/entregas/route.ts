import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { listarEntregas } from "@/lib/delivery/server/delivery-pg";

export const runtime = "nodejs";

/** GET /api/v2/delivery/entregas — ?fecha | ?desde, ?estado, ?repartidor, ?sin_asignar=1. */
export async function GET(request: Request) {
  try {
    const c = await ctxV2(request, "ventas");
    const s = new URL(request.url).searchParams;
    return ok(await listarEntregas(c.pool, c.empresaId, {
      fecha: s.get("fecha"), desde: s.get("desde"), estado: s.get("estado"), repartidor: s.get("repartidor"),
      sinAsignar: s.get("sin_asignar") === "1",
    }));
  } catch (err) {
    return fallo(err, "GET /delivery/entregas");
  }
}
