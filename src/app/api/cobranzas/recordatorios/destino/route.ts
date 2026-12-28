import { NextResponse } from "next/server";
import { requireCobranzasModuleAccess } from "@/lib/cobranzas/cobranzas-auth";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { esRolAdminEmpresaOGlobal } from "@/lib/auth/rol-empresa";
import { RecordatorioError, guardarDestino } from "@/lib/cobranzas/recordatorios";
import { errorResponse, successResponse } from "@/lib/api/response";

export const runtime = "nodejs";

/**
 * POST — a quién se le escriben los recordatorios de un cliente.
 * Body: { cliente_id, destino: "principal" | "no_enviar" | "contacto:<id>" }
 * Solo guarda la preferencia: no envía nada.
 */
export async function POST(request: Request) {
  const auth = await requireCobranzasModuleAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  if (!esRolAdminEmpresaOGlobal(auth.rol)) {
    return NextResponse.json(errorResponse("Solo un administrador puede cambiar a quién se le escribe."), { status: 403 });
  }
  let body: { cliente_id?: unknown; destino?: unknown };
  try {
    body = (await request.json()) as { cliente_id?: unknown; destino?: unknown };
  } catch {
    return NextResponse.json(errorResponse("Body JSON inválido"), { status: 400 });
  }
  const clienteId = typeof body.cliente_id === "string" ? body.cliente_id.trim() : "";
  const destino = typeof body.destino === "string" ? body.destino.trim() : "";
  if (!/^[0-9a-f-]{36}$/i.test(clienteId)) return NextResponse.json(errorResponse("cliente_id requerido"), { status: 400 });
  try {
    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    await guardarDestino(schema, auth.empresaId, clienteId, destino, auth.usuarioCatalogId);
    return NextResponse.json(successResponse({ ok: true }));
  } catch (e) {
    const status = e instanceof RecordatorioError ? 400 : 500;
    return NextResponse.json(errorResponse(e instanceof Error ? e.message : "Error"), { status });
  }
}
