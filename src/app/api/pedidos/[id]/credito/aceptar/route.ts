import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { API_ERRORS } from "@/lib/api/errors";
import { getPedidosSupabaseFromAuth } from "@/lib/pedidos/pedidos-service-client";
import { pedidoConNumeroDisplay } from "@/lib/pedidos/numero";
import { esUuid } from "@/lib/pedidos/types";

type RouteCtx = { params: Promise<{ id: string }> };

/**
 * POST /api/pedidos/[id]/credito/aceptar
 * Analizando_credito → confirmado. Registra quién y cuándo aprobó en
 * confirmado_by/confirmado_at. Habilita facturar.
 */
export async function POST(request: NextRequest, { params }: RouteCtx) {
  const { id } = await params;
  if (!esUuid(id)) return NextResponse.json(errorResponse("id inválido"), { status: 400 });

  const ctx = await getPedidosSupabaseFromAuth(request);
  if (!ctx) return NextResponse.json(errorResponse(API_ERRORS.UNAUTHORIZED), { status: 401 });
  const { auth, supabase } = ctx;

  const { data: cur } = await supabase
    .from("pedidos_venta")
    .select("id, estado, condicion_venta")
    .eq("empresa_id", auth.empresa_id)
    .eq("id", id)
    .maybeSingle();
  if (!cur) return NextResponse.json(errorResponse("Pedido no encontrado."), { status: 404 });
  const row = cur as { estado: string; condicion_venta: string };
  if (row.condicion_venta !== "credito") {
    return NextResponse.json(
      errorResponse("Sólo pedidos a crédito tienen flujo de aprobación."),
      { status: 400 }
    );
  }
  if (row.estado !== "analizando_credito") {
    return NextResponse.json(
      errorResponse(`No se puede aprobar un pedido en estado ${row.estado}.`),
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("pedidos_venta")
    .update({
      estado: "confirmado",
      confirmado_by: auth.user?.id ?? null,
      confirmado_at: now,
      updated_at: now,
    })
    .eq("empresa_id", auth.empresa_id)
    .eq("id", id)
    .select()
    .single();
  if (error) return NextResponse.json(errorResponse(error.message), { status: 400 });
  return NextResponse.json(successResponse({ pedido: pedidoConNumeroDisplay(data as Record<string, unknown>) }));
}
