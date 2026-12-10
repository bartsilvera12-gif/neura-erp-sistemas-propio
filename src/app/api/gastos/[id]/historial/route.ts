import { NextRequest, NextResponse } from "next/server";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { successResponse, errorResponse } from "@/lib/api/response";
import { requireGastosApiAccess } from "@/lib/gastos/gastos-auth";
import { listHistorialGastoMensual } from "@/lib/gastos/server/gastos-pg";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string }> };

/**
 * GET /api/gastos/[id]/historial — historial de un gasto mensual: la solicitud original
 * y el gasto de cada mes (con su estado, monto y quién lo aprobó). Sirve el id del mensual
 * o el de cualquiera de sus meses.
 */
export async function GET(request: NextRequest, context: RouteContext) {
  const auth = await requireGastosApiAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  try {
    const { id } = await context.params;
    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    const h = await listHistorialGastoMensual(schema, auth.empresaId, id);
    if (!h) return NextResponse.json(errorResponse("Gasto no encontrado."), { status: 404 });
    return NextResponse.json(successResponse(h));
  } catch (e) {
    console.error("[/api/gastos/[id]/historial]", e instanceof Error ? e.message : e);
    return NextResponse.json(errorResponse("No se pudo cargar el historial."), { status: 500 });
  }
}
