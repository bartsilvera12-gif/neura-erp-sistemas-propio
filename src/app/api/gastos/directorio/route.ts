import { NextRequest, NextResponse } from "next/server";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { successResponse, errorResponse } from "@/lib/api/response";
import { requireGastosApiAccess, esDirectorioGasto } from "@/lib/gastos/gastos-auth";
import { listGastosEnDirectorio } from "@/lib/gastos/server/gastos-pg";

export const runtime = "nodejs";

/**
 * GET /api/gastos/directorio — gastos con el visto bueno del encargado que esperan
 * la decisión de Directorio. Para quien no es de Directorio devuelve la lista vacía.
 */
export async function GET(request: NextRequest) {
  const auth = await requireGastosApiAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  try {
    const es_directorio = await esDirectorioGasto(auth.empresaId, auth.usuarioCatalogId);
    if (!es_directorio) return NextResponse.json(successResponse({ es_directorio: false, gastos: [] }));
    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    const gastos = await listGastosEnDirectorio(schema, auth.empresaId);
    return NextResponse.json(successResponse({ es_directorio: true, gastos }));
  } catch (e) {
    console.error("[/api/gastos/directorio GET]", e instanceof Error ? e.message : e);
    return NextResponse.json(errorResponse("No se pudieron cargar los gastos de Directorio."), { status: 500 });
  }
}
