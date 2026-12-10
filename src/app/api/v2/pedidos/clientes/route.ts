import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { buscarClientes } from "@/lib/erp2/clientes";

export const runtime = "nodejs";

/** GET /api/v2/pedidos/clientes?q= — buscador de clientes para cargar un pedido. */
export async function GET(request: Request) {
  try {
    const c = await ctxV2(request, "ventas");
    const q = (new URL(request.url).searchParams.get("q") ?? "").trim().slice(0, 80);
    return ok(await buscarClientes(c.pool, c.empresaId, q, 15));
  } catch (err) {
    return fallo(err, "GET /pedidos/clientes");
  }
}
