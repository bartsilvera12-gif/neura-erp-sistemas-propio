import "server-only";
import type { Pool } from "pg";
import { ErrorV2, esUuid } from "@/lib/erp2/server";
import { destinatariosDirectorioGasto } from "@/lib/gastos/solicitud-gasto-notificar";
import { getChatServiceClientForEmpresa } from "@/app/api/chat/_chat-service-client";

/**
 * Compras nacidas de una venta cobrada en caja: aprobación en dos pasos, igual que Gastos.
 *   1) Visto bueno del encargado de compras (Guillermo) en Compras → Solicitudes.
 *   2) Aprobación final de Directorio (aviso emergente con Aprobar / Rechazar, campanita o la
 *      misma pantalla). Recién ahí la orden pasa a "Por pagar".
 *
 * Sin columnas nuevas: mientras la orden sigue 'solicitada', `aprobada_by` / `aprobada_at`
 * guardan el VISTO BUENO (quién y cuándo). Al aprobar Directorio pasa a 'aprobada' y esos
 * campos quedan con quien dio la aprobación final.
 */
const gs = (v: unknown) => `Gs. ${Math.round(Number(v) || 0).toLocaleString("es-PY")}`;

/** Directorio es el mismo de Gastos (Bartolomé, Iván Guillén, Alan; o GASTOS_DIRECTORIO_IDS). */
export async function esDirectorioCompra(empresaId: string, usuarioId: string | null): Promise<boolean> {
  if (!usuarioId) return false;
  return (await destinatariosDirectorioGasto(empresaId)).includes(usuarioId);
}

export type CompraDirectorio = {
  id: string; numero: string; proveedor_nombre: string | null; total: number; detalle: string | null;
  items: number; primer_producto: string | null; solicitado_por: string | null; visto_bueno_por: string | null;
};

/** Compras de ventas con el visto bueno dado, esperando la decisión de Directorio. */
export async function listarComprasDirectorio(pool: Pool, empresaId: string): Promise<CompraDirectorio[]> {
  const { rows } = await pool.query(
    `SELECT o.id, o.numero, o.proveedor_nombre, o.total_estimado::float AS total, o.observaciones AS detalle,
            (SELECT count(*)::int FROM neura.orden_compra_items i WHERE i.orden_id = o.id) AS items,
            (SELECT i.producto_nombre FROM neura.orden_compra_items i WHERE i.orden_id = o.id ORDER BY i.orden_linea NULLS LAST LIMIT 1) AS primer_producto,
            s.nombre AS solicitado_por, v.nombre AS visto_bueno_por
       FROM neura.ordenes_compra o
       LEFT JOIN neura.usuarios s ON s.id = o.solicitada_by
       LEFT JOIN neura.usuarios v ON v.id = o.aprobada_by
      WHERE o.empresa_id = $1::uuid AND o.estado = 'solicitada' AND o.venta_id IS NOT NULL AND o.aprobada_at IS NOT NULL
      ORDER BY o.aprobada_at LIMIT 30`,
    [empresaId]
  );
  return rows as CompraDirectorio[];
}

/** Estado de aprobación de una orden (para decidir qué hace "Aprobar"). */
export async function etapaCompra(pool: Pool, empresaId: string, id: string) {
  if (!esUuid(id)) throw new ErrorV2("Solicitud no encontrada", 404);
  const { rows } = await pool.query<{ estado: string; de_venta: boolean; con_visto_bueno: boolean }>(
    `SELECT estado, (venta_id IS NOT NULL) AS de_venta, (aprobada_at IS NOT NULL) AS con_visto_bueno
       FROM neura.ordenes_compra WHERE id = $1::uuid AND empresa_id = $2::uuid`,
    [id, empresaId]
  );
  if (!rows[0]) throw new ErrorV2("Solicitud no encontrada", 404);
  return rows[0];
}

/** Decisión final de Directorio sobre una compra de venta (con o sin visto bueno previo). */
export async function resolverCompraDirectorio(
  pool: Pool,
  q: { empresaId: string; usuarioId: string },
  id: string,
  accion: "aprobar" | "rechazar",
  motivo: string
) {
  if (!esUuid(id)) throw new ErrorV2("Compra no encontrada", 404);
  const m = (motivo ?? "").trim();
  if (accion === "rechazar" && m.length < 3) throw new ErrorV2("Indicá el motivo del rechazo.");
  const { rows } = await pool.query<{ id: string }>(
    accion === "aprobar"
      ? `UPDATE neura.ordenes_compra SET estado = 'aprobada', aprobada_by = $3::uuid, aprobada_at = now(), updated_at = now()
          WHERE id = $1::uuid AND empresa_id = $2::uuid AND estado = 'solicitada' RETURNING id`
      : `UPDATE neura.ordenes_compra SET estado = 'rechazada', rechazada_by = $3::uuid, rechazada_at = now(), motivo_rechazo = $4, updated_at = now()
          WHERE id = $1::uuid AND empresa_id = $2::uuid AND estado = 'solicitada' RETURNING id`,
    accion === "aprobar" ? [id, q.empresaId, q.usuarioId] : [id, q.empresaId, q.usuarioId, m.slice(0, 500)]
  );
  if (!rows[0]) throw new ErrorV2("Esta compra ya fue aprobada o rechazada.", 409);
  return { id, estado: accion === "aprobar" ? ("aprobada" as const) : ("rechazada" as const) };
}

/** Aviso (campanita con sonido) a Directorio: la compra tiene el visto bueno y espera su aprobación. */
export async function notificarDirectorioCompra(pool: Pool, empresaId: string, ordenId: string, actorId: string | null): Promise<void> {
  try {
    const { rows } = await pool.query<{ numero: string; proveedor_nombre: string | null; total: number; observaciones: string | null; vb: string | null }>(
      `SELECT o.numero, o.proveedor_nombre, o.total_estimado::float AS total, o.observaciones, v.nombre AS vb
         FROM neura.ordenes_compra o LEFT JOIN neura.usuarios v ON v.id = o.aprobada_by
        WHERE o.id = $1::uuid AND o.empresa_id = $2::uuid`,
      [ordenId, empresaId]
    );
    const o = rows[0];
    if (!o) return;
    const dest = (await destinatariosDirectorioGasto(empresaId)).filter((u) => u && u !== actorId);
    if (!dest.length) return;
    const cuerpo = `${o.numero} · ${[o.proveedor_nombre, gs(o.total)].filter(Boolean).join(" · ")}${o.observaciones ? ` · ${o.observaciones}` : ""}${o.vb ? ` — visto bueno de ${o.vb}` : ""}.`.slice(0, 900);
    const sb = await getChatServiceClientForEmpresa(empresaId);
    await sb.from("usuario_notificaciones").insert(dest.map((uid) => ({
      empresa_id: empresaId, usuario_id: uid, tipo: "compra_solicitud", titulo: "Compra por aprobar (Directorio)", cuerpo,
      actor_id: actorId, metadata: { orden_id: ordenId, bandeja: "solicitudes", etapa: "directorio" },
    })));
  } catch (e) {
    console.warn("[notificarDirectorioCompra]", e instanceof Error ? e.message : e);
  }
}
