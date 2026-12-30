import { ctxV2, ErrorV2, esUuid, fallo, ok } from "@/lib/erp2/server";
import { confirmarSolicitud } from "@/lib/erp2/ordenes";
import { OrdenError } from "@/lib/ordenes/server/ordenes-pg";
import { notificarFlujoCompra } from "@/lib/compras/solicitud-notificar";
import { esDirectorioCompra, etapaCompra, notificarDirectorioCompra } from "@/lib/compras/compra-directorio";

export const runtime = "nodejs";
type P = { params: Promise<{ id: string }> };

/**
 * POST /api/v2/compras/solicitudes/[id]/confirmar
 * Solicitud común: quien confirma la aprueba (opcionalmente con líneas ajustadas) → 'aprobada'.
 * Compra de una venta cobrada en caja (igual que Gastos): el encargado da el VISTO BUENO y le
 * avisa a Directorio; la aprobación final es de Directorio y recién ahí pasa a "Por pagar".
 */
export async function POST(request: Request, { params }: P) {
  try {
    const c = await ctxV2(request, "compras");
    const { id } = await params;
    if (!esUuid(id)) throw new ErrorV2("Solicitud no encontrada", 404);
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    try {
      const etapa = await etapaCompra(c.pool, c.empresaId, id);
      const directorio = etapa.de_venta ? await esDirectorioCompra(c.empresaId, c.usuarioId) : false;
      if (etapa.de_venta && !directorio) {
        if (etapa.estado === "solicitada" && etapa.con_visto_bueno) throw new ErrorV2("Ya tiene el visto bueno: está esperando la aprobación de Directorio.", 409);
        const r = await confirmarSolicitud(c.pool, { empresaId: c.empresaId, usuarioId: c.usuarioId }, id, b, { soloVistoBueno: true });
        await notificarDirectorioCompra(c.pool, c.empresaId, id, c.usuarioId);
        return ok({ ...r, etapa: "directorio", mensaje: "Visto bueno dado. Se le avisó a Directorio para la aprobación final." });
      }
      const r = await confirmarSolicitud(c.pool, { empresaId: c.empresaId, usuarioId: c.usuarioId }, id, b);
      await notificarFlujoCompra(c.empresaId, { evento: "confirmada", ordenId: id, actorId: c.usuarioId });
      return ok(r);
    } catch (e) {
      if (e instanceof OrdenError) throw new ErrorV2(e.message);
      throw e;
    }
  } catch (err) {
    return fallo(err, "POST /compras/solicitudes/[id]/confirmar");
  }
}
