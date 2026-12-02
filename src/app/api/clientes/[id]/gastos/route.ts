import { NextRequest, NextResponse } from "next/server";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { successResponse, errorResponse } from "@/lib/api/response";
import { requireModulosApiAccess } from "@/lib/contabilidad/contabilidad-auth";
import { listGastosDeCliente } from "@/lib/gastos/server/gastos-pg";

export const runtime = "nodejs";

/**
 * GET /api/clientes/:id/gastos — gastos asociados a un cliente.
 * Solo para el módulo Gestión Clientes (los administradores entran siempre).
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireModulosApiAccess(request, ["gestion-clientes"], "Gestión Clientes");
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  try {
    const { id: clienteId } = await params;
    if (!/^[0-9a-f-]{36}$/i.test(clienteId ?? "")) return NextResponse.json(errorResponse("id inválido"), { status: 400 });
    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    const gastos = await listGastosDeCliente(schema, auth.empresaId, clienteId);
    return NextResponse.json(successResponse({ gastos }));
  } catch (e) {
    console.error("[/api/clientes/:id/gastos GET]", e instanceof Error ? e.message : e);
    return NextResponse.json(errorResponse("No se pudieron cargar los gastos del cliente."), { status: 500 });
  }
}
