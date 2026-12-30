import { ctxV2, ErrorV2, fallo, ok } from "@/lib/erp2/server";
import { esDirectorioCompra, resolverCompraDirectorio } from "@/lib/compras/compra-directorio";
import { notificarFlujoCompra } from "@/lib/compras/solicitud-notificar";

export const runtime = "nodejs";
type P = { params: Promise<{ id: string }> };

/**
 * POST /api/v2/compras/directorio/[id] { accion: "aprobar" | "rechazar", motivo? }
 * Decisión final de Directorio. Aprobada → pasa a "Por pagar" y le avisa a quien paga.
 */
export async function POST(request: Request, { params }: P) {
  try {
    const c = await ctxV2(request, null);
    if (!(await esDirectorioCompra(c.empresaId, c.usuarioId))) throw new ErrorV2("Solo Directorio puede aprobar esta compra.", 403);
    const { id } = await params;
    const b = (await request.json().catch(() => ({}))) as { accion?: string; motivo?: string };
    const accion = b.accion === "rechazar" ? "rechazar" : "aprobar";
    const motivo = String(b.motivo ?? "");
    const r = await resolverCompraDirectorio(c.pool, { empresaId: c.empresaId, usuarioId: c.usuarioId }, id, accion, motivo);
    await notificarFlujoCompra(c.empresaId, accion === "aprobar"
      ? { evento: "confirmada", ordenId: id, actorId: c.usuarioId }
      : { evento: "rechazada", ordenId: id, actorId: c.usuarioId, motivo });
    return ok(r);
  } catch (err) {
    return fallo(err, "POST /compras/directorio/[id]");
  }
}
