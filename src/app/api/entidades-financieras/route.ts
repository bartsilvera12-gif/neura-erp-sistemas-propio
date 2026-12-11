import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { API_ERRORS } from "@/lib/api/errors";
import { getPedidosSupabaseFromAuth } from "@/lib/pedidos/pedidos-service-client";

/**
 * Catálogo tenant de entidades financieras / bancos a los que se envían
 * solicitudes de crédito desde el módulo de Pedidos.
 */

export async function GET(request: NextRequest) {
  try {
    const ctx = await getPedidosSupabaseFromAuth(request);
    if (!ctx) return NextResponse.json(errorResponse(API_ERRORS.UNAUTHORIZED), { status: 401 });
    const { auth, supabase } = ctx;
    const sp = request.nextUrl.searchParams;
    const soloActivos = sp.get("solo_activos") === "1";

    let q = supabase
      .from("entidades_financieras")
      .select("id, nombre, tipo, activo, orden")
      .eq("empresa_id", auth.empresa_id)
      .order("orden", { ascending: true })
      .order("nombre", { ascending: true });
    if (soloActivos) q = q.eq("activo", true);

    const { data, error } = await q;
    if (error) return NextResponse.json(errorResponse(error.message), { status: 400 });
    return NextResponse.json(successResponse({ entidades: data ?? [] }));
  } catch (err) {
    console.error("[/api/entidades-financieras GET]", err instanceof Error ? err.message : err);
    return NextResponse.json(errorResponse("No se pudieron cargar las entidades."), { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await getPedidosSupabaseFromAuth(request);
    if (!ctx) return NextResponse.json(errorResponse(API_ERRORS.UNAUTHORIZED), { status: 401 });
    const { auth, supabase } = ctx;

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const nombre = typeof body.nombre === "string" ? body.nombre.trim() : "";
    if (!nombre) {
      return NextResponse.json(errorResponse("El nombre es obligatorio."), { status: 400 });
    }
    const tipo = typeof body.tipo === "string" ? body.tipo.trim() : "";

    const insert = {
      empresa_id: auth.empresa_id,
      nombre,
      tipo: tipo || null,
      activo: true,
      orden: 0,
      created_by: auth.user?.id ?? null,
    };

    const { data, error } = await supabase
      .from("entidades_financieras")
      .insert([insert])
      .select()
      .single();
    if (error) {
      if (error.code === "23505") {
        return NextResponse.json(
          errorResponse("Ya existe una entidad con ese nombre."),
          { status: 409 }
        );
      }
      return NextResponse.json(errorResponse(error.message), { status: 400 });
    }
    return NextResponse.json(successResponse({ entidad: data }));
  } catch (err) {
    console.error("[/api/entidades-financieras POST]", err instanceof Error ? err.message : err);
    return NextResponse.json(errorResponse("No se pudo crear la entidad."), { status: 500 });
  }
}
