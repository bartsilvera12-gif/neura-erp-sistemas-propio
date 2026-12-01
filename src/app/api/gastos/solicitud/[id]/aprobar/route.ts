import { NextRequest, NextResponse } from "next/server";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { successResponse, errorResponse } from "@/lib/api/response";
import { requireContabilidadApiAccess } from "@/lib/contabilidad/contabilidad-auth";
import { aprobarSolicitudGasto, GastoError } from "@/lib/gastos/server/gastos-pg";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string }> };

/** POST /api/gastos/solicitud/[id]/aprobar — borrador → aprobado (sin asiento contable). */
export async function POST(request: NextRequest, context: RouteContext) {
  const auth = await requireContabilidadApiAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  try {
    const { id } = await context.params;
    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    const header = await aprobarSolicitudGasto(schema, auth.empresaId, id, auth.usuarioCatalogId);
    return NextResponse.json(successResponse({ gasto: header }));
  } catch (e) {
    if (e instanceof GastoError) return NextResponse.json(errorResponse(e.message), { status: e.status });
    console.error("[/api/gastos/solicitud/[id]/aprobar]", e instanceof Error ? e.message : e);
    return NextResponse.json(errorResponse("No se pudo aprobar la solicitud."), { status: 500 });
  }
}
