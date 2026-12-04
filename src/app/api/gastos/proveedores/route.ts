import { NextRequest, NextResponse } from "next/server";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { successResponse, errorResponse } from "@/lib/api/response";
import { requireGastosApiAccess } from "@/lib/gastos/gastos-auth";
import { buscarProveedoresGasto, crearProveedorGasto, GastoError } from "@/lib/gastos/server/gastos-pg";

export const runtime = "nodejs";

/** GET /api/gastos/proveedores?q= — buscador de proveedores para una solicitud de gasto. */
export async function GET(request: NextRequest) {
  const auth = await requireGastosApiAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  try {
    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    const q = (request.nextUrl.searchParams.get("q") ?? "").slice(0, 80);
    const proveedores = await buscarProveedoresGasto(schema, auth.empresaId, q);
    return NextResponse.json(successResponse({ proveedores }));
  } catch (e) {
    console.error("[/api/gastos/proveedores GET]", e instanceof Error ? e.message : e);
    return NextResponse.json(errorResponse("No se pudieron buscar los proveedores."), { status: 500 });
  }
}

/**
 * POST /api/gastos/proveedores — alta rápida desde la solicitud de gasto.
 * Body: `{ nombre, ruc? }`. Si ya existe uno con ese nombre o RUC, devuelve ese (no duplica).
 */
export async function POST(request: NextRequest) {
  const auth = await requireGastosApiAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    const proveedor = await crearProveedorGasto(schema, auth.empresaId, body.nombre, body.ruc);
    return NextResponse.json(successResponse({ proveedor }));
  } catch (e) {
    if (e instanceof GastoError) return NextResponse.json(errorResponse(e.message), { status: e.status });
    console.error("[/api/gastos/proveedores POST]", e instanceof Error ? e.message : e);
    return NextResponse.json(errorResponse("No se pudo cargar el proveedor."), { status: 500 });
  }
}
