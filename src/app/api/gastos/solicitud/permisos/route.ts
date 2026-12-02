import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { requireGastosApiAccess, puedeAprobarGasto } from "@/lib/gastos/gastos-auth";

export const runtime = "nodejs";

/** GET /api/gastos/solicitud/permisos — ¿este usuario puede aprobar/rechazar solicitudes de gasto? */
export async function GET(request: NextRequest) {
  const auth = await requireGastosApiAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  const puede_aprobar = await puedeAprobarGasto(auth.empresaId, auth.usuarioCatalogId, auth.rol).catch(() => false);
  return NextResponse.json(successResponse({ puede_aprobar, usuario_id: auth.usuarioCatalogId }));
}
