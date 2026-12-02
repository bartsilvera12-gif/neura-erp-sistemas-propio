import { NextRequest, NextResponse } from "next/server";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { successResponse, errorResponse } from "@/lib/api/response";
import { requireModulosApiAccess } from "@/lib/contabilidad/contabilidad-auth";
import { getEstadoCuentaPrueba } from "@/lib/reportes/estado-cuenta-prueba-pg";

export const runtime = "nodejs";

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * GET /api/reportes/estado-cuenta-prueba?desde=YYYY-MM-DD&hasta=YYYY-MM-DD
 * Estado de cuenta nuevo (pantalla de prueba). Solo lectura; no reemplaza ni toca
 * /api/reportes/estado-cuenta.
 */
export async function GET(request: NextRequest) {
  const auth = await requireModulosApiAccess(request, ["reportes"], "Reportes");
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  try {
    const sp = new URL(request.url).searchParams;
    const desde = sp.get("desde") ?? "";
    const hasta = sp.get("hasta") ?? "";
    if (!DATE_RE.test(desde) || !DATE_RE.test(hasta) || desde > hasta) {
      return NextResponse.json(errorResponse("Rango de fechas inválido"), { status: 400 });
    }
    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    const data = await getEstadoCuentaPrueba(schema, auth.empresaId, desde, hasta);
    return NextResponse.json(successResponse(data));
  } catch (e) {
    console.error("[/api/reportes/estado-cuenta-prueba GET]", e instanceof Error ? e.message : e);
    return NextResponse.json(errorResponse("No se pudo armar el estado de cuenta."), { status: 500 });
  }
}
