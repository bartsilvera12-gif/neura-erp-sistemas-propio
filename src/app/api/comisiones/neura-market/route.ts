import { NextResponse } from "next/server";
import { requireComisionesModuleAccess } from "@/lib/comisiones/comisiones-auth";
import { esRolAdminEmpresaOGlobal } from "@/lib/auth/rol-empresa";
import { errorResponse, successResponse } from "@/lib/api/response";
import { COMISION_VENDEDOR_FASTRAX } from "@/lib/fastrax/precio";
import { EMPRESA_NEURA, poolNeuraMarket } from "@/lib/neura-market/db";

const NO_STORE = { "Cache-Control": "no-store" };

export type VentaMarketComision = {
  origen: "web" | "erp";
  ref_id: string;
  codigo: string;
  fecha: string;
  cliente: string | null;
  base: number;
  comision: number;
};
export type VendedorMarketComision = {
  vendedor_id: string | null;
  vendedor_nombre: string;
  base: number;
  comision: number;
  ventas: VentaMarketComision[];
};
export type NeuraMarketComisionesPayload = {
  disponible: boolean;
  mes: string;
  porcentaje: number;
  total_base: number;
  total_comision: number;
  por_vendedor: VendedorMarketComision[];
};

/**
 * Comisión de vendedores por productos de Fastrax (Neura Market).
 *
 * Cuenta las ventas cerradas del mes:
 *   - Pedidos web (neura_market.nm_pedidos) en "Entregado" — o cuyo pedido de venta
 *     del ERP quedó "entregado" — con el vendedor asignado en Pedidos web.
 *   - Pedidos de venta cargados en el ERP (origen erp) ya "facturado", con su vendedor.
 * Base = subtotal de los productos de Fastrax (sin envío). Comisión = 3% de la base;
 * sale del 20% de margen, no se suma al precio.
 * Producto de Fastrax = SKU numérico (API) o FTX-… (catálogo anterior).
 */
export async function GET(request: Request) {
  const auth = await requireComisionesModuleAccess(request);
  if (!auth.ok) {
    return NextResponse.json(errorResponse(auth.message), { status: auth.status, headers: NO_STORE });
  }
  const url = new URL(request.url);
  const mesParam = url.searchParams.get("mes") ?? "";
  const ahora = new Date().toLocaleDateString("en-CA", { timeZone: "America/Asuncion" }).slice(0, 7);
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(mesParam) ? mesParam : ahora;
  const vacio: NeuraMarketComisionesPayload = {
    disponible: auth.empresaId === EMPRESA_NEURA,
    mes,
    porcentaje: COMISION_VENDEDOR_FASTRAX,
    total_base: 0,
    total_comision: 0,
    por_vendedor: [],
  };
  if (auth.empresaId !== EMPRESA_NEURA) {
    return NextResponse.json(successResponse(vacio), { headers: NO_STORE });
  }

  const [yy, mm] = mes.split("-").map((x) => parseInt(x, 10));
  const sig = mm === 12 ? `${yy + 1}-01` : `${yy}-${String(mm + 1).padStart(2, "0")}`;
  const soloVendedor = esRolAdminEmpresaOGlobal(auth.rol) ? null : auth.usuarioCatalogId;

  try {
    const { rows } = await poolNeuraMarket().query(
      `WITH web AS (
         SELECT 'web'::text AS origen, p.id::text AS ref_id, p.codigo, p.creado AS fecha,
                NULLIF(trim(concat_ws(' ', p.cliente->>'nombre', p.cliente->>'apellido')), '') AS cliente,
                p.vendedor_usuario_id AS vendedor,
                COALESCE(sum(i.precio::numeric * i.cantidad)
                  FILTER (WHERE pr.sku ~ '^[0-9]+$' OR pr.sku LIKE 'FTX-%'), 0) AS base
           FROM neura_market.nm_pedidos p
           JOIN neura_market.nm_pedido_items i ON i.pedido = p.id
           LEFT JOIN neura.productos pr ON pr.id::text = i.producto AND pr.empresa_id = $1::uuid
          WHERE (p.estado = 'Entregado'
                 OR EXISTS (SELECT 1 FROM neura.pedidos_venta pv
                             WHERE pv.nm_pedido_id = p.id AND pv.estado = 'entregado'))
            AND (p.creado AT TIME ZONE 'America/Asuncion') >= $2::date
            AND (p.creado AT TIME ZONE 'America/Asuncion') <  $3::date
          GROUP BY p.id
       ), erp AS (
         SELECT 'erp'::text, pv.id::text, COALESCE(pv.numero_pv, pv.numero::text),
                COALESCE(pv.fecha::timestamptz, pv.created_at),
                pv.cliente_nombre, pv.vendedor_usuario_id,
                COALESCE(sum(it.subtotal) FILTER (WHERE pr.sku ~ '^[0-9]+$' OR pr.sku LIKE 'FTX-%'), 0)
           FROM neura.pedidos_venta pv
           JOIN neura.pedidos_venta_items it ON it.pedido_id = pv.id
           LEFT JOIN neura.productos pr ON pr.id = it.producto_id
          WHERE pv.empresa_id = $1::uuid AND pv.origen = 'erp' AND pv.estado = 'facturado'
            AND COALESCE(pv.fecha, (pv.created_at AT TIME ZONE 'America/Asuncion')::date) >= $2::date
            AND COALESCE(pv.fecha, (pv.created_at AT TIME ZONE 'America/Asuncion')::date) <  $3::date
          GROUP BY pv.id
       )
       SELECT v.*, u.nombre AS vendedor_nombre
         FROM (SELECT * FROM web UNION ALL SELECT * FROM erp) v
         LEFT JOIN neura.usuarios u ON u.id = v.vendedor
        WHERE v.base > 0 AND ($4::uuid IS NULL OR v.vendedor = $4::uuid)
        ORDER BY v.fecha`,
      [EMPRESA_NEURA, `${mes}-01`, `${sig}-01`, soloVendedor]
    );

    const pct = COMISION_VENDEDOR_FASTRAX;
    const porVendedor = new Map<string, VendedorMarketComision>();
    for (const r of rows as Record<string, unknown>[]) {
      const vid = r.vendedor == null ? null : String(r.vendedor);
      const key = vid ?? "_sin";
      const v = porVendedor.get(key) ?? {
        vendedor_id: vid,
        vendedor_nombre: vid ? String(r.vendedor_nombre ?? "Sin nombre") : "Sin vendedor asignado",
        base: 0,
        comision: 0,
        ventas: [],
      };
      const base = Number(r.base) || 0;
      const comision = vid ? Math.round(base * pct) : 0;
      v.ventas.push({
        origen: r.origen === "erp" ? "erp" : "web",
        ref_id: String(r.ref_id),
        codigo: String(r.codigo ?? ""),
        fecha: new Date(String(r.fecha)).toISOString(),
        cliente: r.cliente == null ? null : String(r.cliente),
        base,
        comision,
      });
      v.base += base;
      v.comision += comision;
      porVendedor.set(key, v);
    }
    const lista = [...porVendedor.values()].sort(
      (a, b) => Number(a.vendedor_id == null) - Number(b.vendedor_id == null) || b.comision - a.comision
    );
    const payload: NeuraMarketComisionesPayload = {
      ...vacio,
      total_base: lista.reduce((s, v) => s + v.base, 0),
      total_comision: lista.reduce((s, v) => s + v.comision, 0),
      por_vendedor: lista,
    };
    return NextResponse.json(successResponse(payload), { headers: NO_STORE });
  } catch (e) {
    console.error("[comisiones/neura-market]", e);
    return NextResponse.json(errorResponse("No se pudo calcular la comisión de Neura Market."), {
      status: 500,
      headers: NO_STORE,
    });
  }
}
