import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { configDelivery } from "@/lib/pedidos/server/pedidos-pg";
import { listarZonas } from "@/lib/delivery/server/delivery-pg";

export const runtime = "nodejs";

/** GET /api/v2/pedidos/opciones — zonas activas y regla de entrega para el alta. */
export async function GET(request: Request) {
  try {
    const c = await ctxV2(request, "ventas");
    const [zonas, config] = await Promise.all([listarZonas(c.pool, c.empresaId, true), configDelivery(c.pool, c.empresaId)]);
    return ok({ zonas, config });
  } catch (err) {
    return fallo(err, "GET /pedidos/opciones");
  }
}
