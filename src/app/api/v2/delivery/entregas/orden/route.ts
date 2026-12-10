import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { ordenarRuta } from "@/lib/delivery/server/delivery-pg";

export const runtime = "nodejs";

/** POST /api/v2/delivery/entregas/orden — { ids: [...] } en el orden de la ruta. */
export async function POST(request: Request) {
  try {
    const c = await ctxV2(request, "ventas");
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return ok(await ordenarRuta(c.pool, c.empresaId, b.ids));
  } catch (err) {
    return fallo(err, "POST /delivery/entregas/orden");
  }
}
