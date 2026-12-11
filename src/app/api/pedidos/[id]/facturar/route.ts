import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { API_ERRORS } from "@/lib/api/errors";
import { getPedidosSupabaseFromAuth } from "@/lib/pedidos/pedidos-service-client";
import { pedidoConNumeroDisplay } from "@/lib/pedidos/numero";
import { esUuid, type EstadoPedido } from "@/lib/pedidos/types";
import { obtenerSiguienteNumeroFacturaEmpresa } from "@/lib/facturacion/factura-suscripcion-servidor";
import { fechaMasDiasCalendario } from "@/lib/fechas/calendario";

type RouteCtx = { params: Promise<{ id: string }> };

/**
 * Crea una factura ERP (`facturas`) desde el pedido y vincula via
 * `pedidos_venta.factura_id`. Queda en `Pendiente` (borrador para SIFEN):
 * NO envía a SIFEN — el admin dispara el flujo actual desde Facturas.
 */
export async function POST(request: NextRequest, { params }: RouteCtx) {
  const { id } = await params;
  if (!esUuid(id)) return NextResponse.json(errorResponse("id inválido"), { status: 400 });

  const ctx = await getPedidosSupabaseFromAuth(request);
  if (!ctx) return NextResponse.json(errorResponse(API_ERRORS.UNAUTHORIZED), { status: 401 });
  const { auth, supabase } = ctx;

  const { data: cab } = await supabase
    .from("pedidos_venta")
    .select("*")
    .eq("empresa_id", auth.empresa_id)
    .eq("id", id)
    .maybeSingle();
  if (!cab) return NextResponse.json(errorResponse("Pedido no encontrado."), { status: 404 });

  const pedido = cab as {
    id: string;
    estado: EstadoPedido;
    cliente_id: string;
    fecha: string;
    moneda: string;
    total_estimado: number | string;
    condicion_venta: "contado" | "credito";
    plazo_dias: number | null;
    vendedor_usuario_id: string | null;
    factura_id: string | null;
  };

  if (pedido.estado === "facturado") {
    return NextResponse.json(errorResponse("El pedido ya fue facturado."), { status: 400 });
  }
  if (pedido.estado !== "confirmado") {
    return NextResponse.json(
      errorResponse("Sólo se puede facturar un pedido confirmado."),
      { status: 400 }
    );
  }

  const total = Number(pedido.total_estimado);
  if (!Number.isFinite(total) || total <= 0) {
    return NextResponse.json(errorResponse("Total del pedido inválido."), { status: 400 });
  }

  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(pedido.fecha)
    ? pedido.fecha
    : new Date().toISOString().slice(0, 10);

  const diasCredito =
    pedido.condicion_venta === "credito"
      ? pedido.plazo_dias != null && pedido.plazo_dias > 0
        ? pedido.plazo_dias
        : 30
      : 0;
  const fecha_vencimiento =
    pedido.condicion_venta === "credito" ? fechaMasDiasCalendario(fecha, diasCredito) : fecha;

  let numeroFactura: string;
  try {
    numeroFactura = await obtenerSiguienteNumeroFacturaEmpresa(supabase, auth.empresa_id);
  } catch (e) {
    console.error("[/api/pedidos/facturar] numero:", e instanceof Error ? e.message : e);
    return NextResponse.json(
      errorResponse("No se pudo asignar el número de factura."),
      { status: 500 }
    );
  }

  const tipoFac = pedido.condicion_venta === "credito" ? "credito" : "contado";
  const monedaFac = pedido.moneda === "USD" ? "USD" : "GS";

  const insert = {
    empresa_id: auth.empresa_id,
    cliente_id: pedido.cliente_id,
    numero_factura: numeroFactura,
    fecha,
    fecha_vencimiento,
    monto: total,
    saldo: total,
    estado: "Pendiente",
    tipo: tipoFac,
    moneda: monedaFac,
    ...(pedido.vendedor_usuario_id ? { vendedor_usuario_id: pedido.vendedor_usuario_id } : {}),
  };

  const { data: facturaCreada, error: errFac } = await supabase
    .from("facturas")
    .insert([insert])
    .select()
    .single();
  if (errFac) {
    console.error("[/api/pedidos/facturar] insert factura:", errFac.message);
    return NextResponse.json(errorResponse(errFac.message), { status: 400 });
  }

  const facturaId = (facturaCreada as { id: string }).id;
  const now = new Date().toISOString();

  const { data: upd, error: errUpd } = await supabase
    .from("pedidos_venta")
    .update({
      estado: "facturado",
      factura_id: facturaId,
      cerrado_by: auth.user?.id ?? null,
      cerrado_at: now,
      motivo_cierre: "facturado",
      updated_at: now,
    })
    .eq("empresa_id", auth.empresa_id)
    .eq("id", id)
    .select()
    .single();
  if (errUpd) {
    console.error("[/api/pedidos/facturar] update pedido:", errUpd.message);
    return NextResponse.json(
      errorResponse(
        `Factura creada (${numeroFactura}) pero no se pudo marcar el pedido como facturado: ${errUpd.message}`
      ),
      { status: 500 }
    );
  }

  return NextResponse.json(
    successResponse({ pedido: pedidoConNumeroDisplay(upd as Record<string, unknown>), factura: facturaCreada, numero_factura: numeroFactura })
  );
}
