import { NextResponse } from "next/server";
import { requireCobranzasModuleAccess } from "@/lib/cobranzas/cobranzas-auth";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { esRolAdminEmpresaOGlobal } from "@/lib/auth/rol-empresa";
import { sendTextViaBaileysBridge } from "@/lib/chat/outbound-send-dispatch";
import {
  RecordatorioError, armarMensajePrueba, leerConfig, normalizarCelular, puenteWhatsappCobranzas, type TipoAviso,
} from "@/lib/cobranzas/recordatorios";
import { errorResponse, successResponse } from "@/lib/api/response";

export const runtime = "nodejs";

const TIPOS: TipoAviso[] = ["emision", "recordatorio", "vencimiento", "mora"];

/**
 * POST — envía UN mensaje de PRUEBA al número que escribe el administrador, armado con los
 * datos de un cliente real como muestra. Nunca le escribe al cliente: el único destinatario
 * posible es el número del body. No es el envío de recordatorios (que sigue sin existir).
 * Body: { telefono, tipo, cliente? }
 */
export async function POST(request: Request) {
  const auth = await requireCobranzasModuleAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  if (!esRolAdminEmpresaOGlobal(auth.rol)) {
    return NextResponse.json(errorResponse("Solo un administrador puede enviar una prueba."), { status: 403 });
  }
  let body: { telefono?: unknown; tipo?: unknown; cliente?: unknown };
  try {
    body = (await request.json()) as { telefono?: unknown; tipo?: unknown; cliente?: unknown };
  } catch {
    return NextResponse.json(errorResponse("Body JSON inválido"), { status: 400 });
  }
  const tipo = TIPOS.find((t) => t === body.tipo);
  const telefono = normalizarCelular(typeof body.telefono === "string" ? body.telefono : "");
  if (!tipo) return NextResponse.json(errorResponse("Elegí qué aviso enviar."), { status: 400 });
  if (!telefono) return NextResponse.json(errorResponse("El número no es un celular válido. Escribilo como 0981 123 456 o +595 981 123 456."), { status: 400 });
  try {
    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    const cfg = await leerConfig(schema, auth.empresaId);
    const { cliente, mensaje } = await armarMensajePrueba(schema, auth.empresaId, cfg, tipo, typeof body.cliente === "string" ? body.cliente : "");
    const puente = await puenteWhatsappCobranzas(schema, auth.empresaId);
    const r = await sendTextViaBaileysBridge(puente, telefono, mensaje, `${telefono}@s.whatsapp.net`);
    console.log("[recordatorios] prueba", { usuario: auth.usuarioCatalogId, tipo, cliente, ok: r.ok });
    if (!r.ok) return NextResponse.json(errorResponse(r.error ?? "WhatsApp no aceptó el mensaje."), { status: 502 });
    return NextResponse.json(successResponse({ cliente, telefono, mensaje }));
  } catch (e) {
    const status = e instanceof RecordatorioError ? 400 : 500;
    return NextResponse.json(errorResponse(e instanceof Error ? e.message : "Error"), { status });
  }
}