import { NextRequest, NextResponse } from "next/server";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { successResponse, errorResponse } from "@/lib/api/response";
import { requireGastosApiAccess } from "@/lib/gastos/gastos-auth";
import { buscarClientesGasto } from "@/lib/gastos/server/gastos-pg";

export const runtime = "nodejs";

/** GET /api/gastos/clientes?q= — buscador de clientes para asociar a una solicitud de gasto. */
export async function GET(request: NextRequest) {
  const auth = await requireGastosApiAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  try {
    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    const q = (request.nextUrl.searchParams.get("q") ?? "").slice(0, 80);
    const clientes = await buscarClientesGasto(schema, auth.empresaId, q);
    return NextResponse.json(successResponse({ clientes }));
  } catch (e) {
    console.error("[/api/gastos/clientes GET]", e instanceof Error ? e.message : e);
    return NextResponse.json(errorResponse("No se pudieron buscar los clientes."), { status: 500 });
  }
}
