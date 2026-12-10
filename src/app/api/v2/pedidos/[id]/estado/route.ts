import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { cambiarEstado } from "@/lib/pedidos/server/pedidos-pg";

export const runtime = "nodejs";
type P = { params: Promise<{ id: string }> };

/** POST /api/v2/pedidos/[id]/estado — { estado, motivo? }. */
export async function POST(request: Request, { params }: P) {
  try {
    const c = await ctxV2(request, "ventas");
    const { id } = await params;
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    await cambiarEstado(c.pool, { empresaId: c.empresaId, usuarioId: c.usuarioId, nombre: c.nombre }, id, b);
    return ok({ id });
  } catch (err) {
    return fallo(err, "POST /pedidos/[id]/estado");
  }
}
