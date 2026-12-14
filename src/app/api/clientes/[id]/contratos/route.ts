import { NextResponse } from "next/server";
import { errorResponse, successResponse } from "@/lib/api/response";
import { contextoContactos } from "@/lib/clientes/contactos";
import { nombreUsuarioGasto } from "@/lib/gastos/solicitud-gasto-notificar";
import {
  CONTRATOS_BUCKET, CONTRATO_CAMPOS, CONTRATO_MIME, MAX_CONTRATO_BYTES, asegurarBucketContratos, rutaContrato,
} from "@/lib/clientes/contratos";

export const runtime = "nodejs";
type Params = { params: Promise<{ id: string }> };

/** GET /api/clientes/:id/contratos — contratos cargados del cliente, del más nuevo al más viejo. */
export async function GET(request: Request, { params }: Params) {
  try {
    const ctx = await contextoContactos(request, (await params).id);
    if (!ctx.ok) return NextResponse.json(errorResponse(ctx.mensaje), { status: ctx.status });
    const { data, error } = await ctx.sb
      .from("cliente_contratos")
      .select(CONTRATO_CAMPOS)
      .eq("empresa_id", ctx.auth.empresa_id)
      .eq("cliente_id", ctx.clienteId)
      .order("created_at", { ascending: false });
    if (error) return NextResponse.json(errorResponse(error.message), { status: 400 });
    return NextResponse.json(successResponse(data ?? []));
  } catch (e) {
    return NextResponse.json(errorResponse(e instanceof Error ? e.message : "Error inesperado"), { status: 500 });
  }
}

/** POST /api/clientes/:id/contratos (multipart: `file` + `titulo` opcional) — sube un contrato. */
export async function POST(request: Request, { params }: Params) {
  try {
    const ctx = await contextoContactos(request, (await params).id);
    if (!ctx.ok) return NextResponse.json(errorResponse(ctx.mensaje), { status: ctx.status });
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return NextResponse.json(errorResponse("Elegí el archivo del contrato."), { status: 400 });
    if (!CONTRATO_MIME.has(file.type)) return NextResponse.json(errorResponse("Formato no permitido. Usá PDF, Word (DOC/DOCX) o una foto (JPG, PNG, WebP)."), { status: 400 });
    if (file.size > MAX_CONTRATO_BYTES) return NextResponse.json(errorResponse(`El archivo supera ${(MAX_CONTRATO_BYTES / 1024 / 1024).toFixed(0)} MB.`), { status: 400 });
    const nombreArchivo = (file.name || "contrato").slice(0, 200);
    const tituloRaw = form.get("titulo");
    const titulo = (typeof tituloRaw === "string" && tituloRaw.trim() ? tituloRaw.trim() : nombreArchivo.replace(/\.[^.]+$/, "")).slice(0, 150) || "Contrato";

    await asegurarBucketContratos(ctx.sb);
    const path = rutaContrato(ctx.auth.empresa_id, ctx.clienteId, file.type);
    const up = await ctx.sb.storage.from(CONTRATOS_BUCKET).upload(path, Buffer.from(await file.arrayBuffer()), { contentType: file.type, upsert: false });
    if (up.error) {
      console.error("[/api/clientes/[id]/contratos POST] storage", up.error.message);
      return NextResponse.json(errorResponse("No se pudo guardar el archivo. Probá de nuevo."), { status: 500 });
    }
    const usuarioId = ctx.auth.usuarioCatalogId ?? null;
    const { data, error } = await ctx.sb
      .from("cliente_contratos")
      .insert({
        empresa_id: ctx.auth.empresa_id,
        cliente_id: ctx.clienteId,
        titulo,
        archivo_path: path,
        archivo_nombre: nombreArchivo,
        archivo_mime: file.type,
        archivo_bytes: file.size,
        subido_by: usuarioId,
        subido_por: await nombreUsuarioGasto(ctx.auth.empresa_id, usuarioId),
      })
      .select(CONTRATO_CAMPOS)
      .single();
    if (error || !data) {
      // Sin registro, el archivo recién subido no queda huérfano.
      await ctx.sb.storage.from(CONTRATOS_BUCKET).remove([path]).catch(() => undefined);
      return NextResponse.json(errorResponse(error?.message ?? "No se pudo guardar el contrato."), { status: 400 });
    }
    return NextResponse.json(successResponse(data));
  } catch (e) {
    return NextResponse.json(errorResponse(e instanceof Error ? e.message : "Error inesperado"), { status: 500 });
  }
}