import { NextRequest, NextResponse } from "next/server";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { successResponse, errorResponse } from "@/lib/api/response";
import { requireCobranzasApiAccess } from "@/lib/contabilidad/contabilidad-auth";
import { getAuthUserForApiRoute } from "@/lib/auth/get-auth-user-for-api-route";
import { aplicarSaldoFavor, SaldoFavorError } from "@/lib/cobranzas/saldos-favor-pg";
import { ContabilidadError } from "@/lib/contabilidad/asientos-pg";

export const runtime = "nodejs";
type RouteContext = { params: Promise<{ id: string }> };

/**
 * POST — aplica saldo a favor del cliente a esta factura (admin o rol de cobranzas).
 * Body: `{ monto?: number }`. Sin monto = todo lo que se pueda (el menor entre el saldo
 * de la factura y el saldo a favor disponible).
 */
export async function POST(request: NextRequest, ctx: RouteContext) {
  const auth = await requireCobranzasApiAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  try {
    const { id } = await ctx.params;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const monto = body.monto == null || body.monto === "" ? null : Number(body.monto);
    if (monto != null && (!Number.isFinite(monto) || monto <= 0)) {
      return NextResponse.json(errorResponse("El monto a aplicar debe ser mayor a 0."), { status: 400 });
    }
    const user = await getAuthUserForApiRoute(request);
    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    const res = await aplicarSaldoFavor(schema, auth.empresaId, (id ?? "").trim(), monto, {
      catalogId: auth.usuarioCatalogId, authUserId: user?.id ?? null, email: auth.usuarioEmail,
    });
    return NextResponse.json(successResponse(res));
  } catch (e) {
    if (e instanceof SaldoFavorError || e instanceof ContabilidadError) {
      return NextResponse.json(errorResponse(e.message), { status: e instanceof SaldoFavorError ? e.status : 400 });
    }
    console.error("[/api/facturas/[id]/aplicar-saldo-favor]", e instanceof Error ? e.message : e);
    return NextResponse.json(errorResponse("No se pudo aplicar el saldo a favor."), { status: 500 });
  }
}
