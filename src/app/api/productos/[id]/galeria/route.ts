import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { getTenantSupabaseFromAuth } from "@/lib/supabase/tenant-api";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { successResponse, errorResponse } from "@/lib/api/response";
import { API_ERRORS } from "@/lib/api/errors";
import {
  ALLOWED_IMAGE_EXT,
  ALLOWED_IMAGE_MIME,
  MAX_IMAGE_BYTES,
  PRODUCTOS_IMAGENES_BUCKET,
  ensureProductosImagenesBucket,
  pathBelongsToEmpresa,
} from "@/lib/inventario/imagen-storage";
import { getProductoPg, updateProductoPg, type GaleriaFotoRow } from "@/lib/inventario/server/productos-pg";

const MAX_FOTOS_GALERIA = 10;

function normalizarGaleria(g: GaleriaFotoRow[] | null): GaleriaFotoRow[] {
  return (Array.isArray(g) ? g : []).map((f, i) => ({ ...f, orden: i }));
}

/** POST multipart (`file`): sube una foto a la galería web del producto. */
export async function POST(
  request: NextRequest,
  ctxParams: { params: Promise<{ id: string }> }
) {
  try {
    const { id: productoId } = await ctxParams.params;
    const ctx = await getTenantSupabaseFromAuth(request);
    if (!ctx) {
      return NextResponse.json(errorResponse(API_ERRORS.UNAUTHORIZED), { status: 401 });
    }
    const { supabase, auth } = ctx;
    const empresaId = auth.empresa_id;
    const schema = await fetchDataSchemaForEmpresaId(empresaId);

    const prod = await getProductoPg(schema, empresaId, productoId);
    if (!prod) {
      return NextResponse.json(errorResponse(API_ERRORS.NOT_FOUND), { status: 404 });
    }
    const galeria = normalizarGaleria(prod.galeria);
    if (galeria.length >= MAX_FOTOS_GALERIA) {
      return NextResponse.json(
        errorResponse(`La galería admite hasta ${MAX_FOTOS_GALERIA} fotos.`),
        { status: 400 }
      );
    }

    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json(errorResponse("Falta el archivo (campo 'file')."), { status: 400 });
    }
    if (!ALLOWED_IMAGE_MIME.has(file.type)) {
      return NextResponse.json(errorResponse("Formato no permitido. Usá JPG, PNG o WebP."), { status: 400 });
    }
    if (file.size > MAX_IMAGE_BYTES) {
      const mb = (MAX_IMAGE_BYTES / 1024 / 1024).toFixed(0);
      return NextResponse.json(errorResponse(`Imagen demasiado grande (máx. ${mb} MB).`), { status: 413 });
    }

    await ensureProductosImagenesBucket(supabase);

    const path = `${empresaId}/${productoId}/galeria/${randomUUID()}.${ALLOWED_IMAGE_EXT[file.type]}`;
    const up = await supabase.storage
      .from(PRODUCTOS_IMAGENES_BUCKET)
      .upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type });
    if (up.error) {
      console.error("[/api/productos/[id]/galeria POST] upload", { schema, empresaId, productoId, message: up.error.message });
      return NextResponse.json(errorResponse("No se pudo subir la imagen."), { status: 500 });
    }

    // El bucket es público: la web (Neura Market) muestra la galería sin firmar URLs.
    const url = supabase.storage.from(PRODUCTOS_IMAGENES_BUCKET).getPublicUrl(path).data.publicUrl;
    const item: GaleriaFotoRow = { path, url, orden: galeria.length };
    const nueva = [...galeria, item];
    const updated = await updateProductoPg(schema, empresaId, productoId, { galeria: nueva });
    if (!updated) {
      await supabase.storage.from(PRODUCTOS_IMAGENES_BUCKET).remove([path]);
      return NextResponse.json(errorResponse("No se pudo asociar la imagen al producto."), { status: 500 });
    }
    return NextResponse.json(successResponse({ item, galeria: nueva }));
  } catch (err) {
    console.error("[/api/productos/[id]/galeria POST]", err instanceof Error ? err.message : err);
    return NextResponse.json(errorResponse("No se pudo subir la imagen."), { status: 500 });
  }
}

/** DELETE ?path=…: quita una foto subida de la galería y la borra del bucket. */
export async function DELETE(
  request: NextRequest,
  ctxParams: { params: Promise<{ id: string }> }
) {
  try {
    const { id: productoId } = await ctxParams.params;
    const ctx = await getTenantSupabaseFromAuth(request);
    if (!ctx) {
      return NextResponse.json(errorResponse(API_ERRORS.UNAUTHORIZED), { status: 401 });
    }
    const { supabase, auth } = ctx;
    const empresaId = auth.empresa_id;
    const schema = await fetchDataSchemaForEmpresaId(empresaId);

    const path = request.nextUrl.searchParams.get("path") ?? "";
    if (!pathBelongsToEmpresa(path, empresaId) || !path.startsWith(`${empresaId}/${productoId}/galeria/`)) {
      return NextResponse.json(errorResponse("Foto inválida."), { status: 400 });
    }

    const prod = await getProductoPg(schema, empresaId, productoId);
    if (!prod) {
      return NextResponse.json(errorResponse(API_ERRORS.NOT_FOUND), { status: 404 });
    }

    await supabase.storage.from(PRODUCTOS_IMAGENES_BUCKET).remove([path]);
    const nueva = normalizarGaleria(prod.galeria).filter((f) => f.path !== path).map((f, i) => ({ ...f, orden: i }));
    await updateProductoPg(schema, empresaId, productoId, { galeria: nueva });
    return NextResponse.json(successResponse({ galeria: nueva }));
  } catch (err) {
    console.error("[/api/productos/[id]/galeria DELETE]", err instanceof Error ? err.message : err);
    return NextResponse.json(errorResponse("No se pudo quitar la imagen."), { status: 500 });
  }
}
