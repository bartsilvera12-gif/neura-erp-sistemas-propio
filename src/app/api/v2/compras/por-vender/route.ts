import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { listarPorVender } from "@/lib/erp2/ordenes";

export const runtime = "nodejs";

/**
 * GET /api/v2/compras/por-vender
 * Pedidos de Comercial ya recibidos, esperando la venta (se muestran en Órdenes de venta).
 * El comercial ve solo los suyos; los administradores, todos. Pide el módulo "ventas"
 * (es la pantalla de Caja), no "compras".
 */
export async function GET(request: Request) {
  try {
    const c = await ctxV2(request, "ventas");
    return ok(await listarPorVender(c.pool, { empresaId: c.empresaId, usuarioId: c.usuarioId, esAdmin: c.esAdmin }, new URL(request.url).searchParams));
  } catch (err) {
    return fallo(err, "GET /compras/por-vender");
  }
}
