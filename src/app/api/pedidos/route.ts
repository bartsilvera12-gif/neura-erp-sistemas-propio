import { NextRequest, NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { pedidoConNumeroDisplay } from "@/lib/pedidos/numero";
import { API_ERRORS } from "@/lib/api/errors";
import { getPedidosSupabaseFromAuth } from "@/lib/pedidos/pedidos-service-client";
import {
  esUuid,
  recalcularTotales,
  type CondicionVenta,
  type EstadoPedido,
  type PedidoItem,
} from "@/lib/pedidos/types";

type RawItem = Partial<
  Pick<PedidoItem, "producto_id" | "descripcion" | "cantidad" | "precio_unitario" | "descuento" | "orden">
>;

type SupabaseLike = Awaited<ReturnType<typeof getPedidosSupabaseFromAuth>> extends infer T
  ? T extends { supabase: infer S }
    ? S
    : never
  : never;

async function siguienteNumero(
  supabase: SupabaseLike,
  empresaId: string
): Promise<{ n: number; display: string } | null> {
  try {
    // Base para el contador: max(numero) existente en el tenant, para convivir
    // con tenants como 'neura' (delivery) donde ya hay filas con numero integer
    // y UNIQUE(empresa, numero). Fallback: lo guardado en pedidos_venta_numero_seq.
    const { data: maxRow } = await supabase
      .from("pedidos_venta")
      .select("numero")
      .eq("empresa_id", empresaId)
      .order("numero", { ascending: false })
      .limit(1)
      .maybeSingle();
    const maxActual =
      maxRow && typeof (maxRow as { numero?: unknown }).numero === "number"
        ? (maxRow as { numero: number }).numero
        : 0;

    const { data: row } = await supabase
      .from("pedidos_venta_numero_seq")
      .select("ultimo_numero")
      .eq("empresa_id", empresaId)
      .maybeSingle();
    const seqActual =
      row && typeof (row as { ultimo_numero?: unknown }).ultimo_numero === "number"
        ? (row as { ultimo_numero: number }).ultimo_numero
        : 0;

    const siguiente = Math.max(maxActual, seqActual) + 1;

    if (row) {
      const { error } = await supabase
        .from("pedidos_venta_numero_seq")
        .update({ ultimo_numero: siguiente })
        .eq("empresa_id", empresaId);
      if (error) {
        console.error("[/api/pedidos] next_numero update:", error.message);
        return null;
      }
    } else {
      const { error } = await supabase
        .from("pedidos_venta_numero_seq")
        .insert([{ empresa_id: empresaId, ultimo_numero: siguiente }]);
      if (error) {
        console.error("[/api/pedidos] next_numero insert:", error.message);
        return null;
      }
    }
    return { n: siguiente, display: "PV-" + String(siguiente).padStart(6, "0") };
  } catch (e) {
    console.error("[/api/pedidos] next_numero catch:", e instanceof Error ? e.message : e);
    return null;
  }
}

export async function GET(request: NextRequest) {
  try {
    const ctx = await getPedidosSupabaseFromAuth(request);
    if (!ctx) {
      return NextResponse.json(errorResponse(API_ERRORS.UNAUTHORIZED), { status: 401 });
    }
    const { auth, supabase } = ctx;
    const sp = request.nextUrl.searchParams;

    let q = supabase
      .from("pedidos_venta")
      .select("*")
      .eq("empresa_id", auth.empresa_id)
      .order("fecha", { ascending: false })
      .order("created_at", { ascending: false });

    const estado = sp.get("estado");
    if (
      estado &&
      ["borrador", "confirmado", "analizando_credito", "credito_rechazado", "facturado", "anulado"].includes(estado)
    ) {
      q = q.eq("estado", estado);
    }
    const cliente = sp.get("cliente_id");
    if (cliente && esUuid(cliente)) q = q.eq("cliente_id", cliente);
    const vendedor = sp.get("vendedor_usuario_id");
    if (vendedor && esUuid(vendedor)) q = q.eq("vendedor_usuario_id", vendedor);
    const desde = sp.get("desde");
    if (desde && /^\d{4}-\d{2}-\d{2}$/.test(desde)) q = q.gte("fecha", desde);
    const hasta = sp.get("hasta");
    if (hasta && /^\d{4}-\d{2}-\d{2}$/.test(hasta)) q = q.lte("fecha", hasta);

    const { data, error } = await q;
    if (error) return NextResponse.json(errorResponse(error.message), { status: 400 });

    const rows = (data ?? []) as Record<string, unknown>[];

    // Enriquecer con nombre de cliente actualizado (best-effort). `cliente_nombre`
    // se guarda al crear, pero el cliente puede haber cambiado de nombre después.
    try {
      const clienteIds = Array.from(
        new Set(
          rows
            .map((r) => (typeof r.cliente_id === "string" ? r.cliente_id : null))
            .filter((v): v is string => Boolean(v))
        )
      );
      if (clienteIds.length > 0) {
        const { data: clientes } = await supabase
          .from("clientes")
          .select("id, nombre, empresa, razon_social, nombre_contacto")
          .eq("empresa_id", auth.empresa_id)
          .in("id", clienteIds);
        const map = new Map<string, string>();
        for (const c of (clientes ?? []) as Record<string, unknown>[]) {
          const id = typeof c.id === "string" ? c.id : "";
          if (!id) continue;
          const nombre =
            (typeof c.empresa === "string" && c.empresa) ||
            (typeof c.razon_social === "string" && c.razon_social) ||
            (typeof c.nombre_contacto === "string" && c.nombre_contacto) ||
            (typeof c.nombre === "string" && c.nombre) ||
            "";
          if (nombre) map.set(id, nombre);
        }
        for (const r of rows) {
          const id = typeof r.cliente_id === "string" ? r.cliente_id : "";
          const vivo = id ? map.get(id) : undefined;
          if (vivo) r.cliente_nombre = vivo;
        }
      }
    } catch (e) {
      console.error("[/api/pedidos] enrich clientes:", e instanceof Error ? e.message : e);
    }

    const rowsNormalizadas = (rows ?? []).map((r) => pedidoConNumeroDisplay(r as Record<string, unknown>));
    return NextResponse.json(successResponse({ pedidos: rowsNormalizadas }));
  } catch (err) {
    console.error("[/api/pedidos GET]", err instanceof Error ? err.message : err);
    return NextResponse.json(errorResponse("No se pudieron cargar los pedidos."), { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const ctx = await getPedidosSupabaseFromAuth(request);
    if (!ctx) {
      return NextResponse.json(errorResponse(API_ERRORS.UNAUTHORIZED), { status: 401 });
    }
    const { auth, supabase } = ctx;
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;

    const cliente_id = typeof body.cliente_id === "string" ? body.cliente_id.trim() : "";
    if (!esUuid(cliente_id)) {
      return NextResponse.json(errorResponse("Falta el cliente."), { status: 400 });
    }
    const itemsRaw = Array.isArray(body.items) ? (body.items as RawItem[]) : [];
    if (itemsRaw.length === 0) {
      return NextResponse.json(errorResponse("El pedido necesita al menos 1 ítem."), { status: 400 });
    }

    const items: Omit<PedidoItem, "id" | "subtotal">[] = [];
    for (const [i, raw] of itemsRaw.entries()) {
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

    const condicion_venta: CondicionVenta = body.condicion_venta === "credito" ? "credito" : "contado";
    const CUOTAS_PERMITIDAS = new Set([2, 6, 10, 12, 15, 18]);
    const cantidad_cuotas =
      condicion_venta === "credito" && CUOTAS_PERMITIDAS.has(Number(body.cantidad_cuotas))
        ? Number(body.cantidad_cuotas)
        : null;
    const plazo_dias =
      cantidad_cuotas != null
        ? cantidad_cuotas * 30
        : condicion_venta === "credito" && Number.isFinite(Number(body.plazo_dias))
          ? Math.max(0, Math.floor(Number(body.plazo_dias)))
          : null;
    const credito_datos =
      condicion_venta === "credito" && body.credito_datos && typeof body.credito_datos === "object"
        ? (body.credito_datos as Record<string, unknown>)
        : null;

    // Entidad financiera: sólo se guarda para créditos. Hacemos snapshot del nombre.
    let entidad_financiera_id: string | null = null;
    let entidad_financiera_nombre: string | null = null;
    if (condicion_venta === "credito" && esUuid(body.entidad_financiera_id)) {
      entidad_financiera_id = String(body.entidad_financiera_id);
      try {
        const { data: ent } = await supabase
          .from("entidades_financieras")
          .select("id, nombre, activo")
          .eq("empresa_id", auth.empresa_id)
          .eq("id", entidad_financiera_id)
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
        entidad_financiera_nombre = typeof e.nombre === "string" ? e.nombre : null;
      } catch {
        /* snapshot opcional */
      }
    }

    const vendedor_usuario_id = esUuid(body.vendedor_usuario_id)
      ? String(body.vendedor_usuario_id)
      : null;

    const fecha =
      typeof body.fecha === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.fecha)
        ? body.fecha
        : new Date().toISOString().slice(0, 10);
    const fecha_estimada =
      typeof body.fecha_estimada === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.fecha_estimada)
        ? body.fecha_estimada
        : null;

    const numero = await siguienteNumero(supabase, auth.empresa_id);
    if (!numero) {
      return NextResponse.json(
        errorResponse("No se pudo asignar el número de pedido."),
        { status: 500 }
      );
    }
    const numeroInt = numero.n;
    const numeroDisplay = numero.display;

    const estadoInicial: EstadoPedido =
      body.estado === "confirmado" ? "confirmado" : "borrador";

    // cliente_nombre snapshot
    let clienteNombre: string | null = null;
    try {
      const { data: cli } = await supabase
        .from("clientes")
        .select("nombre, empresa, razon_social, nombre_contacto")
        .eq("empresa_id", auth.empresa_id)
        .eq("id", cliente_id)
        .maybeSingle();
      if (cli) {
        const c = cli as Record<string, unknown>;
        clienteNombre =
          (typeof c.empresa === "string" && c.empresa) ||
          (typeof c.razon_social === "string" && c.razon_social) ||
          (typeof c.nombre_contacto === "string" && c.nombre_contacto) ||
          (typeof c.nombre === "string" && c.nombre) ||
          null;
      }
    } catch {
      /* snapshot opcional */
    }

    const insertCab = {
      empresa_id: auth.empresa_id,
      numero: numeroInt,
      numero_pv: numeroDisplay,
      origen: "comercial",
      cliente_id,
      cliente_nombre: clienteNombre ?? "",
      vendedor_usuario_id,
      fecha,
      fecha_estimada,
      estado: estadoInicial,
      condicion_venta,
      plazo_dias,
      cantidad_cuotas,
      credito_datos,
      entidad_financiera_id,
      entidad_financiera_nombre,
      moneda: body.moneda === "USD" ? "USD" : "PYG",
      tipo_cambio: Number(body.tipo_cambio) > 0 ? Number(body.tipo_cambio) : 1,
      subtotal,
      descuento: Math.max(0, descuentoCab),
      total_estimado: total,
      observaciones:
        typeof body.observaciones === "string" && body.observaciones.trim()
          ? body.observaciones.trim()
          : null,
      created_by: auth.user?.id ?? null,
      usuario_nombre: auth.user?.email ?? null,
    };

    const { data: cab, error: errCab } = await supabase
      .from("pedidos_venta")
      .insert([insertCab])
      .select()
      .single();

    if (errCab) {
      console.error("[/api/pedidos POST] insert cab:", errCab.message);
      return NextResponse.json(errorResponse(errCab.message), { status: 400 });
    }

    const pedidoId = (cab as { id: string }).id;
    const itemsInsert = items.map((it, i) => ({
      empresa_id: auth.empresa_id,
      pedido_id: pedidoId,
      producto_id: it.producto_id,
      descripcion: it.descripcion,
      cantidad: it.cantidad,
      precio_unitario: it.precio_unitario,
      descuento: it.descuento,
      subtotal: itemsSubtotales[i],
      orden: it.orden,
    }));

    const { error: errItems } = await supabase.from("pedidos_venta_items").insert(itemsInsert);
    if (errItems) {
      // Rollback best-effort
      await supabase.from("pedidos_venta").delete().eq("id", pedidoId);
      console.error("[/api/pedidos POST] insert items:", errItems.message);
      return NextResponse.json(errorResponse(errItems.message), { status: 400 });
    }

    const cabOut = pedidoConNumeroDisplay(cab as Record<string, unknown>);
    return NextResponse.json(successResponse({ pedido: cabOut }));
  } catch (err) {
    console.error("[/api/pedidos POST]", err instanceof Error ? err.message : err);
    return NextResponse.json(errorResponse("No se pudo guardar el pedido."), { status: 500 });
  }
}
