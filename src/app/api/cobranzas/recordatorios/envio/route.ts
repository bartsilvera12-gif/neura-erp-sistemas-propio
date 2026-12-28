import { NextResponse } from "next/server";
import { requireCobranzasModuleAccess } from "@/lib/cobranzas/cobranzas-auth";
import { hoyAsuncionYmd } from "@/lib/cobranzas/cobranzas-data";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { esRolAdminEmpresaOGlobal } from "@/lib/auth/rol-empresa";
import { RecordatorioError, cambiarEnvio, leerConfig } from "@/lib/cobranzas/recordatorios";
import { errorResponse, successResponse } from "@/lib/api/response";

export const runtime = "nodejs";

/**
 * POST — pausa o reanuda el envío real de recordatorios a clientes. Solo administradores.
 * Body: { activo: boolean }. Al reanudar se envía desde hoy, salvo que ya hubiera una fecha
 * de inicio futura (esa se respeta).
 */
export async function POST(request: Request) {
  const auth = await requireCobranzasModuleAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  if (!esRolAdminEmpresaOGlobal(auth.rol)) {
    return NextResponse.json(errorResponse("Solo un administrador puede pausar o reanudar los envíos."), { status: 403 });
  }
  let body: { activo?: unknown };
  try {
    body = (await request.json()) as { activo?: unknown };
  } catch {
    return NextResponse.json(errorResponse("Body JSON inválido"), { status: 400 });
  }
  if (typeof body.activo !== "boolean") return NextResponse.json(errorResponse("Falta indicar si se activa o se pausa."), { status: 400 });
  try {
    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    const hoy = hoyAsuncionYmd(new Date());
    const cfg = await leerConfig(schema, auth.empresaId);
    const desde = cfg.activo_desde && cfg.activo_desde > hoy ? cfg.activo_desde : hoy;
    await cambiarEnvio(schema, auth.empresaId, body.activo, desde, auth.usuarioCatalogId);
    console.log("[recordatorios] envio", { usuario: auth.usuarioCatalogId, activo: body.activo, desde });
    return NextResponse.json(successResponse({ activo: body.activo, desde }));
  } catch (e) {
    const status = e instanceof RecordatorioError ? 400 : 500;
    return NextResponse.json(errorResponse(e instanceof Error ? e.message : "Error"), { status });
  }
}