import { randomUUID } from "node:crypto";
import { ctxV2, ErrorV2, esUuid, fallo, ok } from "@/lib/erp2/server";
import { getTenantSupabaseFromAuth } from "@/lib/supabase/tenant-api";
import {
  ALLOWED_IMAGE_EXT,
  ALLOWED_IMAGE_MIME,
  MAX_IMAGE_BYTES,
  PRODUCTOS_IMAGENES_BUCKET,
  ensureProductosImagenesBucket,
} from "@/lib/inventario/imagen-storage";

export const runtime = "nodejs";
type P = { params: Promise<{ id: string }> };

async function storage(request: Request) {
  const t = await getTenantSupabaseFromAuth(request);
  if (!t) throw new ErrorV2("Sesión vencida", 401);
  return t.supabase;
}

/** Fija (o quita) la foto y devuelve el path anterior para borrarlo del bucket. */
async function fijar(c: Awaited<ReturnType<typeof ctxV2>>, id: string, url: string | null, path: string | null) {
  if (!esUuid(id)) throw new ErrorV2("Categoría no encontrada", 404);
  const { rows } = await c.pool.query(
    `UPDATE neura.categorias_productos n SET imagen_web_url = $3, imagen_path = $4, updated_at = now()
       FROM neura.categorias_productos v
      WHERE n.id = $1::uuid AND n.empresa_id = $2::uuid AND v.id = n.id
      RETURNING v.imagen_path AS anterior`,
    [id, c.empresaId, url, path]
  );
  if (!rows[0]) throw new ErrorV2("Categoría no encontrada", 404);
  return (rows[0].anterior as string | null) ?? null;
}

/**
 * POST multipart (`file`): foto de la categoría en Neura Market. Va al bucket público
 * `productos-imagenes` ({empresa}/categorias/{id}/{uuid}.ext) y reemplaza la anterior.
 */
export async function POST(request: Request, { params }: P) {
  try {
    const c = await ctxV2(request, "inventario");
    const { id } = await params;
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new ErrorV2("Falta la imagen");
    if (!ALLOWED_IMAGE_MIME.has(file.type)) throw new ErrorV2("Formato no permitido. Usá JPG, PNG o WebP.");
    if (file.size > MAX_IMAGE_BYTES) throw new ErrorV2(`Imagen demasiado grande (máx. ${Math.round(MAX_IMAGE_BYTES / 1024 / 1024)} MB).`, 413);

    const sb = await storage(request);
    await ensureProductosImagenesBucket(sb);
    const path = `${c.empresaId}/categorias/${id}/${randomUUID()}.${ALLOWED_IMAGE_EXT[file.type]}`;
    const up = await sb.storage.from(PRODUCTOS_IMAGENES_BUCKET).upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type });
    if (up.error) throw new ErrorV2("No se pudo subir la imagen.", 500);
    const url = sb.storage.from(PRODUCTOS_IMAGENES_BUCKET).getPublicUrl(path).data.publicUrl;

    let anterior: string | null;
    try {
      anterior = await fijar(c, id, url, path);
    } catch (e) {
      await sb.storage.from(PRODUCTOS_IMAGENES_BUCKET).remove([path]).catch(() => {});
      throw e;
    }
    if (anterior && anterior !== path) await sb.storage.from(PRODUCTOS_IMAGENES_BUCKET).remove([anterior]).catch(() => {});
    return ok({ foto_url: url, foto_path: path });
  } catch (err) {
    return fallo(err, "POST /inventario/categorias/[id]/foto");
  }
}

/** DELETE: quita la foto (la web muestra el fondo de marca). */
export async function DELETE(request: Request, { params }: P) {
  try {
    const c = await ctxV2(request, "inventario");
    const { id } = await params;
    const anterior = await fijar(c, id, null, null);
    if (anterior) {
      const sb = await storage(request);
      await sb.storage.from(PRODUCTOS_IMAGENES_BUCKET).remove([anterior]).catch(() => {});
    }
    return ok({ ok: true });
  } catch (err) {
    return fallo(err, "DELETE /inventario/categorias/[id]/foto");
  }
}
