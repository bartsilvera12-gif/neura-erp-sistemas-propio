import { NextRequest, NextResponse } from "next/server";
import { fetchDataSchemaForEmpresaId, createServiceRoleClientForEmpresa } from "@/lib/supabase/empresa-data-schema";
import { successResponse, errorResponse } from "@/lib/api/response";
import { requireGastosApiAccess } from "@/lib/gastos/gastos-auth";
import { getGasto, guardarFacturaGasto, GastoError } from "@/lib/gastos/server/gastos-pg";
import { nombreUsuarioGasto } from "@/lib/gastos/solicitud-gasto-notificar";
import {
  GASTOS_FACTURAS_BUCKET, FACTURA_GASTO_MIME, MAX_FACTURA_GASTO_BYTES,
  asegurarBucketFacturasGasto, rutaFacturaGasto, firmarFacturaGasto, facturaEsDeEmpresa,
} from "@/lib/gastos/factura-storage";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string }> };

/** GET /api/gastos/[id]/factura — link temporal (10 min) para ver la factura del gasto. */
export async function GET(request: NextRequest, context: RouteContext) {
  const auth = await requireGastosApiAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  try {
    const { id } = await context.params;
    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    const g = await getGasto(schema, auth.empresaId, id);
    if (!g) return NextResponse.json(errorResponse("Gasto no encontrado."), { status: 404 });
    const path = g.header.factura_path;
    if (!facturaEsDeEmpresa(path, auth.empresaId)) return NextResponse.json(errorResponse("Este gasto todavía no tiene factura."), { status: 404 });
    const supabase = await createServiceRoleClientForEmpresa(auth.empresaId);
    const url = await firmarFacturaGasto(supabase, path);
    if (!url) return NextResponse.json(errorResponse("No se pudo abrir la factura."), { status: 500 });
    return NextResponse.json(successResponse({ url, nombre: g.header.factura_nombre, mime: g.header.factura_mime }));
  } catch (e) {
    console.error("[/api/gastos/[id]/factura GET]", e instanceof Error ? e.message : e);
    return NextResponse.json(errorResponse("No se pudo abrir la factura."), { status: 500 });
  }
}

/**
 * POST /api/gastos/[id]/factura (multipart, campo `file`) — sube la factura del gasto, o
 * reemplaza la que tenía. Queda registrado quién la subió y cuándo. La puede subir
 * cualquiera con acceso a Gastos.
 */
export async function POST(request: NextRequest, context: RouteContext) {
  const auth = await requireGastosApiAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  try {
    const { id } = await context.params;
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return NextResponse.json(errorResponse("Elegí el archivo de la factura."), { status: 400 });
    if (!FACTURA_GASTO_MIME.has(file.type)) return NextResponse.json(errorResponse("Formato no permitido. Usá una foto (JPG, PNG, WebP) o un PDF."), { status: 400 });
    if (file.size > MAX_FACTURA_GASTO_BYTES) return NextResponse.json(errorResponse(`El archivo supera ${(MAX_FACTURA_GASTO_BYTES / 1024 / 1024).toFixed(0)} MB.`), { status: 400 });

    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    const actual = await getGasto(schema, auth.empresaId, id);
    if (!actual) return NextResponse.json(errorResponse("Gasto no encontrado."), { status: 404 });
    if (actual.header.estado === "anulado") return NextResponse.json(errorResponse("Este gasto está anulado."), { status: 409 });
    // La factura es de un pago concreto: en un gasto mensual se sube en el mes, no en el alta.
    if (actual.header.recurrente && !actual.header.gasto_origen_id) {
      return NextResponse.json(errorResponse("En un gasto mensual la factura se sube en el mes que corresponde."), { status: 409 });
    }

    const supabase = await createServiceRoleClientForEmpresa(auth.empresaId);
    await asegurarBucketFacturasGasto(supabase);
    const path = rutaFacturaGasto(auth.empresaId, id, file.type);
    const up = await supabase.storage.from(GASTOS_FACTURAS_BUCKET).upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false });
    if (up.error) {
      console.error("[/api/gastos/[id]/factura POST] storage", up.error.message);
      return NextResponse.json(errorResponse("No se pudo guardar el archivo. Probá de nuevo."), { status: 500 });
    }

    const nombre = await nombreUsuarioGasto(auth.empresaId, auth.usuarioCatalogId);
    let header;
    try {
      header = await guardarFacturaGasto(schema, auth.empresaId, id, {
        path, nombre: (file.name || "factura").slice(0, 200), mime: file.type, userId: auth.usuarioCatalogId, userNombre: nombre,
      });
    } catch (e) {
      // Si no se pudo anotar en el gasto, el archivo recién subido no queda huérfano.
      await supabase.storage.from(GASTOS_FACTURAS_BUCKET).remove([path]).catch(() => undefined);
      throw e;
    }
    // La factura anterior (si había) ya no se usa.
    const anterior = actual.header.factura_path;
    if (anterior && anterior !== path && facturaEsDeEmpresa(anterior, auth.empresaId)) {
      await supabase.storage.from(GASTOS_FACTURAS_BUCKET).remove([anterior]).catch(() => undefined);
    }
    return NextResponse.json(successResponse({ gasto: header }));
  } catch (e) {
    if (e instanceof GastoError) return NextResponse.json(errorResponse(e.message), { status: e.status });
    console.error("[/api/gastos/[id]/factura POST]", e instanceof Error ? e.message : e);
    return NextResponse.json(errorResponse("No se pudo subir la factura."), { status: 500 });
  }
}