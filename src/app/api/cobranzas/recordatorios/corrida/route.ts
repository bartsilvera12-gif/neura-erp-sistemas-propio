import { NextResponse } from "next/server";
import { requireCobranzasModuleAccess } from "@/lib/cobranzas/cobranzas-auth";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { calcularCorrida, leerConfig, tiposDeFecha } from "@/lib/cobranzas/recordatorios";
import { errorResponse, successResponse } from "@/lib/api/response";

export const runtime = "nodejs";

/**
 * POST — ensayo de un día: qué avisos tocarían en `fecha` y a quién, con la deuda de hoy.
 * Solo calcula: no guarda nada y no envía nada. Body: { fecha: "YYYY-MM-DD" }
 */
export async function POST(request: Request) {
  const auth = await requireCobranzasModuleAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  let body: { fecha?: unknown };
  try {
    body = (await request.json()) as { fecha?: unknown };
  } catch {
    return NextResponse.json(errorResponse("Body JSON inválido"), { status: 400 });
  }
  const fecha = typeof body.fecha === "string" ? body.fecha.trim() : "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(`${fecha}T12:00:00Z`))) {
    return NextResponse.json(errorResponse("Elegí una fecha."), { status: 400 });
  }
  try {
    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    const cfg = await leerConfig(schema, auth.empresaId);
    return NextResponse.json(successResponse({ fecha, tipos: tiposDeFecha(cfg, fecha), filas: await calcularCorrida(schema, auth.empresaId, cfg, fecha) }));
  } catch (e) {
    return NextResponse.json(errorResponse(e instanceof Error ? e.message : "Error"), { status: 500 });
  }
}