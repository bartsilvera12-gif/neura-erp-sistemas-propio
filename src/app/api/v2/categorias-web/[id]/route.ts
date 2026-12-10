import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { getTenantSupabaseFromAuth } from "@/lib/supabase/tenant-api";
import { PRODUCTOS_IMAGENES_BUCKET } from "@/lib/inventario/imagen-storage";
import { borrarCategoriaWeb, editarCategoriaWeb, moverCategoriaWeb } from "@/lib/inventario/server/categorias-web-pg";

export const runtime = "nodejs";
type P = { params: Promise<{ id: string }> };

/** PATCH — { nombre?, visible?, en_inicio?, foto_pos? } o { mover: "arriba" | "abajo" }. */
export async function PATCH(request: Request, { params }: P) {
  try {
    const c = await ctxV2(request, "inventario");
    const { id } = await params;
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    if (b.mover === "arriba" || b.mover === "abajo") return ok(await moverCategoriaWeb(c.pool, c.empresaId, id, b.mover));
    return ok(await editarCategoriaWeb(c.pool, c.empresaId, id, b));
  } catch (err) {
    return fallo(err, "PATCH /categorias-web/[id]");
  }
}

/** DELETE — solo si ningún producto la usa; borra también sus fotos del bucket. */
export async function DELETE(request: Request, { params }: P) {
  try {
    const c = await ctxV2(request, "inventario");
    const { id } = await params;
    const r = await borrarCategoriaWeb(c.pool, c.empresaId, id);
    if (r.fotos.length) {
      const t = await getTenantSupabaseFromAuth(request);
      await t?.supabase.storage.from(PRODUCTOS_IMAGENES_BUCKET).remove(r.fotos).catch(() => {});
    }
    return ok({ ok: true });
  } catch (err) {
    return fallo(err, "DELETE /categorias-web/[id]");
  }
}
