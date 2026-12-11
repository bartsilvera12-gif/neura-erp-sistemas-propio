import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { API_ERRORS } from "@/lib/api/errors";
import { getPedidosSupabaseFromAuth } from "@/lib/pedidos/pedidos-service-client";
import { pedidoConNumeroDisplay } from "@/lib/pedidos/numero";
import { esUuid } from "@/lib/pedidos/types";

type RouteCtx = { params: Promise<{ id: string }> };

export async function POST(request: NextRequest, { params }: RouteCtx) {
  const { id } = await params;
  if (!esUuid(id)) return NextResponse.json(errorResponse("id inválido"), { status: 400 });

  const ctx = await getPedidosSupabaseFromAuth(request);
  if (!ctx) return NextResponse.json(errorResponse(API_ERRORS.UNAUTHORIZED), { status: 401 });
  const { auth, supabase } = ctx;

  const { data: cur } = await supabase
    .from("pedidos_venta")
    .select("id, estado, condicion_venta, entidad_financiera_id")
    .eq("empresa_id", auth.empresa_id)
    .eq("id", id)
    .maybeSingle();
  if (!cur) return NextResponse.json(errorResponse("Pedido no encontrado."), { status: 404 });
  const row = cur as { estado: string; condicion_venta: string; entidad_financiera_id: string | null };
  if (row.estado !== "borrador") {
    return NextResponse.json(
      errorResponse(`No se puede confirmar un pedido en estado ${row.estado}.`),
      { status: 400 }
    );
  }
  if (row.condicion_venta === "credito" && !row.entidad_financiera_id) {
    return NextResponse.json(
      errorResponse("Elegí la entidad financiera a la que se envía la solicitud de crédito."),
      { status: 400 }
    );
  }

  const { count } = await supabase
    .from("pedidos_venta_items")
    .select("id", { count: "exact", head: true })
    .eq("pedido_id", id);
  if (!count || count === 0) {
    return NextResponse.json(errorResponse("El pedido no tiene ítems."), { status: 400 });
  }

  // Crédito: pasa primero a análisis; cartera/finanzas decide aceptar o rechazar.
  // Contado: confirma directo y queda listo para facturar.
  const now = new Date().toISOString();
  const esCredito = row.condicion_venta === "credito";
  const update: Record<string, unknown> = { updated_at: now };
  if (esCredito) {
    update.estado = "analizando_credito";
  } else {
    update.estado = "confirmado";
    update.confirmado_by = auth.user?.id ?? null;
    update.confirmado_at = now;
  }

  const { data, error } = await supabase
    .from("pedidos_venta")
    .update(update)
    .eq("empresa_id", auth.empresa_id)
    .eq("id", id)
    .select()
    .single();
  if (error) return NextResponse.json(errorResponse(error.message), { status: 400 });
  return NextResponse.json(successResponse({ pedido: pedidoConNumeroDisplay(data as Record<string, unknown>) }));
}
