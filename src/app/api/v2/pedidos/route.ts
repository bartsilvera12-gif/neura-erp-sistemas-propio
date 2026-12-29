import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { crearPedido, listarPedidos } from "@/lib/pedidos/server/pedidos-pg";

export const runtime = "nodejs";

/** GET /api/v2/pedidos — bandeja de pedidos (?estado, ?origen, ?q, ?desde, ?hasta). */
export async function GET(request: Request) {
  try {
    const c = await ctxV2(request, "ventas");
    const s = new URL(request.url).searchParams;
    return ok(await listarPedidos(c.pool, c.empresaId, {
      estado: s.get("estado"), origen: s.get("origen"), texto: s.get("q"), desde: s.get("desde"), hasta: s.get("hasta"),
    }));
  } catch (err) {
    return fallo(err, "GET /pedidos");
  }
}

/** POST /api/v2/pedidos — pedido cargado en el sistema (origen 'erp'). */
export async function POST(request: Request) {
  try {
    const c = await ctxV2(request, "ventas");
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (!c.esAdmin) delete b.vendedor_id; // el vendedor lo elige solo un administrador
    return ok(await crearPedido(c.pool, { empresaId: c.empresaId, usuarioId: c.usuarioId, nombre: c.nombre }, b), 201);
  } catch (err) {
    return fallo(err, "POST /pedidos");
  }
}
