import { NextRequest, NextResponse } from "next/server";
import { getTenantSupabaseFromAuth } from "@/lib/supabase/tenant-api";
import { successResponse, errorResponse } from "@/lib/api/response";
import { API_ERRORS } from "@/lib/api/errors";
import { getCotizacionMercadoUSD } from "@/lib/cotizacion/mercado";

export const runtime = "nodejs";

/** GET /api/cotizacion-mercado — cotización USD→Gs de mercado (≈ Google). */
export async function GET(request: NextRequest) {
  const ctx = await getTenantSupabaseFromAuth(request);
  if (!ctx) return NextResponse.json(errorResponse(API_ERRORS.UNAUTHORIZED), { status: 401 });
  try {
    const cot = await getCotizacionMercadoUSD();
    return NextResponse.json(successResponse(cot));
  } catch {
    return NextResponse.json(errorResponse("No se pudo obtener la cotización."), { status: 500 });
  }
}
