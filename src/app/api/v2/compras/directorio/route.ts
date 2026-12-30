import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { esDirectorioCompra, listarComprasDirectorio } from "@/lib/compras/compra-directorio";

export const runtime = "nodejs";

/**
 * GET /api/v2/compras/directorio — compras de ventas con el visto bueno del encargado que esperan
 * la decisión de Directorio (aviso emergente). Para quien no es de Directorio, lista vacía.
 */
export async function GET(request: Request) {
  try {
    const c = await ctxV2(request, null);
    const es_directorio = await esDirectorioCompra(c.empresaId, c.usuarioId);
    return ok({ es_directorio, compras: es_directorio ? await listarComprasDirectorio(c.pool, c.empresaId) : [] });
  } catch (err) {
    return fallo(err, "GET /compras/directorio");
  }
}
