import { NextResponse } from "next/server";
import { resolverAccesoFireflies } from "@/lib/fireflies/acceso";
import { FirefliesError, armarTranscripcion, obtenerReunion } from "@/lib/fireflies/api";

/**
 * GET /api/fireflies/reuniones/[id]?completa=1
 *
 * Detalle de una reunión. Con `completa=1` suma la transcripción entera (texto
 * plano, por orador) para adjuntarla al comentario.
 *
 * Un usuario solo puede abrir reuniones de SU canal: el id llega del navegador,
 * así que se vuelve a comprobar acá y no se confía en la lista.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await params;
    if (!/^[A-Za-z0-9_-]{6,64}$/.test(id)) {
      return NextResponse.json({ success: false, error: "Reunión inválida." }, { status: 400 });
    }
    const acceso = await resolverAccesoFireflies(request);
    if (!acceso.ok) return NextResponse.json({ success: false, error: acceso.error }, { status: acceso.status });
    if (!acceso.habilitado) return NextResponse.json({ success: false, error: "Función no disponible." }, { status: 403 });

    const completa = new URL(request.url).searchParams.get("completa") === "1";
    const { reunion, frases } = await obtenerReunion(id, completa);

    const permitido = acceso.esAdmin || (acceso.canalPropio != null && reunion.canales.includes(acceso.canalPropio));
    if (!permitido) {
      return NextResponse.json({ success: false, error: "Esa reunión no está en tu canal." }, { status: 403 });
    }

    return NextResponse.json({
      success: true,
      data: {
        id: reunion.id,
        titulo: reunion.titulo,
        fecha: reunion.fecha,
        duracion_min: reunion.duracionMin,
        resumen: reunion.resumen,
        pendientes: reunion.pendientes,
        con_resumen: reunion.conResumen,
        enlace: `https://app.fireflies.ai/view/${reunion.id}`,
        ...(completa ? { transcripcion: armarTranscripcion(frases) } : {}),
      },
    });
  } catch (e) {
    const status = e instanceof FirefliesError ? e.status : 500;
    const error = e instanceof Error ? e.message : "No se pudo traer la reunión.";
    return NextResponse.json({ success: false, error }, { status });
  }
}
