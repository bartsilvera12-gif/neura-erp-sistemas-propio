import { NextResponse } from "next/server";
import { getChatServiceClientForEmpresa } from "@/app/api/chat/_chat-service-client";
import { requireCobranzasModuleAccess } from "@/lib/cobranzas/cobranzas-auth";
import { hoyAsuncionYmd } from "@/lib/cobranzas/cobranzas-data";
import { DIA_CORTE, evaluarMora, modoBloqueoMora, sumarDias } from "@/lib/cobranzas/bloqueo-mora";
import { errorResponse, successResponse } from "@/lib/api/response";

/**
 * GET — pantalla "Bloqueos por falta de pago": a quién le toca hoy, quién cae mañana,
 * quién sigue cubierto y las últimas corridas. Solo lectura.
 */
export async function GET(request: Request) {
  const auth = await requireCobranzasModuleAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });

  try {
    const sb = await getChatServiceClientForEmpresa(auth.empresaId);
    const hoy = hoyAsuncionYmd(new Date());
    const [evHoy, evManana, corridas] = await Promise.all([
      evaluarMora(sb, auth.empresaId, hoy),
      evaluarMora(sb, auth.empresaId, sumarDias(hoy, 1)),
      sb
        .from("bloqueo_mora_corridas")
        .select("id, fecha, tipo, modo, detalle, created_at")
        .eq("empresa_id", auth.empresaId)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);
    const caenHoy = new Set(evHoy.caen.map((c) => c.cliente_id));
    return NextResponse.json(
      successResponse({
        hoy,
        modo: modoBloqueoMora(),
        dia_corte: DIA_CORTE,
        caen_hoy: evHoy.caen,
        caen_manana: evManana.caen.filter((c) => !caenHoy.has(c.cliente_id)),
        cubiertos: evHoy.cubiertos,
        corridas: corridas.error ? [] : (corridas.data ?? []),
      })
    );
  } catch (e) {
    return NextResponse.json(errorResponse(e instanceof Error ? e.message : "Error"), { status: 500 });
  }
}
