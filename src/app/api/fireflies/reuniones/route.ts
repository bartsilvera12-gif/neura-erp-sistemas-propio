import { NextResponse } from "next/server";
import { resolverAccesoFireflies } from "@/lib/fireflies/acceso";
import { FirefliesError, listarCanales, listarReuniones, type FirefliesCanal } from "@/lib/fireflies/api";

/**
 * GET /api/fireflies/reuniones
 *
 *   ?estado=1   → solo dice si el usuario puede usar la función (no consulta a Fireflies).
 *   ?q=texto    → busca en el título y en lo conversado.
 *   ?canal=id   → solo administradores: mirar otro canal.
 *
 * Devuelve las reuniones del canal del usuario, de la más nueva a la más vieja.
 */
export async function GET(request: Request) {
  try {
    const acceso = await resolverAccesoFireflies(request);
    if (!acceso.ok) return NextResponse.json({ success: false, error: acceso.error }, { status: acceso.status });
    if (!acceso.habilitado) return NextResponse.json({ success: true, habilitado: false });

    const url = new URL(request.url);
    if (url.searchParams.get("estado") === "1") {
      return NextResponse.json({ success: true, habilitado: true });
    }

    let canales: FirefliesCanal[] = [];
    if (acceso.esAdmin) canales = await listarCanales();

    const pedido = (url.searchParams.get("canal") ?? "").trim();
    let canalId = acceso.canalPropio;
    if (acceso.esAdmin && pedido && canales.some((c) => c.id === pedido)) canalId = pedido;
    if (!canalId && acceso.esAdmin) canalId = canales[0]?.id ?? null;
    if (!canalId) {
      return NextResponse.json({ success: true, habilitado: true, canales, canal_id: null, reuniones: [] });
    }

    const reuniones = await listarReuniones({ canalId, buscar: url.searchParams.get("q") ?? "" });
    return NextResponse.json({
      success: true,
      habilitado: true,
      canales,
      canal_id: canalId,
      reuniones: reuniones.map((r) => ({
        id: r.id,
        titulo: r.titulo,
        fecha: r.fecha,
        duracion_min: r.duracionMin,
        resumen: r.resumen,
        pendientes: r.pendientes,
        con_resumen: r.conResumen,
      })),
    });
  } catch (e) {
    const status = e instanceof FirefliesError ? e.status : 500;
    const error = e instanceof Error ? e.message : "No se pudieron traer las reuniones.";
    return NextResponse.json({ success: false, error }, { status });
  }
}
