import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { seguimientoVentas } from "@/lib/pedidos/server/seguimiento-pg";

export const runtime = "nodejs";

/** GET /api/v2/pedidos/seguimiento?vendedor=&mes=YYYY-MM — el recorrido presupuesto → pedido → caja. */
export async function GET(request: Request) {
  try {
    const c = await ctxV2(request, "ventas");
    const s = new URL(request.url).searchParams;
    // Un vendedor ve solo lo suyo; un administrador elige (vacío = todos).
    const vendedor = c.esAdmin ? s.get("vendedor") : c.usuarioId;
    return ok({ ...(await seguimientoVentas(c.pool, c.empresaId, { vendedor, mes: s.get("mes") })), ve_todo: c.esAdmin });
  } catch (err) {
    return fallo(err, "GET /pedidos/seguimiento");
  }
}
