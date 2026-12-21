import { NextRequest, NextResponse } from "next/server";
import { Pool } from "pg";
import { getAuthWithRol } from "@/lib/middleware/auth";

const EMPRESA_NEURA = "9fd29108-4b0f-4faf-9eee-c509f6227d47";

let _pool: Pool | null = null;
function getPool(): Pool {
  if (!_pool) {
    const url = process.env.SUPABASE_DB_URL?.trim();
    if (!url) throw new Error("SUPABASE_DB_URL no configurado");
    _pool = new Pool({ connectionString: url, max: 3, ssl: { rejectUnauthorized: false } });
  }
  return _pool;
}

export async function GET(req: NextRequest) {
  const auth = await getAuthWithRol(req);
  if (!auth) return NextResponse.json({ success: false, error: "No autenticado" }, { status: 401 });
  if (auth.empresa_id !== EMPRESA_NEURA) {
    return NextResponse.json({ success: false, error: "Modulo solo disponible para Neura" }, { status: 403 });
  }

  const sp = req.nextUrl.searchParams;
  const estado = sp.get("estado") ?? "";
  const desde = sp.get("desde") ?? "";
  const hasta = sp.get("hasta") ?? "";
  const q = (sp.get("q") ?? "").trim().toLowerCase();

  const pool = getPool();
  const where: string[] = [];
  const params: unknown[] = [];
  if (estado) { params.push(estado); where.push(`p.estado = $${params.length}`); }
  if (desde)  { params.push(desde);  where.push(`p.creado::date >= $${params.length}`); }
  if (hasta)  { params.push(hasta);  where.push(`p.creado::date <= $${params.length}`); }
  if (q) {
    params.push(`%${q}%`);
    where.push(`(lower(p.codigo) like $${params.length}
              OR lower(coalesce(p.cliente->>'nombre','')) like $${params.length}
              OR lower(coalesce(p.cliente->>'wa','')) like $${params.length}
              OR lower(coalesce(p.ciudad,'')) like $${params.length}
              OR lower(coalesce(p.zona,'')) like $${params.length})`);
  }
  const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";

  const { rows } = await pool.query(
    `SELECT p.id,
            p.codigo,
            p.estado,
            p.total,
            p.modo,
            p.ciudad,
            p.zona,
            p.dir,
            p.obs,
            p.pago,
            p.cliente,
            p.creado,
            p.vendedor_usuario_id,
            vu.nombre AS vendedor_nombre,
            (SELECT count(*)::int FROM neura_market.nm_pedido_items i WHERE i.pedido = p.id) AS items_count,
            (SELECT sum(cantidad)::int FROM neura_market.nm_pedido_items i WHERE i.pedido = p.id) AS unidades_total,
            f.fastrax_pedido_id,
            f.estado AS fastrax_estado,
            f.sit_fastrax,
            f.ultimo_error AS fastrax_error
       FROM neura_market.nm_pedidos p
       LEFT JOIN neura_market.nm_pedidos_fastrax f ON f.nm_pedido_id = p.id
       LEFT JOIN neura.usuarios vu ON vu.id = p.vendedor_usuario_id
       ${whereSql}
      ORDER BY p.creado DESC
      LIMIT 500`,
    params
  );
  return NextResponse.json({ success: true, data: { pedidos: rows } });
}
