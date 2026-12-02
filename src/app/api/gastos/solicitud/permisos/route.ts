import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { requireGastosApiAccess, puedeAprobarGasto, esDirectorioGasto } from "@/lib/gastos/gastos-auth";

export const runtime = "nodejs";

/** GET /api/gastos/solicitud/permisos — ¿este usuario puede aprobar/rechazar solicitudes de gasto? */
export async function GET(request: NextRequest) {
  const auth = await requireGastosApiAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  const puede_aprobar = await puedeAprobarGasto(auth.empresaId, auth.usuarioCatalogId, auth.rol).catch(() => false);
  const es_directorio = await esDirectorioGasto(auth.empresaId, auth.usuarioCatalogId).catch(() => false);
  return NextResponse.json(successResponse({ puede_aprobar, es_directorio, usuario_id: auth.usuarioCatalogId }));
}
