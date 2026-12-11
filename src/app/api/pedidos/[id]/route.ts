import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { pedidoConNumeroDisplay } from "@/lib/pedidos/numero";
import { API_ERRORS } from "@/lib/api/errors";
import { getPedidosSupabaseFromAuth } from "@/lib/pedidos/pedidos-service-client";
import { esUuid, recalcularTotales, type PedidoItem } from "@/lib/pedidos/types";

type RouteCtx = { params: Promise<{ id: string }> };

export async function GET(request: NextRequest, { params }: RouteCtx) {
  try {
    const { id } = await params;
    if (!esUuid(id)) {
      return NextResponse.json(errorResponse("id inválido"), { status: 400 });
    }
    const ctx = await getPedidosSupabaseFromAuth(request);
    if (!ctx) {
      return NextResponse.json(errorResponse(API_ERRORS.UNAUTHORIZED), { status: 401 });
    }
    const { auth, supabase } = ctx;

    const { data: cab, error } = await supabase
      .from("pedidos_venta")
      .select("*")
      .eq("empresa_id", auth.empresa_id)
      .eq("id", id)
      .maybeSingle();
    if (error) return NextResponse.json(errorResponse(error.message), { status: 400 });
    if (!cab) return NextResponse.json(errorResponse("Pedido no encontrado."), { status: 404 });

    const { data: items, error: errIt } = await supabase
      .from("pedidos_venta_items")
      .select("*")
      .eq("pedido_id", id)
      .order("orden", { ascending: true });
    if (errIt) return NextResponse.json(errorResponse(errIt.message), { status: 400 });

    const cabOut = pedidoConNumeroDisplay(cab as Record<string, unknown>);
    return NextResponse.json(successResponse({ pedido: { ...cabOut, items: items ?? [] } }));
  } catch (err) {
    console.error("[/api/pedidos/[id] GET]", err instanceof Error ? err.message : err);
    return NextResponse.json(errorResponse("Error al leer el pedido."), { status: 500 });
  }
}

export async function PATCH(request: NextRequest, { params }: RouteCtx) {
  try {
    const { id } = await params;
    if (!esUuid(id)) return NextResponse.json(errorResponse("id inválido"), { status: 400 });

    const ctx = await getPedidosSupabaseFromAuth(request);
    if (!ctx) return NextResponse.json(errorResponse(API_ERRORS.UNAUTHORIZED), { status: 401 });
    const { auth, supabase } = ctx;

    const { data: cur } = await supabase
      .from("pedidos_venta")
      .select("id, estado")
      .eq("empresa_id", auth.empresa_id)
      .eq("id", id)
      .maybeSingle();
    if (!cur) return NextResponse.json(errorResponse("Pedido no encontrado."), { status: 404 });

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

    // Si el request SÓLO toca credito_datos, lo aceptamos también en
    // analizando_credito / credito_rechazado (el vendedor completa el
    // formulario después de enviar la solicitud).
    const soloCreditoDatos =
      Object.keys(body).length > 0 &&
      Object.keys(body).every((k) => k === "credito_datos");
    const estadoActual = (cur as { estado: string }).estado;
    const estadosParaCreditoDatos = new Set(["borrador", "analizando_credito", "credito_rechazado"]);
    const puedeEditar = soloCreditoDatos
      ? estadosParaCreditoDatos.has(estadoActual)
      : estadoActual === "borrador";
    if (!puedeEditar) {
      return NextResponse.json(
        errorResponse(
          soloCreditoDatos
            ? `No se puede actualizar el formulario de crédito en estado ${estadoActual}.`
            : "Sólo se puede editar un pedido en borrador."
        ),
        { status: 400 }
      );
    }

    const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (esUuid(body.cliente_id)) patch.cliente_id = String(body.cliente_id);
    if (body.vendedor_usuario_id === null || esUuid(body.vendedor_usuario_id)) {
      patch.vendedor_usuario_id = body.vendedor_usuario_id === null ? null : String(body.vendedor_usuario_id);
    }
    if (typeof body.fecha === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.fecha)) patch.fecha = body.fecha;
    if (body.fecha_estimada === null) patch.fecha_estimada = null;
    else if (typeof body.fecha_estimada === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.fecha_estimada)) {
      patch.fecha_estimada = body.fecha_estimada;
    }
    if (body.moneda === "USD" || body.moneda === "PYG") patch.moneda = body.moneda;
    if (Number.isFinite(Number(body.tipo_cambio)) && Number(body.tipo_cambio) > 0) {
      patch.tipo_cambio = Number(body.tipo_cambio);
    }
    if (typeof body.observaciones === "string") patch.observaciones = body.observaciones.trim() || null;
    if (body.condicion_venta === "contado" || body.condicion_venta === "credito") {
      patch.condicion_venta = body.condicion_venta;
    }
    if (body.plazo_dias === null) patch.plazo_dias = null;
    else if (Number.isFinite(Number(body.plazo_dias))) {
      patch.plazo_dias = Math.max(0, Math.floor(Number(body.plazo_dias)));
    }
    const CUOTAS_PERMITIDAS = new Set([2, 6, 10, 12, 15, 18]);
    if (body.cantidad_cuotas === null) patch.cantidad_cuotas = null;
    else if (CUOTAS_PERMITIDAS.has(Number(body.cantidad_cuotas))) {
      patch.cantidad_cuotas = Number(body.cantidad_cuotas);
      patch.plazo_dias = patch.cantidad_cuotas * 30;
    }
    if (body.credito_datos === null) patch.credito_datos = null;
    else if (body.credito_datos && typeof body.credito_datos === "object") {
      patch.credito_datos = body.credito_datos;
    }
    if (body.entidad_financiera_id === null) {
      patch.entidad_financiera_id = null;
      patch.entidad_financiera_nombre = null;
    } else if (esUuid(body.entidad_financiera_id)) {
      const entId = String(body.entidad_financiera_id);
      const { data: ent } = await supabase
        .from("entidades_financieras")
        .select("id, nombre, activo")
        .eq("empresa_id", auth.empresa_id)
        .eq("id", entId)
        .maybeSingle();
      if (!ent) {
        return NextResponse.json(
          errorResponse("La entidad financiera seleccionada no existe."),
          { status: 400 }
        );
      }
      const e = ent as { nombre?: string; activo?: boolean };
      if (e.activo === false) {
        return NextResponse.json(
          errorResponse("La entidad financiera seleccionada está inactiva."),
          { status: 400 }
        );
      }
      patch.entidad_financiera_id = entId;
      patch.entidad_financiera_nombre = typeof e.nombre === "string" ? e.nombre : null;
    }

    // Reemplazo total de items si vienen (más simple que diff).
    if (Array.isArray(body.items)) {
      const items: Omit<PedidoItem, "id" | "subtotal">[] = [];
      for (const [i, raw] of (body.items as Record<string, unknown>[]).entries()) {
        const descripcion = typeof raw.descripcion === "string" ? raw.descripcion.trim() : "";
        if (!descripcion) {
          return NextResponse.json(errorResponse(`Línea ${i + 1}: falta la descripción.`), { status: 400 });
        }
        const cantidad = Number(raw.cantidad);
        if (!Number.isFinite(cantidad) || cantidad <= 0) {
          return NextResponse.json(errorResponse(`Línea ${i + 1}: la cantidad debe ser mayor a 0.`), { status: 400 });
        }
        const precio = Number(raw.precio_unitario);
        if (!Number.isFinite(precio) || precio < 0) {
          return NextResponse.json(errorResponse(`Línea ${i + 1}: el precio debe ser >= 0.`), { status: 400 });
        }
        items.push({
          producto_id: esUuid(raw.producto_id) ? String(raw.producto_id) : null,
          descripcion,
          cantidad,
          precio_unitario: precio,
          descuento: Math.max(0, Number(raw.descuento) || 0),
          orden: Number(raw.orden) || i,
        });
      }
      const descuentoCab = Number(body.descuento) || 0;
      const { subtotal, total, itemsSubtotales } = recalcularTotales(items, descuentoCab);
      patch.subtotal = subtotal;
      patch.descuento = Math.max(0, descuentoCab);
      patch.total_estimado = total;

      await supabase.from("pedidos_venta_items").delete().eq("pedido_id", id);
      const itemsInsert = items.map((it, i) => ({
        empresa_id: auth.empresa_id,
        pedido_id: id,
        producto_id: it.producto_id,
        descripcion: it.descripcion,
        cantidad: it.cantidad,
        precio_unitario: it.precio_unitario,
        descuento: it.descuento,
        subtotal: itemsSubtotales[i],
        orden: it.orden,
      }));
      if (itemsInsert.length > 0) {
        const { error: errIt } = await supabase.from("pedidos_venta_items").insert(itemsInsert);
        if (errIt) return NextResponse.json(errorResponse(errIt.message), { status: 400 });
      }
    }

    const { data, error } = await supabase
      .from("pedidos_venta")
      .update(patch)
      .eq("empresa_id", auth.empresa_id)
      .eq("id", id)
      .select()
      .single();
    if (error) return NextResponse.json(errorResponse(error.message), { status: 400 });
    return NextResponse.json(successResponse({ pedido: pedidoConNumeroDisplay(data as Record<string, unknown>) }));
  } catch (err) {
    console.error("[/api/pedidos/[id] PATCH]", err instanceof Error ? err.message : err);
    return NextResponse.json(errorResponse("Error al actualizar el pedido."), { status: 500 });
  }
}

export async function DELETE(request: NextRequest, { params }: RouteCtx) {
  try {
    const { id } = await params;
    if (!esUuid(id)) return NextResponse.json(errorResponse("id inválido"), { status: 400 });

    const ctx = await getPedidosSupabaseFromAuth(request);
    if (!ctx) return NextResponse.json(errorResponse(API_ERRORS.UNAUTHORIZED), { status: 401 });
    const { auth, supabase } = ctx;

    const { data: cur } = await supabase
      .from("pedidos_venta")
      .select("id, estado")
      .eq("empresa_id", auth.empresa_id)
      .eq("id", id)
      .maybeSingle();
    if (!cur) return NextResponse.json(errorResponse("Pedido no encontrado."), { status: 404 });
    if ((cur as { estado: string }).estado !== "borrador") {
      return NextResponse.json(
        errorResponse("Sólo se puede eliminar un pedido en borrador. Anulá en vez de borrar."),
        { status: 400 }
      );
    }

    const { error } = await supabase
      .from("pedidos_venta")
      .delete()
      .eq("empresa_id", auth.empresa_id)
      .eq("id", id);
    if (error) return NextResponse.json(errorResponse(error.message), { status: 400 });
    return NextResponse.json(successResponse({ deleted: true }));
  } catch (err) {
    console.error("[/api/pedidos/[id] DELETE]", err instanceof Error ? err.message : err);
    return NextResponse.json(errorResponse("Error al borrar el pedido."), { status: 500 });
  }
}
