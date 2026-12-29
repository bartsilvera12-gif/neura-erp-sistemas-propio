/**
 * El cliente de un pedido o presupuesto tiene que llegar a la caja para poder facturarle.
 *
 * Regla (Alan, 29-dic-2026): los datos del cliente van siempre a la caja; se factura siempre que
 * el cliente tenga RUC.
 *
 * - Si la venta ya tiene un cliente de la lista y se cargó una cédula o RUC que la ficha no
 *   tenía, se completa la ficha (nunca se pisa un dato existente).
 * - Si el cliente se cargó a mano (nombre, teléfono, cédula/RUC), se busca en Clientes por
 *   documento, o por teléfono + mismo nombre; si no existe, se crea. La venta queda ligada.
 */
import type { Pool } from "pg";
import { esUuid } from "@/lib/erp2/server";
import { crearCliente } from "@/lib/erp2/clientes";

const FORMA_RUC = /^\d{3,8}-\d$/;

export async function asegurarClienteDeVenta(pool: Pool, empresaId: string, tabla: "pedidos_venta" | "presupuestos_venta", id: string): Promise<void> {
  if (!esUuid(id)) return;
  const { rows } = await pool.query(
    `SELECT cliente_id, cliente_nombre, cliente_telefono, cliente_documento FROM neura.${tabla} WHERE id = $1::uuid AND empresa_id = $2::uuid`,
    [id, empresaId]
  );
  const v = rows[0];
  if (!v) return;
  const doc = String(v.cliente_documento ?? "").replace(/[\s.]/g, "").slice(0, 30);
  const esRuc = FORMA_RUC.test(doc);

  if (v.cliente_id) {
    if (!doc) return;
    if (esRuc) {
      await pool.query(
        `UPDATE neura.clientes SET ruc_factura = $3, ruc = COALESCE(NULLIF(ruc, ''), $3),
                razon_social = COALESCE(NULLIF(razon_social, ''), NULLIF(empresa, ''), nombre), updated_at = now()
          WHERE id = $1::uuid AND empresa_id = $2::uuid AND deleted_at IS NULL
            AND COALESCE(NULLIF(ruc_factura, ''), NULLIF(ruc, '')) IS NULL`,
        [v.cliente_id, empresaId, doc]
      );
    } else {
      await pool.query(
        `UPDATE neura.clientes SET documento = $3, updated_at = now()
          WHERE id = $1::uuid AND empresa_id = $2::uuid AND deleted_at IS NULL AND NULLIF(documento, '') IS NULL`,
        [v.cliente_id, empresaId, doc]
      );
    }
    return;
  }

  const nombre = String(v.cliente_nombre ?? "").trim();
  if (!nombre) return;
  const tel = String(v.cliente_telefono ?? "").replace(/\D/g, "");
  let clienteId: string | null = null;
  if (doc) {
    const r = await pool.query(
      `SELECT id FROM neura.clientes WHERE empresa_id = $1::uuid AND deleted_at IS NULL AND (ruc_factura = $2 OR ruc = $2 OR documento = $2) ORDER BY created_at LIMIT 1`,
      [empresaId, doc]
    );
    clienteId = r.rows[0]?.id ?? null;
  }
  if (!clienteId && tel.length >= 6) {
    const r = await pool.query(
      `SELECT id FROM neura.clientes
        WHERE empresa_id = $1::uuid AND deleted_at IS NULL
          AND right(regexp_replace(COALESCE(telefono, ''), '\\D', '', 'g'), 8) = right($2, 8)
          AND lower(trim($3)) IN (lower(trim(COALESCE(nombre, ''))), lower(trim(COALESCE(razon_social, ''))), lower(trim(COALESCE(nombre_contacto, ''))))
        ORDER BY created_at LIMIT 1`,
      [empresaId, tel, nombre]
    );
    clienteId = r.rows[0]?.id ?? null;
  }
  if (!clienteId) {
    const nuevo = await crearCliente(pool, empresaId, null, { nombre, documento: doc || undefined, telefono: v.cliente_telefono, tipo_cliente: "persona" });
    clienteId = nuevo.id as string;
  }
  await pool.query(`UPDATE neura.${tabla} SET cliente_id = $3::uuid, updated_at = now() WHERE id = $1::uuid AND empresa_id = $2::uuid AND cliente_id IS NULL`, [id, empresaId, clienteId]);
}
