import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { API_ERRORS } from "@/lib/api/errors";
import { getPedidosSupabaseFromAuth } from "@/lib/pedidos/pedidos-service-client";
import { pedidoConNumeroDisplay } from "@/lib/pedidos/numero";
import { esUuid } from "@/lib/pedidos/types";

type RouteCtx = { params: Promise<{ id: string }> };

/** POST /api/pedidos/[id]/cancelar — anula el pedido (estado = 'anulado'). */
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
    .select("id, estado")
    .eq("empresa_id", auth.empresa_id)
    .eq("id", id)
    .maybeSingle();
  if (!cur) return NextResponse.json(errorResponse("Pedido no encontrado."), { status: 404 });
  const estado = (cur as { estado: string }).estado;
  if (estado === "anulado") {
    return NextResponse.json(errorResponse("El pedido ya está anulado."), { status: 400 });
  }
  if (estado === "facturado") {
    return NextResponse.json(
      errorResponse("No se puede anular un pedido ya facturado. Emití nota de crédito."),
      { status: 400 }
    );
  }

  const now = new Date().toISOString();
  const { data, error } = await supabase
    .from("pedidos_venta")
    .update({
      estado: "anulado",
      anulado_by: auth.user?.id ?? null,
      anulado_at: now,
      motivo_anulacion: motivo || null,
      updated_at: now,
    })
    .eq("empresa_id", auth.empresa_id)
    .eq("id", id)
    .select()
    .single();
  if (error) return NextResponse.json(errorResponse(error.message), { status: 400 });
  return NextResponse.json(successResponse({ pedido: pedidoConNumeroDisplay(data as Record<string, unknown>) }));
}
