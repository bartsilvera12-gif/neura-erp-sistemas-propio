/**
 * Deliverys: configuración (regla del mismo día), zonas, repartidores propios y
 * entregas (hoja de ruta). Todo en `neura`.
 */
import type { Pool, PoolClient } from "pg";
import { ErrorV2, enTransaccion, esUuid } from "@/lib/erp2/server";
import { createServiceRoleClient } from "@/lib/supabase/service-admin";
import { cambiarEstadoEnTx, configDelivery, etiquetaWeb, reflejarEnWeb, type Quien } from "@/lib/pedidos/server/pedidos-pg";

export type EstadoEntrega = "pendiente" | "asignado" | "en_camino" | "entregado" | "no_entregado";

const esFecha = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const txt = (v: unknown, max: number) => {
  const s = v === null || v === undefined ? "" : String(v).trim().slice(0, max);
  return s || null;
};

// ---------------------------------------------------------------- config
export { configDelivery };

export async function guardarConfig(pool: Pool, empresaId: string, b: Record<string, unknown>) {
  const actual = await configDelivery(pool, empresaId);
  const hora = typeof b.hora_corte === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(b.hora_corte) ? b.hora_corte : actual.hora_corte;
  const dias = Array.isArray(b.dias_habiles)
    ? [...new Set((b.dias_habiles as unknown[]).map(Number).filter((d) => Number.isInteger(d) && d >= 1 && d <= 7))].sort()
    : actual.dias_habiles;
  if (dias.length === 0) throw new ErrorV2("Elegí al menos un día hábil");
  const regla = b.regla_activa === undefined ? actual.regla_activa : b.regla_activa === true;
  const sabadoChicos = b.sabado_solo_chicos === undefined ? actual.sabado_solo_chicos : b.sabado_solo_chicos === true;
  const sabadoHasta = typeof b.sabado_hasta === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(b.sabado_hasta) ? b.sabado_hasta : actual.sabado_hasta;
  await pool.query(
    `INSERT INTO neura.delivery_config (empresa_id, regla_activa, hora_corte, dias_habiles, sabado_solo_chicos, sabado_hasta)
     VALUES ($1::uuid, $2, $3::time, $4::int[], $5, $6::time)
     ON CONFLICT (empresa_id) DO UPDATE SET regla_activa = EXCLUDED.regla_activa, hora_corte = EXCLUDED.hora_corte,
       dias_habiles = EXCLUDED.dias_habiles, sabado_solo_chicos = EXCLUDED.sabado_solo_chicos,
       sabado_hasta = EXCLUDED.sabado_hasta, updated_at = now()`,
    [empresaId, regla, hora, dias, sabadoChicos, sabadoHasta]
  );
  return configDelivery(pool, empresaId);
}

// ---------------------------------------------------------------- zonas
export async function listarZonas(pool: Pool, empresaId: string, soloActivas = false) {
  const { rows } = await pool.query(
    `SELECT id, nombre, costo::float AS costo, activa, orden FROM neura.delivery_zonas
      WHERE empresa_id = $1::uuid ${soloActivas ? "AND activa" : ""} ORDER BY orden, lower(nombre)`,
    [empresaId]
  );
  return rows;
}

export async function guardarZona(pool: Pool, empresaId: string, b: Record<string, unknown>) {
  const nombre = txt(b.nombre, 80);
  if (!nombre) throw new ErrorV2("Poné el nombre de la zona");
  const costo = Number(b.costo ?? 0);
  if (!Number.isFinite(costo) || costo < 0) throw new ErrorV2("Costo inválido");
  const orden = Number.isInteger(Number(b.orden)) ? Number(b.orden) : 0;
  const activa = b.activa === undefined ? true : b.activa === true;
  if (esUuid(b.id)) {
    const { rowCount } = await pool.query(
      `UPDATE neura.delivery_zonas SET nombre = $3, costo = $4, activa = $5, orden = $6, updated_at = now()
        WHERE id = $1::uuid AND empresa_id = $2::uuid`,
      [b.id, empresaId, nombre, costo, activa, orden]
    );
    if (!rowCount) throw new ErrorV2("Zona no encontrada", 404);
    return { id: b.id };
  }
  const { rows } = await pool.query(
    `INSERT INTO neura.delivery_zonas (empresa_id, nombre, costo, activa, orden) VALUES ($1::uuid, $2, $3, $4, $5) RETURNING id`,
    [empresaId, nombre, costo, activa, orden]
  );
  return { id: rows[0].id };
}

export async function borrarZona(pool: Pool, empresaId: string, id: string) {
  if (!esUuid(id)) throw new ErrorV2("Zona no encontrada", 404);
  // Si ya la usó algún pedido, se desactiva en vez de borrar (el pedido guarda su nombre igual).
  const { rows } = await pool.query(`SELECT 1 FROM neura.pedidos_venta WHERE zona_id = $1::uuid LIMIT 1`, [id]);
  if (rows[0]) {
    await pool.query(`UPDATE neura.delivery_zonas SET activa = false, updated_at = now() WHERE id = $1::uuid AND empresa_id = $2::uuid`, [id, empresaId]);
    return { desactivada: true };
  }
  await pool.query(`DELETE FROM neura.delivery_zonas WHERE id = $1::uuid AND empresa_id = $2::uuid`, [id, empresaId]);
  return { borrada: true };
}

// ---------------------------------------------------------------- repartidores
export async function listarRepartidores(pool: Pool, empresaId: string) {
  const { rows } = await pool.query(
    `SELECT id, usuario_id, nombre, telefono, activo FROM neura.delivery_repartidores
      WHERE empresa_id = $1::uuid ORDER BY activo DESC, lower(nombre)`,
    [empresaId]
  );
  return rows;
}

/** Usuarios de la empresa (catálogo) para elegir quién reparte. */
export async function usuariosEmpresa(empresaId: string) {
  const { data, error } = await createServiceRoleClient()
    .from("usuarios")
    .select("id, nombre, email, estado")
    .eq("empresa_id", empresaId);
  if (error) throw new ErrorV2("No se pudieron leer los usuarios");
  return ((data ?? []) as { id: string; nombre: string | null; email: string | null; estado: string | null }[])
    .filter((u) => u.estado !== "inactivo")
    .map((u) => ({ id: u.id, nombre: u.nombre || u.email || "Usuario", email: u.email }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre));
}

export async function guardarRepartidor(pool: Pool, empresaId: string, b: Record<string, unknown>) {
  if (!esUuid(b.usuario_id)) throw new ErrorV2("Elegí el usuario que reparte");
  const usuarios = await usuariosEmpresa(empresaId);
  const u = usuarios.find((x) => x.id === b.usuario_id);
  if (!u) throw new ErrorV2("Ese usuario no es de la empresa");
  const nombre = txt(b.nombre, 80) ?? u.nombre;
  const telefono = txt(b.telefono, 30);
  const activo = b.activo === undefined ? true : b.activo === true;
  const { rows } = await pool.query(
    `INSERT INTO neura.delivery_repartidores (empresa_id, usuario_id, nombre, telefono, activo)
     VALUES ($1::uuid, $2::uuid, $3, $4, $5)
     ON CONFLICT (empresa_id, usuario_id) DO UPDATE SET nombre = EXCLUDED.nombre, telefono = EXCLUDED.telefono,
       activo = EXCLUDED.activo, updated_at = now()
     RETURNING id`,
    [empresaId, u.id, nombre, telefono, activo]
  );
  return { id: rows[0].id };
}

export async function borrarRepartidor(pool: Pool, empresaId: string, id: string) {
  if (!esUuid(id)) throw new ErrorV2("Repartidor no encontrado", 404);
  await pool.query(`UPDATE neura.delivery_repartidores SET activo = false, updated_at = now() WHERE id = $1::uuid AND empresa_id = $2::uuid`, [id, empresaId]);
  return { ok: true };
}

// ---------------------------------------------------------------- entregas
const ENTREGA_COLS = `e.id, e.pedido_id, e.estado, to_char(e.fecha, 'YYYY-MM-DD') AS fecha, e.repartidor_usuario_id, e.repartidor_nombre,
  e.orden_ruta, e.intentos, e.motivo_no_entrega, e.cobrado_monto::float AS cobrado_monto, e.cobrado_metodo, e.entregado_at,
  p.numero, p.codigo_web, p.origen, p.estado AS pedido_estado, p.cliente_nombre, p.cliente_telefono, p.direccion, p.ciudad,
  p.zona_id, COALESCE(p.zona_nombre, 'Sin zona') AS zona_nombre, p.referencia, p.total::float AS total, p.metodo_pago,
  p.cobrar_al_entregar, p.observaciones,
  (SELECT json_agg(json_build_object('nombre', i.producto_nombre, 'cantidad', i.cantidad::float) ORDER BY i.orden)
     FROM neura.pedido_venta_items i WHERE i.pedido_id = p.id) AS items,
  r.telefono AS repartidor_telefono`;

export interface FiltrosEntregas {
  fecha?: string | null;
  desde?: string | null;
  estado?: string | null;
  repartidor?: string | null;
  sinAsignar?: boolean;
}

export async function listarEntregas(pool: Pool, empresaId: string, f: FiltrosEntregas) {
  const where = ["e.empresa_id = $1::uuid", "p.estado <> 'cancelado'"];
  const args: unknown[] = [empresaId];
  const arg = (v: unknown) => { args.push(v); return `$${args.length}`; };
  if (esFecha(f.fecha)) where.push(`e.fecha = ${arg(f.fecha)}::date`);
  if (esFecha(f.desde)) where.push(`e.fecha >= ${arg(f.desde)}::date`);
  if (f.estado && ["pendiente", "asignado", "en_camino", "entregado", "no_entregado"].includes(f.estado)) where.push(`e.estado = ${arg(f.estado)}`);
  if (esUuid(f.repartidor)) where.push(`e.repartidor_usuario_id = ${arg(f.repartidor)}::uuid`);
  if (f.sinAsignar) where.push("e.repartidor_usuario_id IS NULL AND e.estado IN ('pendiente', 'no_entregado')");
  const { rows } = await pool.query(
    `SELECT ${ENTREGA_COLS}
       FROM neura.entregas e
       JOIN neura.pedidos_venta p ON p.id = e.pedido_id
       LEFT JOIN neura.delivery_repartidores r ON r.empresa_id = e.empresa_id AND r.usuario_id = e.repartidor_usuario_id
      WHERE ${where.join(" AND ")}
      ORDER BY e.fecha NULLS LAST, COALESCE(p.zona_nombre, 'zzz'), e.orden_ruta, p.numero
      LIMIT 500`,
    args
  );
  return rows;
}

async function entregaParaActualizar(c: PoolClient, empresaId: string, id: string) {
  if (!esUuid(id)) throw new ErrorV2("Entrega no encontrada", 404);
  const { rows } = await c.query(
    `SELECT e.*, p.modalidad, p.nm_pedido_id, p.estado AS pedido_estado, p.cobrar_al_entregar, p.total
       FROM neura.entregas e JOIN neura.pedidos_venta p ON p.id = e.pedido_id
      WHERE e.id = $1::uuid AND e.empresa_id = $2::uuid FOR UPDATE OF e`,
    [id, empresaId]
  );
  if (!rows[0]) throw new ErrorV2("Entrega no encontrada", 404);
  return rows[0];
}

/** Asigna (o quita) repartidor, fecha y orden en la ruta. */
export async function asignarEntrega(pool: Pool, q: Quien, id: string, b: Record<string, unknown>) {
  return enTransaccion(pool, async (c) => {
    const e = await entregaParaActualizar(c, q.empresaId, id);
    if (["entregado", "en_camino"].includes(e.estado) && b.repartidor_usuario_id !== undefined) {
      throw new ErrorV2("La entrega ya salió: no se puede reasignar");
    }
    let repId: string | null = e.repartidor_usuario_id;
    let repNombre: string | null = e.repartidor_nombre;
    if (b.repartidor_usuario_id !== undefined) {
      if (b.repartidor_usuario_id === null || b.repartidor_usuario_id === "") {
        repId = null; repNombre = null;
      } else {
        const { rows } = await c.query(
          `SELECT usuario_id, nombre FROM neura.delivery_repartidores WHERE empresa_id = $1::uuid AND usuario_id = $2::uuid AND activo`,
          [q.empresaId, b.repartidor_usuario_id]
        );
        if (!rows[0]) throw new ErrorV2("Repartidor no encontrado");
        repId = rows[0].usuario_id; repNombre = rows[0].nombre;
      }
    }
    const fecha = b.fecha !== undefined ? (esFecha(b.fecha) ? b.fecha : null) : e.fecha;
    const orden = b.orden_ruta !== undefined && Number.isInteger(Number(b.orden_ruta)) ? Number(b.orden_ruta) : e.orden_ruta;
    const estado = ["pendiente", "asignado", "no_entregado"].includes(e.estado) ? (repId ? "asignado" : "pendiente") : e.estado;
    await c.query(
      `UPDATE neura.entregas SET repartidor_usuario_id = $2::uuid, repartidor_nombre = $3, fecha = $4::date, orden_ruta = $5,
              estado = $6, updated_at = now() WHERE id = $1::uuid`,
      [id, repId, repNombre, fecha, orden, estado]
    );
    if (b.fecha !== undefined && fecha) {
      await c.query(`UPDATE neura.pedidos_venta SET fecha_entrega = $2::date, updated_at = now() WHERE id = $1::uuid`, [e.pedido_id, fecha]);
    }
    if (b.repartidor_usuario_id !== undefined && repId !== e.repartidor_usuario_id) {
      await c.query(
        `INSERT INTO neura.pedido_venta_eventos (pedido_id, estado, detalle, usuario_nombre) VALUES ($1::uuid, $2, $3, $4)`,
        [e.pedido_id, e.pedido_estado, repId ? `Entrega asignada a ${repNombre}` : "Entrega sin repartidor", q.nombre]
      );
    }
    return { id };
  });
}

/** Reordena la ruta: recibe la lista de ids en orden. */
export async function ordenarRuta(pool: Pool, empresaId: string, ids: unknown) {
  if (!Array.isArray(ids) || !ids.every(esUuid) || ids.length > 300) throw new ErrorV2("Orden inválido");
  await enTransaccion(pool, async (c) => {
    for (const [i, id] of (ids as string[]).entries()) {
      await c.query(`UPDATE neura.entregas SET orden_ruta = $3, updated_at = now() WHERE id = $1::uuid AND empresa_id = $2::uuid`, [id, empresaId, i + 1]);
    }
  });
  return { ok: true };
}

/**
 * Cambia el estado de la entrega. `soloRepartidor`: el usuario solo puede tocar las suyas.
 * - en_camino: la web muestra "En camino".
 * - entregado: guarda lo cobrado y pasa el pedido a entregado.
 * - no_entregado: motivo obligatorio, suma un intento y se puede reprogramar la fecha.
 */
export async function cambiarEstadoEntrega(pool: Pool, q: Quien, id: string, b: Record<string, unknown>, soloRepartidor = false) {
  const nuevo = String(b.estado ?? "") as EstadoEntrega;
  if (!["en_camino", "entregado", "no_entregado", "pendiente"].includes(nuevo)) throw new ErrorV2("Estado inválido");
  return enTransaccion(pool, async (c) => {
    const e = await entregaParaActualizar(c, q.empresaId, id);
    if (soloRepartidor && e.repartidor_usuario_id !== q.usuarioId) throw new ErrorV2("Esta entrega no es tuya", 403);
    if (e.estado === "entregado") throw new ErrorV2("La entrega ya figura como entregada");
    if (e.pedido_estado === "cancelado") throw new ErrorV2("El pedido fue cancelado");
    if (nuevo === "pendiente" && soloRepartidor) throw new ErrorV2("Estado inválido");

    if (nuevo === "en_camino") {
      if (!e.repartidor_usuario_id) throw new ErrorV2("Asigná un repartidor primero");
      await c.query(`UPDATE neura.entregas SET estado = 'en_camino', updated_at = now() WHERE id = $1::uuid`, [id]);
      await c.query(
        `INSERT INTO neura.pedido_venta_eventos (pedido_id, estado, detalle, usuario_nombre) VALUES ($1::uuid, $2, 'Salió a entregar', $3)`,
        [e.pedido_id, e.pedido_estado, q.nombre]
      );
      await reflejarEnWeb(c, e.nm_pedido_id, etiquetaWeb("en_camino", "delivery"));
    } else if (nuevo === "entregado") {
      let monto: number | null = null;
      let metodo: string | null = null;
      if (e.cobrar_al_entregar) {
        monto = Number(b.cobrado_monto);
        if (!Number.isFinite(monto) || monto < 0) throw new ErrorV2("Indicá cuánto cobraste");
        metodo = txt(b.cobrado_metodo, 40);
        if (!metodo) throw new ErrorV2("Indicá cómo te pagaron");
      }
      await c.query(
        `UPDATE neura.entregas SET estado = 'entregado', cobrado_monto = $2, cobrado_metodo = $3, entregado_at = now(),
                motivo_no_entrega = NULL, updated_at = now() WHERE id = $1::uuid`,
        [id, monto, metodo]
      );
      await cambiarEstadoEnTx(c, q, e.pedido_id, "entregado", {
        forzar: true,
        detalle: monto !== null ? `Entregado. Cobrado ${Math.round(monto).toLocaleString("es-PY")} Gs (${metodo})` : "Entregado",
      });
      // Si ya se había cobrado en caja antes de enviarlo, no queda nada pendiente: pasa a facturado.
      const { rows: cobrado } = await c.query(`SELECT venta_id FROM neura.pedidos_venta WHERE id = $1::uuid`, [e.pedido_id]);
      if (cobrado[0]?.venta_id) {
        await cambiarEstadoEnTx(c, q, e.pedido_id, "facturado", { forzar: true, detalle: "Ya estaba cobrado en caja" });
      }
    } else if (nuevo === "no_entregado") {
      const motivo = txt(b.motivo, 300);
      if (!motivo) throw new ErrorV2("Indicá por qué no se entregó");
      const reprog = esFecha(b.fecha) ? b.fecha : null;
      await c.query(
        `UPDATE neura.entregas SET estado = 'no_entregado', motivo_no_entrega = $2, intentos = intentos + 1,
                fecha = COALESCE($3::date, fecha), updated_at = now() WHERE id = $1::uuid`,
        [id, motivo, reprog]
      );
      if (reprog) await c.query(`UPDATE neura.pedidos_venta SET fecha_entrega = $2::date, updated_at = now() WHERE id = $1::uuid`, [e.pedido_id, reprog]);
      await c.query(
        `INSERT INTO neura.pedido_venta_eventos (pedido_id, estado, detalle, usuario_nombre) VALUES ($1::uuid, $2, $3, $4)`,
        [e.pedido_id, e.pedido_estado, `No entregado: ${motivo}${reprog ? ` · reprogramado para ${reprog}` : ""}`, q.nombre]
      );
      await reflejarEnWeb(c, e.nm_pedido_id, etiquetaWeb(e.pedido_estado, "delivery"));
    } else {
      // Volver a pendiente (admin): reabre una entrega no entregada.
      await c.query(
        `UPDATE neura.entregas SET estado = CASE WHEN repartidor_usuario_id IS NULL THEN 'pendiente' ELSE 'asignado' END,
                fecha = COALESCE($2::date, fecha), updated_at = now() WHERE id = $1::uuid`,
        [id, esFecha(b.fecha) ? b.fecha : null]
      );
    }
    return { id, estado: nuevo };
  });
}

/** Entregas del repartidor (las suyas) para una fecha, en orden de ruta. */
export async function entregasDelRepartidor(pool: Pool, empresaId: string, usuarioId: string, fecha: string) {
  const { rows } = await pool.query(
    `SELECT ${ENTREGA_COLS}
       FROM neura.entregas e
       JOIN neura.pedidos_venta p ON p.id = e.pedido_id
       LEFT JOIN neura.delivery_repartidores r ON r.empresa_id = e.empresa_id AND r.usuario_id = e.repartidor_usuario_id
      WHERE e.empresa_id = $1::uuid AND e.repartidor_usuario_id = $2::uuid AND p.estado <> 'cancelado'
        AND (e.fecha = $3::date OR (e.fecha < $3::date AND e.estado IN ('asignado', 'en_camino')))
      ORDER BY e.orden_ruta, p.numero`,
    [empresaId, usuarioId, fecha]
  );
  return rows;
}
