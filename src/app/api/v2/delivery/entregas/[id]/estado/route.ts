import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { cambiarEstadoEntrega } from "@/lib/delivery/server/delivery-pg";

export const runtime = "nodejs";
type P = { params: Promise<{ id: string }> };

/** POST /api/v2/delivery/entregas/[id]/estado — { estado, cobrado_monto?, cobrado_metodo?, motivo?, fecha? }. */
export async function POST(request: Request, { params }: P) {
  try {
    const c = await ctxV2(request, "ventas");
    const { id } = await params;
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return ok(await cambiarEstadoEntrega(c.pool, { empresaId: c.empresaId, usuarioId: c.usuarioId, nombre: c.nombre }, id, b));
  } catch (err) {
    return fallo(err, "POST /delivery/entregas/[id]/estado");
  }
}
