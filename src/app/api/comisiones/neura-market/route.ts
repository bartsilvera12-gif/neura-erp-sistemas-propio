import { NextResponse } from "next/server";
import { requireComisionesModuleAccess } from "@/lib/comisiones/comisiones-auth";
import { esRolAdminEmpresaOGlobal } from "@/lib/auth/rol-empresa";
import { errorResponse, successResponse } from "@/lib/api/response";
import { COMISION_VENDEDOR_FASTRAX } from "@/lib/fastrax/precio";
import { EMPRESA_NEURA, poolNeuraMarket } from "@/lib/neura-market/db";
import { SQL_VENTAS_COMISION } from "@/lib/neura-market/ventas-comision";

const NO_STORE = { "Cache-Control": "no-store" };

export type VentaMarketComision = {
  origen: "web" | "erp" | "caja";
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
 * Cuenta las ventas que se cerraron (entregadas o facturadas) o que el cliente pagó en el
 * mes, de la web y del ERP. Las reglas están en `lib/neura-market/ventas-comision`.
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
      SQL_VENTAS_COMISION,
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
        origen: r.origen === "erp" ? "erp" : r.origen === "caja" ? "caja" : "web",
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
