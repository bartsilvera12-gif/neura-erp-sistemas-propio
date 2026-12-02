import { NextRequest, NextResponse } from "next/server";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { successResponse, errorResponse } from "@/lib/api/response";
import { requireGastosApiAccess } from "@/lib/gastos/gastos-auth";
import { crearSolicitudGasto, parseSolicitudGastoInput, GastoError } from "@/lib/gastos/server/gastos-pg";
import { nombreUsuarioGasto, notificarSolicitudGasto } from "@/lib/gastos/solicitud-gasto-notificar";

export const runtime = "nodejs";

/** POST /api/gastos/solicitud — crea una solicitud de gasto simple (pendiente) + avisa a Guillermo. */
export async function POST(request: NextRequest) {
  const auth = await requireGastosApiAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  try {
    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    const input = parseSolicitudGastoInput(await request.json().catch(() => ({})));
    const nombre = await nombreUsuarioGasto(auth.empresaId, auth.usuarioCatalogId);
    const header = await crearSolicitudGasto(schema, auth.empresaId, input, { id: auth.usuarioCatalogId, nombre });

    // Aviso al encargado (best-effort, no bloquea la creación).
    await notificarSolicitudGasto(
      auth.empresaId,
      {
        gastoId: header.id,
        tipoGasto: header.categoria,
        descripcion: header.descripcion,
        totalGs: Number(header.total) || 0,
        recurrencia: header.recurrente ? "mensual" : "unico",
        fechaVencimiento: header.fecha_vencimiento ? String(header.fecha_vencimiento).slice(0, 10) : null,
      },
      auth.usuarioCatalogId
    );

    return NextResponse.json(successResponse({ gasto: header }), { status: 201 });
  } catch (e) {
    if (e instanceof GastoError) return NextResponse.json(errorResponse(e.message), { status: e.status });
    console.error("[/api/gastos/solicitud POST]", e instanceof Error ? e.message : e);
    return NextResponse.json(errorResponse("No se pudo crear la solicitud de gasto."), { status: 500 });
  }
}
