import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { API_ERRORS } from "@/lib/api/errors";
import { getPedidosSupabaseFromAuth } from "@/lib/pedidos/pedidos-service-client";
import { pedidoConNumeroDisplay } from "@/lib/pedidos/numero";
import { esUuid } from "@/lib/pedidos/types";

type RouteCtx = { params: Promise<{ id: string }> };

/**
 * POST /api/pedidos/[id]/credito/rechazar
 * Analizando_credito → credito_rechazado. Pide motivo (opcional) y lo deja en
 * motivo_rechazo_credito. Terminal (el pedido no se factura).
 */
export async function POST(request: NextRequest, { params }: RouteCtx) {
  const { id } = await params;
  if (!esUuid(id)) return NextResponse.json(errorResponse("id inválido"), { status: 400 });

  const ctx = await getPedidosSupabaseFromAuth(request);
  if (!ctx) return NextResponse.json(errorResponse(API_ERRORS.UNAUTHORIZED), { status: 401 });
  const { auth, supabase } = ctx;

  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const motivo = typeof body.motivo === "string" ? body.motivo.trim() : "";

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
      errorResponse("Sólo pedidos a crédito tienen flujo de rechazo."),
      { status: 400 }
    );
  }
  if (row.estado !== "analizando_credito") {
    return NextResponse.json(
      errorResponse(`No se puede rechazar un pedido en estado ${row.estado}.`),
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("pedidos_venta")
    .update({
      estado: "credito_rechazado",
      credito_rechazado_by: auth.user?.id ?? null,
      credito_rechazado_at: now,
      motivo_rechazo_credito: motivo || null,
      updated_at: now,
    })
    .eq("empresa_id", auth.empresa_id)
    .eq("id", id)
    .select()
    .single();
  if (error) return NextResponse.json(errorResponse(error.message), { status: 400 });
  return NextResponse.json(successResponse({ pedido: pedidoConNumeroDisplay(data as Record<string, unknown>) }));
}
