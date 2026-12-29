import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { crearPresupuesto, listarPresupuestos } from "@/lib/presupuestos/server/presupuestos-pg";

export const runtime = "nodejs";

/** GET /api/v2/presupuestos-venta — lista (?estado, ?q). */
export async function GET(request: Request) {
  try {
    const c = await ctxV2(request, "ventas");
    const s = new URL(request.url).searchParams;
    return ok(await listarPresupuestos(c.pool, c.empresaId, { estado: s.get("estado"), texto: s.get("q") }));
  } catch (err) {
    return fallo(err, "GET /presupuestos-venta");
  }
}

/** POST /api/v2/presupuestos-venta — presupuesto nuevo. */
export async function POST(request: Request) {
  try {
    const c = await ctxV2(request, "ventas");
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (!c.esAdmin) delete b.vendedor_id; // el vendedor lo elige solo un administrador
    return ok(await crearPresupuesto(c.pool, { empresaId: c.empresaId, usuarioId: c.usuarioId, nombre: c.nombre }, b), 201);
  } catch (err) {
    return fallo(err, "POST /presupuestos-venta");
  }
}
