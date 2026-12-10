import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { buscarProductos } from "@/lib/pedidos/server/pedidos-pg";

export const runtime = "nodejs";

/** GET /api/v2/pedidos/productos?q= — buscador de productos para cargar un pedido. */
export async function GET(request: Request) {
  try {
    const c = await ctxV2(request, "ventas");
    const q = (new URL(request.url).searchParams.get("q") ?? "").slice(0, 80);
    return ok(await buscarProductos(c.pool, c.empresaId, q));
  } catch (err) {
    return fallo(err, "GET /pedidos/productos");
  }
}
