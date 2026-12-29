import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { listarPorCobrar } from "@/lib/pedidos/server/pedidos-pg";

export const runtime = "nodejs";

/** GET /api/v2/pedidos/por-cobrar — pedidos listos o entregados que todavía no pasaron por caja. */
export async function GET(request: Request) {
  try {
    const c = await ctxV2(request, "ventas");
    return ok(await listarPorCobrar(c.pool, c.empresaId));
  } catch (err) {
    return fallo(err, "GET /pedidos/por-cobrar");
  }
}
