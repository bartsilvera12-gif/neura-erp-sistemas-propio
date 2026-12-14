import { NextResponse } from "next/server";
import { errorResponse, successResponse } from "@/lib/api/response";
import { contextoContactos } from "@/lib/clientes/contactos";
import { CONTRATOS_BUCKET } from "@/lib/clientes/contratos";

export const runtime = "nodejs";
type Params = { params: Promise<{ id: string; contratoId: string }> };

/** GET /api/clientes/:id/contratos/:contratoId — link temporal (10 min) para descargar el contrato. */
export async function GET(request: Request, { params }: Params) {
  try {
    const p = await params;
    const ctx = await contextoContactos(request, p.id);
    if (!ctx.ok) return NextResponse.json(errorResponse(ctx.mensaje), { status: ctx.status });
    if (!/^[0-9a-f-]{36}$/i.test(p.contratoId)) return NextResponse.json(errorResponse("Contrato inválido"), { status: 400 });
    const { data } = await ctx.sb
      .from("cliente_contratos")
      .select("archivo_path, archivo_nombre")
      .eq("empresa_id", ctx.auth.empresa_id)
      .eq("cliente_id", ctx.clienteId)
      .eq("id", p.contratoId)
      .maybeSingle();
    const fila = data as { archivo_path: string; archivo_nombre: string } | null;
    if (!fila || fila.archivo_path.split("/")[0] !== ctx.auth.empresa_id) return NextResponse.json(errorResponse("Contrato no encontrado"), { status: 404 });
    const firmado = await ctx.sb.storage.from(CONTRATOS_BUCKET).createSignedUrl(fila.archivo_path, 600, { download: fila.archivo_nombre });
    if (firmado.error || !firmado.data?.signedUrl) return NextResponse.json(errorResponse("No se pudo preparar la descarga."), { status: 500 });
    return NextResponse.json(successResponse({ url: firmado.data.signedUrl, nombre: fila.archivo_nombre }));
  } catch (e) {
    return NextResponse.json(errorResponse(e instanceof Error ? e.message : "Error inesperado"), { status: 500 });
  }
}