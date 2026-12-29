import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { actualizarPresupuesto, unPresupuesto } from "@/lib/presupuestos/server/presupuestos-pg";

export const runtime = "nodejs";
type P = { params: Promise<{ id: string }> };

/** GET /api/v2/presupuestos-venta/[id] — ficha completa. */
export async function GET(request: Request, { params }: P) {
  try {
    const c = await ctxV2(request, "ventas");
    const { id } = await params;
    return ok(await unPresupuesto(c.pool, c.empresaId, id));
  } catch (err) {
    return fallo(err, "GET /presupuestos-venta/[id]");
  }
}

/** PUT /api/v2/presupuestos-venta/[id] — edición (mientras no pasó a pedido ni a venta). */
export async function PUT(request: Request, { params }: P) {
  try {
    const c = await ctxV2(request, "ventas");
    const { id } = await params;
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (!c.esAdmin) delete b.vendedor_id; // el vendedor lo elige solo un administrador
    return ok(await actualizarPresupuesto(c.pool, { empresaId: c.empresaId, usuarioId: c.usuarioId, nombre: c.nombre }, id, b));
  } catch (err) {
    return fallo(err, "PUT /presupuestos-venta/[id]");
  }
}
