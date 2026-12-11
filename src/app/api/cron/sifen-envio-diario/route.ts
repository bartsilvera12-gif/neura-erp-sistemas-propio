import { NextRequest, NextResponse } from "next/server";
import { correrEnvioDiario } from "@/lib/sifen/envio-diario";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * POST /api/cron/sifen-envio-diario — corre ya el envío de facturas a SIFEN del final del día
 * (normalmente lo hace solo el servidor cada 5 minutos, ver `envio-diario.ts`).
 * `?forzar=1` manda también las de hoy aunque no sean las 22:00.
 * Seguridad: `Authorization: Bearer <CRON_SECRET>`.
 */
export async function POST(request: NextRequest) {
  const esperado = process.env.CRON_SECRET?.trim();
  if (!esperado || request.headers.get("authorization") !== `Bearer ${esperado}`) {
    return NextResponse.json({ success: false, error: "No autorizado" }, { status: 401 });
  }
  const forzar = request.nextUrl.searchParams.get("forzar") === "1";
  try {
    const resumen = await correrEnvioDiario({ forzarEnvio: forzar });
    return NextResponse.json({ success: true, data: resumen });
  } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "Error" }, { status: 500 });
  }
}
