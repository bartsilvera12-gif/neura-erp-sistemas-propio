import { NextResponse } from "next/server";
import { getChatServiceClientForEmpresa } from "@/app/api/chat/_chat-service-client";
import { errorResponse, successResponse } from "@/lib/api/response";
import { requireProyectosApiAccess } from "@/lib/proyectos/proyectos-auth";
import { puedeVerEjecutivo, resolverPerfilDashboard } from "@/lib/proyectos/dashboard/acceso";

/**
 * GET /api/proyectos/totales — cuántos proyectos hay de cada tipo (ERP, Web, Web + ERP),
 * de siempre, sin filtro de fechas. No cuenta los archivados ni los cancelados.
 * Mismo acceso que el Dashboard Ejecutivo.
 */
export async function GET(request: Request) {
  const auth = await requireProyectosApiAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  try {
    const perfil = await resolverPerfilDashboard(auth);
    if (!puedeVerEjecutivo(perfil)) {
      return NextResponse.json(errorResponse("Sin acceso a los tableros"), { status: 403 });
    }
    const sb = await getChatServiceClientForEmpresa(auth.empresaId);
    const [tipos, estados] = await Promise.all([
      sb.from("proyecto_tipos").select("id, nombre, codigo").eq("empresa_id", auth.empresaId),
      sb.from("proyecto_estados").select("id, codigo").eq("empresa_id", auth.empresaId),
    ]);
    if (tipos.error) throw new Error(tipos.error.message);
    if (estados.error) throw new Error(estados.error.message);
    const codigoEstado = new Map((estados.data ?? []).map((e) => [e.id as string, String(e.codigo ?? "")]));

    const proyectos: { tipo_id: string | null; estado_id: string | null }[] = [];
    for (let desde = 0; ; desde += 1000) {
      const { data, error } = await sb
        .from("proyectos")
        .select("tipo_id, estado_id")
        .eq("empresa_id", auth.empresaId)
        .eq("archivado", false)
        .range(desde, desde + 999);
      if (error) throw new Error(error.message);
      proyectos.push(...((data ?? []) as typeof proyectos));
      if (!data || data.length < 1000) break;
    }

    const filas = (tipos.data ?? []).map((t) => ({ tipo_id: t.id as string, nombre: String(t.nombre ?? ""), codigo: (t.codigo as string | null) ?? null, total: 0, entregados: 0, en_curso: 0, pausados: 0 }));
    const porId = new Map(filas.map((f) => [f.tipo_id, f]));
    let cancelados = 0;
    for (const p of proyectos) {
      const est = codigoEstado.get(p.estado_id ?? "") ?? "";
      if (est === "cancelado") {
        cancelados += 1;
        continue;
      }
      const f = p.tipo_id ? porId.get(p.tipo_id) : undefined;
      if (!f) continue;
      f.total += 1;
      if (est === "publicado") f.entregados += 1;
      else if (est === "pausado") f.pausados += 1;
      else f.en_curso += 1;
    }
    const orden: Record<string, number> = { saas: 0, web: 1, web_saas: 2 };
    filas.sort((a, b) => (orden[a.codigo ?? ""] ?? 9) - (orden[b.codigo ?? ""] ?? 9));
    return NextResponse.json(successResponse({ tipos: filas, total: filas.reduce((s, f) => s + f.total, 0), cancelados }));
  } catch (e) {
    const msg = e instanceof Error ? e.message : "No se pudieron contar los proyectos";
    return NextResponse.json(errorResponse(msg), { status: 500 });
  }
}
