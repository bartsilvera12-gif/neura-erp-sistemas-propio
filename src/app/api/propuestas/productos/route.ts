import { NextResponse } from "next/server";
import { getChatServiceClientForEmpresa } from "@/app/api/chat/_chat-service-client";
import { errorResponse, successResponse } from "@/lib/api/response";
import { requirePropuestasAcceso, texto, UUID } from "@/lib/propuestas/auth";

const CAMPOS = "id, nombre, sku, precio_venta, stock_actual, unidad_medida, foto_portada_url";

/**
 * GET /api/propuestas/productos?q=texto → productos del inventario para sumar a una propuesta
 * (hardware), con su precio y stock. ?ids=a,b → el stock actual de los que ya están en una.
 * Solo lee: armar una propuesta no reserva ni descuenta stock.
 */
export async function GET(request: Request) {
  const auth = await requirePropuestasAcceso(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  const url = new URL(request.url);
  const sb = await getChatServiceClientForEmpresa(auth.empresaId);

  const ids = (url.searchParams.get("ids") ?? "").split(",").filter((x) => UUID.test(x)).slice(0, 100);
  if (ids.length) {
    const { data, error } = await sb.from("productos").select(CAMPOS).eq("empresa_id", auth.empresaId).in("id", ids);
    if (error) return NextResponse.json(errorResponse(error.message), { status: 400 });
    return NextResponse.json(successResponse(data ?? []));
  }

  // Sin comas ni paréntesis: rompen el filtro `or` de PostgREST.
  const q = texto(url.searchParams.get("q"), 80).replace(/[,()*%]/g, " ").trim();
  let consulta = sb.from("productos").select(CAMPOS).eq("empresa_id", auth.empresaId).eq("activo", true);
  if (q) {
    for (const palabra of q.split(/\s+/).slice(0, 5)) {
      consulta = consulta.or(`nombre.ilike.*${palabra}*,sku.ilike.*${palabra}*`);
    }
  }
  const { data, error } = await consulta.order("stock_actual", { ascending: false }).order("nombre").limit(30);
  if (error) return NextResponse.json(errorResponse(error.message), { status: 400 });
  return NextResponse.json(successResponse(data ?? []));
}
