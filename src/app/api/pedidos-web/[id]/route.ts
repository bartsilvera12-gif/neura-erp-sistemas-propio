import { NextRequest, NextResponse } from "next/server";
import { Pool } from "pg";
import { getAuthWithRol } from "@/lib/middleware/auth";
import { asignarVendedorQueCierra, registrarCierreWeb } from "@/lib/neura-market/ventas-comision";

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

// Detalle: cabecera + items
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuthWithRol(req);
  if (!auth) return NextResponse.json({ success: false, error: "No autenticado" }, { status: 401 });
  if (auth.empresa_id !== EMPRESA_NEURA) {
    return NextResponse.json({ success: false, error: "Modulo solo disponible para Neura" }, { status: 403 });
  }
  const { id } = await params;
  const pool = getPool();
  const { rows: cab } = await pool.query(
    `SELECT * FROM neura_market.nm_pedidos WHERE id = $1`, [id]
  );
  if (cab.length === 0) return NextResponse.json({ success: false, error: "Pedido no encontrado" }, { status: 404 });
  const { rows: items } = await pool.query(
    `SELECT id, producto, nombre, marca, variante, precio, cantidad
       FROM neura_market.nm_pedido_items
      WHERE pedido = $1 ORDER BY id`, [id]
  );
  return NextResponse.json({ success: true, data: { pedido: cab[0], items } });
}

const ESTADOS_PERMITIDOS = [
  "Pendiente de confirmación",
  "Confirmado",
  "Pagado",
  "Preparando",
  "Despachado",
  "Entregado",
  "Cancelado",
];

// Cambiar estado del pedido
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuthWithRol(req);
  if (!auth) return NextResponse.json({ success: false, error: "No autenticado" }, { status: 401 });
  if (auth.empresa_id !== EMPRESA_NEURA) {
    return NextResponse.json({ success: false, error: "Modulo solo disponible para Neura" }, { status: 403 });
  }
  const { id } = await params;
  const body = await req.json().catch(() => ({})) as { estado?: string; obs?: string; vendedor_usuario_id?: string | null };
  const pool = getPool();

  const updates: string[] = [];
  const values: unknown[] = [];
  if (body.estado) {
    if (!ESTADOS_PERMITIDOS.includes(body.estado)) {
      return NextResponse.json({ success: false, error: "Estado no permitido" }, { status: 400 });
    }
    values.push(body.estado);
    updates.push(`estado = $${values.length}`);
  }
  if (typeof body.obs === "string") {
    values.push(body.obs);
    updates.push(`obs = $${values.length}`);
  }
  // Vendedor que atendió el pedido (comisión Neura Market). null = sin vendedor.
  if (body.vendedor_usuario_id !== undefined) {
    const vid = body.vendedor_usuario_id ? String(body.vendedor_usuario_id) : null;
    if (vid) {
      const { rowCount } = await pool.query(
        `SELECT 1 FROM neura.usuarios WHERE id = $1::uuid AND empresa_id = $2::uuid`,
        [vid, EMPRESA_NEURA]
      ).catch(() => ({ rowCount: 0 }));
      if (!rowCount) {
        return NextResponse.json({ success: false, error: "Vendedor no válido" }, { status: 400 });
      }
    }
    values.push(vid);
    updates.push(`vendedor_usuario_id = $${values.length}`);
  }
  if (updates.length === 0) {
    return NextResponse.json({ success: false, error: "Nada para actualizar" }, { status: 400 });
  }
  values.push(id);
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const { rows: antes } = await c.query(`SELECT estado FROM neura_market.nm_pedidos WHERE id = $1 FOR UPDATE`, [id]);
    if (!antes[0]) {
      await c.query("ROLLBACK");
      return NextResponse.json({ success: false, error: "Pedido no encontrado" }, { status: 404 });
    }
    await c.query(`UPDATE neura_market.nm_pedidos SET ${updates.join(", ")} WHERE id = $${values.length}`, values);
    if (body.estado) {
      // Pagado o entregado: la venta entra sola a Comisiones (3% del vendedor).
      await registrarCierreWeb(c, id, body.estado, auth.nombre ?? null);
      if (body.estado === "Pagado" || body.estado === "Entregado") {
        await asignarVendedorQueCierra(c, { nmPedidoId: id, usuarioId: auth.usuarioCatalogId ?? null, empresaId: EMPRESA_NEURA });
      }
    }
    await c.query("COMMIT");
  } catch (e) {
    await c.query("ROLLBACK").catch(() => {});
    console.error("[PATCH /pedidos-web]", e);
    return NextResponse.json({ success: false, error: "No se pudo actualizar el pedido" }, { status: 500 });
  } finally {
    c.release();
  }
  return NextResponse.json({ success: true });
}
