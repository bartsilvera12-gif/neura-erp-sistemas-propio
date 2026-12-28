import { NextResponse } from "next/server";
import { requireCobranzasModuleAccess } from "@/lib/cobranzas/cobranzas-auth";
import { hoyAsuncionYmd } from "@/lib/cobranzas/cobranzas-data";
import { DIA_CORTE } from "@/lib/cobranzas/bloqueo-mora";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { esRolAdminEmpresaOGlobal } from "@/lib/auth/rol-empresa";
import {
  RecordatorioError, TEXTOS_POR_DEFECTO, VARIABLES, armarVistaPrevia, diaEfectivo, guardarConfig, leerConfig, leerHistorial, parseConfig, proximoDia,
} from "@/lib/cobranzas/recordatorios";
import { errorResponse, successResponse } from "@/lib/api/response";

export const runtime = "nodejs";

/**
 * Recordatorios de cobranza por WhatsApp — FASE 1 (configuración + vista previa).
 * Ninguna de estas rutas envía mensajes: solo leen la deuda y guardan la configuración.
 */

/** GET — configuración + a quién se le escribiría hoy con cada aviso. Solo lectura. */
export async function GET(request: Request) {
  const auth = await requireCobranzasModuleAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  try {
    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    const hoy = hoyAsuncionYmd(new Date());
    const config = await leerConfig(schema, auth.empresaId);
    const [avisos, historial] = await Promise.all([armarVistaPrevia(schema, auth.empresaId, hoy, config), leerHistorial(schema, auth.empresaId)]);
    return NextResponse.json(
      successResponse({
        hoy,
        dia_corte: DIA_CORTE,
        puede_editar: esRolAdminEmpresaOGlobal(auth.rol),
        config,
        variables: VARIABLES,
        textos_por_defecto: TEXTOS_POR_DEFECTO,
        proximos: {
          emision: diaEfectivo(proximoDia(hoy, config.dia_emision), "emision"),
          recordatorio: diaEfectivo(proximoDia(hoy, config.dia_recordatorio), "recordatorio"),
          mora: diaEfectivo(proximoDia(hoy, config.dia_aviso_corte), "mora"),
        },
        avisos,
        historial,
      })
    );
  } catch (e) {
    return NextResponse.json(errorResponse(e instanceof Error ? e.message : "Error"), { status: 500 });
  }
}

/** PUT — guarda días, hora, datos de pago, firma y textos. No activa ningún envío. */
export async function PUT(request: Request) {
  const auth = await requireCobranzasModuleAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  if (!esRolAdminEmpresaOGlobal(auth.rol)) {
    return NextResponse.json(errorResponse("Solo un administrador puede cambiar la configuración."), { status: 403 });
  }
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json(errorResponse("Body JSON inválido"), { status: 400 });
  }
  try {
    const cfg = parseConfig(body);
    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    await guardarConfig(schema, auth.empresaId, cfg, auth.usuarioCatalogId);
    return NextResponse.json(successResponse({ ok: true }));
  } catch (e) {
    const status = e instanceof RecordatorioError ? 400 : 500;
    return NextResponse.json(errorResponse(e instanceof Error ? e.message : "Error"), { status });
  }
}
