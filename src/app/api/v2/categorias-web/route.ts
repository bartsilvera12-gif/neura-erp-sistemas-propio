import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { crearCategoriaWeb, listarCategoriasWeb } from "@/lib/inventario/server/categorias-web-pg";

export const runtime = "nodejs";

/** GET /api/v2/categorias-web — categorías y subcategorías de Neura Market (con conteo de productos). */
export async function GET(request: Request) {
  try {
    const c = await ctxV2(request, "inventario");
    return ok({ categorias: await listarCategoriasWeb(c.pool, c.empresaId) });
  } catch (err) {
    return fallo(err, "GET /categorias-web");
  }
}

/** POST /api/v2/categorias-web — { nombre, padre_id? } */
export async function POST(request: Request) {
  try {
    const c = await ctxV2(request, "inventario");
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return ok(await crearCategoriaWeb(c.pool, c.empresaId, b), 201);
  } catch (err) {
    return fallo(err, "POST /categorias-web");
  }
}
