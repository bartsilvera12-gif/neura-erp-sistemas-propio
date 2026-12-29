import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { accionPresupuesto } from "@/lib/presupuestos/server/presupuestos-pg";

export const runtime = "nodejs";
type P = { params: Promise<{ id: string }> };

/** POST /api/v2/presupuestos-venta/[id]/accion — { accion: enviado | aceptar | rechazar | reabrir | duplicar }. */
export async function POST(request: Request, { params }: P) {
  try {
    const c = await ctxV2(request, "ventas");
    const { id } = await params;
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return ok(await accionPresupuesto(c.pool, { empresaId: c.empresaId, usuarioId: c.usuarioId, nombre: c.nombre }, id, b));
  } catch (err) {
    return fallo(err, "POST /presupuestos-venta/[id]/accion");
  }
}
