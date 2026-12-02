import { NextRequest, NextResponse } from "next/server";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { successResponse, errorResponse } from "@/lib/api/response";
import { requireGastosApiAccess, puedeAprobarGasto } from "@/lib/gastos/gastos-auth";
import { rechazarSolicitudGasto, GastoError } from "@/lib/gastos/server/gastos-pg";
import { nombreUsuarioGasto, notificarResolucionGasto } from "@/lib/gastos/solicitud-gasto-notificar";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string }> };

/** POST /api/gastos/solicitud/[id]/rechazar — borrador → rechazado, con motivo obligatorio. */
export async function POST(request: NextRequest, context: RouteContext) {
  const auth = await requireGastosApiAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  try {
    if (!(await puedeAprobarGasto(auth.empresaId, auth.usuarioCatalogId, auth.rol))) {
      return NextResponse.json(errorResponse("Solo el encargado de gastos o un administrador puede rechazar solicitudes."), { status: 403 });
    }
    const { id } = await context.params;
    const body = (await request.json().catch(() => ({}))) as { motivo?: string };
    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    const nombre = await nombreUsuarioGasto(auth.empresaId, auth.usuarioCatalogId);
    const header = await rechazarSolicitudGasto(schema, auth.empresaId, id, String(body.motivo ?? ""), auth.usuarioCatalogId, nombre);
    await notificarResolucionGasto(auth.empresaId, {
      gastoId: header.id, solicitanteId: header.solicitado_by, tipoGasto: header.categoria, descripcion: header.descripcion,
      totalGs: Number(header.total) || 0, aprobado: false, motivo: header.motivo_rechazo,
    }, auth.usuarioCatalogId);
    return NextResponse.json(successResponse({ gasto: header }));
  } catch (e) {
    if (e instanceof GastoError) return NextResponse.json(errorResponse(e.message), { status: e.status });
    console.error("[/api/gastos/solicitud/[id]/rechazar]", e instanceof Error ? e.message : e);
    return NextResponse.json(errorResponse("No se pudo rechazar la solicitud."), { status: 500 });
  }
}
