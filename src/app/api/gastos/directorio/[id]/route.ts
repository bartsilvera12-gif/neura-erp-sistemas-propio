import { NextRequest, NextResponse } from "next/server";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { successResponse, errorResponse } from "@/lib/api/response";
import { requireGastosApiAccess, esDirectorioGasto } from "@/lib/gastos/gastos-auth";
import { resolverGastoDirectorio, GastoError } from "@/lib/gastos/server/gastos-pg";
import { nombreUsuarioGasto, notificarResolucionGasto } from "@/lib/gastos/solicitud-gasto-notificar";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST /api/gastos/directorio/[id] — decisión final de Directorio.
 * Body: { accion: "aprobar" | "rechazar", motivo? } (motivo obligatorio al rechazar).
 */
export async function POST(request: NextRequest, context: RouteContext) {
  const auth = await requireGastosApiAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  try {
    if (!(await esDirectorioGasto(auth.empresaId, auth.usuarioCatalogId))) {
      return NextResponse.json(errorResponse("Solo Directorio puede dar la aprobación final de un gasto."), { status: 403 });
    }
    const { id } = await context.params;
    const body = (await request.json().catch(() => ({}))) as { accion?: string; motivo?: string };
    if (body.accion !== "aprobar" && body.accion !== "rechazar") {
      return NextResponse.json(errorResponse("Acción inválida."), { status: 400 });
    }
    const aprobar = body.accion === "aprobar";
    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    const nombre = await nombreUsuarioGasto(auth.empresaId, auth.usuarioCatalogId);
    const header = await resolverGastoDirectorio(schema, auth.empresaId, id, aprobar, String(body.motivo ?? ""), auth.usuarioCatalogId, nombre);

    // Aviso a quien lo pidió y a quien dio el visto bueno (best-effort).
    const destinos = Array.from(new Set([header.solicitado_by, header.preaprobado_by].filter(Boolean))) as string[];
    for (const uid of destinos) {
      await notificarResolucionGasto(auth.empresaId, {
        gastoId: header.id, solicitanteId: uid, tipoGasto: header.categoria, descripcion: header.descripcion,
        totalGs: Number(header.total) || 0, aprobado: aprobar, motivo: header.motivo_rechazo,
      }, auth.usuarioCatalogId);
    }
    return NextResponse.json(successResponse({ gasto: header }));
  } catch (e) {
    if (e instanceof GastoError) return NextResponse.json(errorResponse(e.message), { status: e.status });
    console.error("[/api/gastos/directorio/[id] POST]", e instanceof Error ? e.message : e);
    return NextResponse.json(errorResponse("No se pudo registrar la decisión."), { status: 500 });
  }
}
