import { NextRequest, NextResponse } from "next/server";
import { getTenantSupabaseFromAuth } from "@/lib/supabase/tenant-api";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { successResponse, errorResponse } from "@/lib/api/response";
import { API_ERRORS } from "@/lib/api/errors";
import { listGastosVencenHoy } from "@/lib/gastos/server/gastos-pg";
import { destinatariosVencimientoGasto } from "@/lib/gastos/solicitud-gasto-notificar";

export const runtime = "nodejs";

/**
 * GET /api/gastos/vencen-hoy — gastos mensuales que vencen hoy (o vencidos recientes),
 * para el pop-up de recordatorio al login. Solo devuelve datos a los destinatarios de
 * vencimientos (Guillermo / Juliana); para el resto la lista va vacía.
 */
export async function GET(request: NextRequest) {
  try {
    const ctx = await getTenantSupabaseFromAuth(request);
    if (!ctx) return NextResponse.json(errorResponse(API_ERRORS.UNAUTHORIZED), { status: 401 });
    const empresaId = ctx.auth.empresa_id;
    const userId = ctx.auth.usuarioCatalogId ?? null;

    const dest = await destinatariosVencimientoGasto(empresaId);
    if (!userId || !dest.includes(userId)) {
      return NextResponse.json(successResponse({ gastos: [] }));
    }

    const schema = await fetchDataSchemaForEmpresaId(empresaId);
    const gastos = await listGastosVencenHoy(schema, empresaId);
    return NextResponse.json(successResponse({ gastos }));
  } catch (err) {
    console.error("[/api/gastos/vencen-hoy]", err instanceof Error ? err.message : err);
    return NextResponse.json(successResponse({ gastos: [] })); // nunca bloquea el login
  }
}
