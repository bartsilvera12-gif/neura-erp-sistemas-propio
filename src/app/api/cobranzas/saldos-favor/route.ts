import { NextRequest, NextResponse } from "next/server";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { successResponse, errorResponse } from "@/lib/api/response";
import { requireCobranzasApiAccess, requireTenantUserApiAccess } from "@/lib/contabilidad/contabilidad-auth";
import { getAuthUserForApiRoute } from "@/lib/auth/get-auth-user-for-api-route";
import { aplicarSaldoFavorAPendientes, listSaldosFavor } from "@/lib/cobranzas/saldos-favor-pg";

export const runtime = "nodejs";

/**
 * GET — saldos a favor de clientes, con su origen y sus aplicaciones.
 *   ?cliente_id=…      → los de ese cliente (ficha del cliente / factura): cualquier usuario de la empresa.
 *   sin cliente_id     → todos (Cobranzas): admin o rol de cobranzas.
 *   ?disponibles=1     → solo los que todavía tienen saldo.
 * Devuelve `{ disponible, saldos }` (disponible = suma por moneda GS; USD aparte en `disponible_usd`).
 */
export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const clienteId = (url.searchParams.get("cliente_id") ?? "").trim() || null;
  const auth = clienteId ? await requireTenantUserApiAccess(request) : await requireCobranzasApiAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  try {
    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    const saldos = await listSaldosFavor(schema, auth.empresaId, {
      clienteId, soloDisponibles: url.searchParams.get("disponibles") === "1",
    });
    const suma = (m: string) => saldos.filter((s) => s.moneda === m).reduce((t, s) => t + s.saldo, 0);
    return NextResponse.json(successResponse({ disponible: suma("GS"), disponible_usd: suma("USD"), saldos }));
  } catch (e) {
    console.error("[/api/cobranzas/saldos-favor]", e instanceof Error ? e.message : e);
    return NextResponse.json(errorResponse("No se pudieron cargar los saldos a favor."), { status: 500 });
  }
}

/**
 * POST — descuenta ahora el saldo a favor de un cliente de sus facturas de suscripción
 * pendientes (admin o rol de cobranzas). Body: `{ cliente_id }`. Es lo mismo que el sistema
 * hace solo al generarse el saldo o una factura nueva; sirve para saldos que ya existían.
 */
export async function POST(request: NextRequest) {
  const auth = await requireCobranzasApiAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  try {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const clienteId = String(body.cliente_id ?? "").trim();
    if (!clienteId) return NextResponse.json(errorResponse("Falta el cliente."), { status: 400 });
    const user = await getAuthUserForApiRoute(request);
    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    const res = await aplicarSaldoFavorAPendientes(schema, auth.empresaId, clienteId, {
      catalogId: auth.usuarioCatalogId, authUserId: user?.id ?? null, email: auth.usuarioEmail,
    });
    return NextResponse.json(successResponse(res));
  } catch (e) {
    console.error("[POST /api/cobranzas/saldos-favor]", e instanceof Error ? e.message : e);
    return NextResponse.json(errorResponse("No se pudo descontar el saldo a favor."), { status: 500 });
  }
}
