import "server-only";
import { getChatPostgresPool, quoteSchemaTable } from "@/lib/supabase/chat-pg-pool";
import { assertAllowedChatDataSchema } from "@/lib/supabase/chat-data-schema";
import { clienteDisplayNameSql } from "@/lib/clientes/display-name";
import {
  getConfigContable, construirLineasDocumento, generarAsientoEnTx, getAsientoConDetalles, ContabilidadError,
} from "@/lib/contabilidad/asientos-pg";

/**
 * Gastos y Servicios — capa PG directa (transaccional), mismo patrón que compras-pg.
 * Regla fiscal única (idéntica a Compras/Fase 0): el importe de cada línea es la BASE
 * GRAVADA (neto, sin IVA); el IVA se calcula y se SUMA. No es IVA incluido.
 */

export type GastoEstado = "borrador" | "confirmado" | "anulado" | "historico" | "aprobado" | "rechazado";
export type IvaTipo = "exenta" | "5" | "10";

function pool() {
  const p = getChatPostgresPool();
  if (!p) throw new Error("Pool no disponible.");
  return p;
}

export class GastoError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface GastoItemInput {
  descripcion: string;
  cuenta_contable_id: string | null;
  subtotal: number;
  iva_tipo: IvaTipo;
}

export interface GastoHeaderInput {
  proveedor_id: string | null;
  descripcion: string | null;
  categoria: string | null;
  tipo_comprobante: string | null;
  numero_comprobante: string | null;
  timbrado: string | null;
  fecha_comprobante: string | null;
  fecha_contable: string | null;
  tipo_pago: "contado" | "credito" | null;
  plazo_dias: number | null;
  fecha_vencimiento: string | null;
  moneda: string | null;
  tipo_cambio: number | null;
  /** Cuenta de pago (contrapartida) para operaciones al contado. */
  cuenta_contrapartida_id: string | null;
  items: GastoItemInput[];
}

function txt(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
}

/** Normaliza el body del request a un GastoHeaderInput validado en tipos básicos. */
export function parseGastoHeaderInput(body: unknown): GastoHeaderInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const rawItems = Array.isArray(b.items) ? (b.items as Record<string, unknown>[]) : [];
  const items: GastoItemInput[] = rawItems.map((it) => ({
    descripcion: String(it.descripcion ?? "").trim(),
    cuenta_contable_id: txt(it.cuenta_contable_id),
    subtotal: Number(it.subtotal) || 0,
    iva_tipo: (["exenta", "5", "10"].includes(String(it.iva_tipo)) ? String(it.iva_tipo) : "exenta") as IvaTipo,
  }));
  const tipoPagoRaw = txt(b.tipo_pago);
  return {
    proveedor_id: txt(b.proveedor_id),
    descripcion: txt(b.descripcion),
    categoria: txt(b.categoria),
    tipo_comprobante: txt(b.tipo_comprobante),
    numero_comprobante: txt(b.numero_comprobante),
    timbrado: txt(b.timbrado),
    fecha_comprobante: txt(b.fecha_comprobante),
    fecha_contable: txt(b.fecha_contable),
    tipo_pago: tipoPagoRaw === "credito" ? "credito" : tipoPagoRaw === "contado" ? "contado" : null,
    plazo_dias: b.plazo_dias != null && String(b.plazo_dias).trim() !== "" ? parseInt(String(b.plazo_dias), 10) || null : null,
    fecha_vencimiento: txt(b.fecha_vencimiento),
    moneda: txt(b.moneda) ?? "PYG",
    tipo_cambio: b.tipo_cambio != null && String(b.tipo_cambio).trim() !== "" ? Number(b.tipo_cambio) || null : null,
    cuenta_contrapartida_id: txt(b.cuenta_contrapartida_id),
    items,
  };
}

export interface GastoItemRow {
  id: string;
  gasto_id: string;
  descripcion: string;
  cuenta_contable_id: string | null;
  cuenta_codigo: string | null;
  cuenta_denominacion: string | null;
  subtotal: string | number;
  iva_tipo: string;
  monto_iva: string | number;
  total_linea: string | number;
}

export interface GastoRow {
  id: string;
  empresa_id: string;
  numero: string | null;
  estado: GastoEstado;
  proveedor_id: string | null;
  proveedor_nombre: string | null;
  proveedor_ruc: string | null;
  categoria: string | null;
  descripcion: string | null;
  tipo_comprobante: string | null;
  numero_comprobante: string | null;
  timbrado: string | null;
  fecha_comprobante: string | null;
  fecha_contable: string | null;
  tipo_pago: string | null;
  plazo_dias: number | null;
  fecha_vencimiento: string | null;
  moneda: string | null;
  tipo_cambio: string | number | null;
  subtotal: string | number | null;
  monto_iva: string | number | null;
  total: string | number | null;
  monto: string | number | null;
  fecha: string | null;
  recurrente: boolean | null;
  frecuencia: string | null;
  metodo_pago: string | null;
  internacional: boolean | null;
  monto_origen: string | number | null;
  /** Costo del delivery en Gs (null = sin delivery). Ya está sumado en el total. */
  costo_envio: string | number | null;
  aprobado_at: string | null;
  hora_aviso: string | null;
  dia_vencimiento: number | null;
  solicitado_by: string | null;
  solicitado_por: string | null;
  cliente_id: string | null;
  cliente_nombre: string | null;
  transf_banco: string | null;
  transf_cuenta: string | null;
  transf_titular: string | null;
  transf_documento: string | null;
  transf_alias: string | null;
  preaprobado_at: string | null;
  preaprobado_by: string | null;
  preaprobado_por: string | null;
  aprobado_por: string | null;
  rechazado_por: string | null;
  rechazado_at: string | null;
  motivo_rechazo: string | null;
  confirmado_at: string | null;
  anulado_at: string | null;
  motivo_anulacion: string | null;
  estado_contable: string | null;
  asiento_contable_id: string | null;
  cuenta_contrapartida_id: string | null;
  /** Gasto de UN mes de un gasto mensual: apunta al mensual del que salió. */
  gasto_origen_id: string | null;
  /** Mes al que corresponde ('YYYY-MM'), solo en los gastos de un mes. */
  periodo: string | null;
  /** Gasto mensual dado de baja: ya no se pide revisión en los meses siguientes. */
  baja_at: string | null;
  baja_por: string | null;
  /** Factura adjunta (foto o PDF) y quién y cuándo la subió. */
  factura_path: string | null;
  factura_nombre: string | null;
  factura_mime: string | null;
  factura_subida_at: string | null;
  factura_subida_por: string | null;
  created_at: string;
  updated_at: string;
}

const HEADER_COLS = `
  g.gasto_origen_id, to_char(g.periodo, 'YYYY-MM') AS periodo, g.baja_at, g.baja_por,
  g.factura_path, g.factura_nombre, g.factura_mime, g.factura_subida_at, g.factura_subida_por,
  g.id, g.empresa_id, g.numero, g.estado, g.proveedor_id,
  g.categoria, g.descripcion, g.tipo_comprobante, g.numero_comprobante, g.timbrado,
  g.fecha_comprobante, g.fecha_contable, g.tipo_pago, g.plazo_dias, g.fecha_vencimiento,
  g.moneda, g.tipo_cambio, g.subtotal, g.monto_iva, g.total, g.monto, g.fecha,
  g.recurrente, g.frecuencia, g.metodo_pago, g.internacional, g.monto_origen, g.costo_envio, g.aprobado_at, g.hora_aviso, g.dia_vencimiento,
  g.solicitado_by, g.solicitado_por, g.aprobado_por, g.rechazado_por, g.rechazado_at, g.motivo_rechazo,
  g.confirmado_at, g.anulado_at, g.motivo_anulacion,
  g.estado_contable, g.asiento_contable_id, g.cuenta_contrapartida_id,
  g.created_at, g.updated_at,
  p.nombre AS proveedor_nombre, p.ruc AS proveedor_ruc,
  g.preaprobado_at, g.preaprobado_by, g.preaprobado_por,
  g.transf_banco, g.transf_cuenta, g.transf_titular, g.transf_documento, g.transf_alias,
  g.cliente_id, CASE WHEN cl.id IS NULL THEN NULL ELSE ${clienteDisplayNameSql("cl")} END AS cliente_nombre
`;

/** JOIN al cliente asociado (opcional) para resolver su nombre junto a la cabecera. */
const joinCliente = (schema: string) => `LEFT JOIN ${quoteSchemaTable(schema, "clientes")} cl ON cl.id = g.cliente_id`;

// IVA INCLUIDO (Paraguay): el monto ingresado es el total (con IVA); el IVA se DEDUCE.
const IVA_FACTOR_INCL: Record<IvaTipo, number> = { exenta: 0, "5": 5 / 105, "10": 10 / 110 };

/** Deduce el IVA incluido de una línea: base = monto − IVA; total de línea = monto ingresado. */
function calcItem(montoRaw: number, iva: IvaTipo) {
  const monto = Number.isFinite(montoRaw) ? montoRaw : 0; // total con IVA
  const monto_iva = Math.round(monto * IVA_FACTOR_INCL[iva]);
  return { subtotal: monto - monto_iva, monto_iva, total_linea: monto };
}

function validateItems(items: GastoItemInput[]): void {
  if (!Array.isArray(items) || items.length === 0) {
    throw new GastoError("El documento debe tener al menos una línea.");
  }
  for (const it of items) {
    if (!it.descripcion || !String(it.descripcion).trim()) {
      throw new GastoError("Cada línea requiere una descripción.");
    }
    if (!(["exenta", "5", "10"] as string[]).includes(String(it.iva_tipo))) {
      throw new GastoError("Tipo de IVA inválido en una línea (exenta, 5 o 10).");
    }
    if (!Number.isFinite(Number(it.subtotal)) || Number(it.subtotal) < 0) {
      throw new GastoError("El importe de cada línea debe ser un número ≥ 0.");
    }
  }
}

/** Verifica que las cuentas usadas existan, sean de la empresa, activas y asentables. */
async function assertCuentasValidas(schema: string, empresaId: string, ids: string[]): Promise<void> {
  const uniq = Array.from(new Set(ids.filter(Boolean))) as string[];
  if (uniq.length === 0) return;
  const tPC = quoteSchemaTable(schema, "plan_cuentas");
  const { rows } = await pool().query<{ id: string }>(
    `SELECT id FROM ${tPC}
      WHERE empresa_id = $1::uuid AND activo = true AND asentable = true AND id = ANY($2::uuid[])`,
    [empresaId, uniq]
  );
  const ok = new Set(rows.map((r) => r.id));
  const bad = uniq.filter((id) => !ok.has(id));
  if (bad.length > 0) {
    throw new GastoError("Una o más cuentas contables no son válidas (deben estar activas y ser asentables).");
  }
}

export interface GastoFilters {
  estado?: string;
  proveedor_id?: string;
  desde?: string;
  hasta?: string;
}

export async function listGastos(schemaRaw: string, empresaId: string, f: GastoFilters = {}): Promise<GastoRow[]> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const tG = quoteSchemaTable(schema, "gastos");
  const tP = quoteSchemaTable(schema, "proveedores");
  const where: string[] = ["g.empresa_id = $1::uuid"];
  const params: unknown[] = [empresaId];
  if (f.estado) { params.push(f.estado); where.push(`g.estado = $${params.length}`); }
  if (f.proveedor_id) { params.push(f.proveedor_id); where.push(`g.proveedor_id = $${params.length}::uuid`); }
  if (f.desde) { params.push(f.desde); where.push(`COALESCE(g.fecha_comprobante, g.fecha) >= $${params.length}::date`); }
  if (f.hasta) { params.push(f.hasta); where.push(`COALESCE(g.fecha_comprobante, g.fecha) <= $${params.length}::date`); }
  const { rows } = await pool().query<GastoRow>(
    `SELECT ${HEADER_COLS} FROM ${tG} g LEFT JOIN ${tP} p ON p.id = g.proveedor_id ${joinCliente(schema)}
      WHERE ${where.join(" AND ")}
      ORDER BY COALESCE(g.fecha_comprobante, g.fecha, g.created_at::date) DESC, g.created_at DESC
      LIMIT 1000`,
    params
  );
  return rows;
}

export async function getGasto(schemaRaw: string, empresaId: string, id: string): Promise<{ header: GastoRow; items: GastoItemRow[] } | null> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const tG = quoteSchemaTable(schema, "gastos");
  const tP = quoteSchemaTable(schema, "proveedores");
  const tI = quoteSchemaTable(schema, "gasto_items");
  const tPC = quoteSchemaTable(schema, "plan_cuentas");
  const { rows: hRows } = await pool().query<GastoRow>(
    `SELECT ${HEADER_COLS} FROM ${tG} g LEFT JOIN ${tP} p ON p.id = g.proveedor_id ${joinCliente(schema)}
      WHERE g.empresa_id = $1::uuid AND g.id = $2::uuid`,
    [empresaId, id]
  );
  if (!hRows[0]) return null;
  const { rows: items } = await pool().query<GastoItemRow>(
    `SELECT i.id, i.gasto_id, i.descripcion, i.cuenta_contable_id,
            pc.cuenta AS cuenta_codigo, pc.denominacion AS cuenta_denominacion,
            i.subtotal, i.iva_tipo, i.monto_iva, i.total_linea
       FROM ${tI} i LEFT JOIN ${tPC} pc ON pc.id = i.cuenta_contable_id
      WHERE i.empresa_id = $1::uuid AND i.gasto_id = $2::uuid
      ORDER BY i.created_at ASC`,
    [empresaId, id]
  );
  return { header: hRows[0], items };
}

interface HeaderTotals { subtotal: number; monto_iva: number; total: number }
function sumTotals(items: GastoItemInput[]): { computed: Array<GastoItemInput & HeaderTotals>; totals: HeaderTotals } {
  let subtotal = 0, monto_iva = 0, total = 0;
  const computed = items.map((it) => {
    const c = calcItem(Number(it.subtotal), it.iva_tipo);
    subtotal += c.subtotal; monto_iva += c.monto_iva; total += c.total_linea;
    return { ...it, subtotal: c.subtotal, monto_iva: c.monto_iva, total: c.total_linea };
  });
  return { computed, totals: { subtotal, monto_iva, total } };
}

async function insertItems(
  client: import("pg").PoolClient, tI: string, empresaId: string, gastoId: string,
  computed: Array<GastoItemInput & HeaderTotals>
): Promise<void> {
  for (const it of computed) {
    await client.query(
      `INSERT INTO ${tI} (empresa_id, gasto_id, descripcion, cuenta_contable_id, subtotal, iva_tipo, monto_iva, total_linea)
       VALUES ($1::uuid, $2::uuid, $3, $4::uuid, $5::numeric, $6, $7::numeric, $8::numeric)`,
      [empresaId, gastoId, it.descripcion.trim(), it.cuenta_contable_id, it.subtotal, it.iva_tipo, it.monto_iva, it.total]
    );
  }
}

/** Columnas de cabecera comunes en INSERT/UPDATE (fiscales). */
function headerAssignments(h: GastoHeaderInput, totals: HeaderTotals) {
  return {
    cols: [
      "proveedor_id", "descripcion", "categoria", "tipo_comprobante", "numero_comprobante",
      "timbrado", "fecha_comprobante", "fecha_contable", "tipo_pago", "plazo_dias",
      "fecha_vencimiento", "moneda", "tipo_cambio", "subtotal", "monto_iva", "total", "monto",
      "cuenta_contrapartida_id",
    ],
    vals: [
      h.proveedor_id, h.descripcion, h.categoria, h.tipo_comprobante, h.numero_comprobante,
      h.timbrado, h.fecha_comprobante, h.fecha_contable, h.tipo_pago, h.plazo_dias,
      h.fecha_vencimiento, h.moneda, h.tipo_cambio, totals.subtotal, totals.monto_iva, totals.total, totals.total,
      h.cuenta_contrapartida_id,
    ],
  };
}

/** Timbrado exigido salvo comprobantes que no lo llevan (Recibo, Otro). */
function requiereTimbrado(tipo: string | null): boolean {
  const t = (tipo ?? "").trim().toLowerCase();
  return !(t === "" || t === "recibo" || t === "otro");
}

/** Validación estricta de líneas para confirmar (cuenta + descripción + monto > 0 + IVA). */
function validateItemsForConfirm(items: GastoItemInput[]): void {
  if (!Array.isArray(items) || items.length === 0) {
    throw new GastoError("El documento debe tener al menos una línea.");
  }
  for (const it of items) {
    if (!it.descripcion || !String(it.descripcion).trim()) throw new GastoError("Cada línea requiere una descripción.");
    if (!it.cuenta_contable_id) throw new GastoError("Cada línea requiere una cuenta contable.");
    if (!(["exenta", "5", "10"] as string[]).includes(String(it.iva_tipo))) throw new GastoError("Tipo de IVA inválido en una línea (exenta, 5 o 10).");
    if (!(Number(it.subtotal) > 0)) throw new GastoError("El monto de cada línea debe ser mayor que cero.");
  }
}

async function fetchGastoIdByIdempotency(schema: string, empresaId: string, key: string): Promise<string | null> {
  const tG = quoteSchemaTable(schema, "gastos");
  const { rows } = await pool().query<{ id: string }>(
    `SELECT id FROM ${tG} WHERE empresa_id = $1::uuid AND idempotency_key = $2::uuid LIMIT 1`,
    [empresaId, key]
  );
  return rows[0]?.id ?? null;
}

export interface ConfirmarDirectoOpts {
  id?: string | null;
  header: GastoHeaderInput;
  userId: string | null;
  idempotencyKey?: string | null;
}

/**
 * Guarda y CONFIRMA en un solo paso atómico (sin borrador intermedio).
 *  - Sin `id`: crea la cabecera confirmada (idempotente por `idempotencyKey`).
 *  - `id` en 'borrador': actualiza + confirma.
 *  - `id` en 'historico': completa (sin pisar categoria/descripcion/monto originales) + confirma.
 * Reserva el correlativo GS dentro de la transacción; cualquier fallo hace ROLLBACK total
 * (sin cabecera ni líneas parciales, sin consumir número).
 */
export async function confirmarDirecto(schemaRaw: string, empresaId: string, opts: ConfirmarDirectoOpts): Promise<GastoRow> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const h = opts.header;
  const id = opts.id ?? null;
  const idem = opts.idempotencyKey ?? null;
  const userId = opts.userId;

  const faltan = faltantesFiscales(h);
  if (faltan.length > 0) throw new GastoError(`Faltan datos para confirmar: ${faltan.join(", ")}.`);
  validateItemsForConfirm(h.items);
  await assertCuentasValidas(schema, empresaId, h.items.map((i) => i.cuenta_contable_id ?? "").filter(Boolean));
  const { computed, totals } = sumTotals(h.items);

  const tG = quoteSchemaTable(schema, "gastos");
  const tI = quoteSchemaTable(schema, "gasto_items");

  // Idempotencia (solo alta nueva): un doble-envío devuelve el gasto ya creado.
  if (!id && idem) {
    const existingId = await fetchGastoIdByIdempotency(schema, empresaId, idem);
    if (existingId) return (await getGasto(schema, empresaId, existingId))!.header;
  }

  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    let gastoId = "";
    let preserveHistorico = false;

    if (id) {
      const { rows } = await client.query<{ estado: string }>(
        `SELECT estado FROM ${tG} WHERE id = $1::uuid AND empresa_id = $2::uuid FOR UPDATE`,
        [id, empresaId]
      );
      if (!rows[0]) throw new GastoError("Documento no encontrado.", 404);
      const est = rows[0].estado;
      if (est !== "borrador" && est !== "historico") throw new GastoError("Solo se pueden confirmar borradores o históricos.", 409);
      preserveHistorico = est === "historico";
      gastoId = id;
    }

    // Reserva del correlativo DENTRO de la transacción (un rollback lo revierte).
    const { rows: num } = await client.query<{ numero: string }>(
      `SELECT neura.next_numero_gasto_empresa($1::uuid) AS numero`, [empresaId]
    );
    const numero = num[0].numero;

    const a = headerAssignments(h, totals);
    if (id) {
      let cols = a.cols, vals = a.vals;
      if (preserveHistorico) {
        const skip = new Set(["categoria", "descripcion", "monto"]);
        const kept = a.cols.map((c, i) => ({ c, v: a.vals[i] })).filter((x) => !skip.has(x.c));
        cols = kept.map((x) => x.c); vals = kept.map((x) => x.v);
      }
      const setSql = cols.map((c, i) => `${c} = $${i + 3}`).join(", ");
      const p = cols.length + 3;
      await client.query(
        `UPDATE ${tG} SET ${setSql}, estado='confirmado', numero = $${p}, confirmado_at = now(), confirmado_by = $${p + 1}::uuid
          WHERE id = $1::uuid AND empresa_id = $2::uuid`,
        [id, empresaId, ...vals, numero, userId]
      );
      await client.query(`DELETE FROM ${tI} WHERE gasto_id = $1::uuid AND empresa_id = $2::uuid`, [id, empresaId]);
    } else {
      const fechaFallback = h.fecha_comprobante ?? h.fecha_contable ?? null;
      const cols = [...a.cols, "estado", "tipo", "fecha", "numero", "confirmado_by", "idempotency_key"];
      const vals = [...a.vals, "confirmado", "variable", fechaFallback, numero, userId, idem];
      const ph = vals.map((_, i) => `$${i + 2}`);
      try {
        const { rows } = await client.query<{ id: string }>(
          `INSERT INTO ${tG} (empresa_id, ${cols.join(", ")}, confirmado_at) VALUES ($1::uuid, ${ph.join(", ")}, now()) RETURNING id`,
          [empresaId, ...vals]
        );
        gastoId = rows[0].id;
      } catch (insErr) {
        const code = (insErr as { code?: string })?.code;
        const constraint = String((insErr as { constraint?: string })?.constraint ?? "");
        if (code === "23505" && constraint.includes("idempotency") && idem) {
          await client.query("ROLLBACK").catch(() => null);
          const existingId = await fetchGastoIdByIdempotency(schema, empresaId, idem);
          if (existingId) return (await getGasto(schema, empresaId, existingId))!.header;
        }
        throw insErr;
      }
    }

    await insertItems(client, tI, empresaId, gastoId, computed);

    // Asiento contable balanceado, dentro de la MISMA transacción (rollback total si falla).
    const config = await getConfigContable(schema, empresaId);
    const esContado = h.tipo_pago !== "credito";
    const lineasFiscales = computed.map((it) => ({
      cuenta_contable_id: it.cuenta_contable_id as string,
      descripcion: it.descripcion,
      subtotal: it.subtotal,
      iva_tipo: it.iva_tipo,
      monto_iva: it.monto_iva,
    }));
    const lineasAsiento = construirLineasDocumento({
      config, lineasFiscales, total: totals.total, esContado,
      contrapartidaContado: h.cuenta_contrapartida_id, proveedorId: h.proveedor_id,
      documento_tipo: "gasto", documento_id: gastoId,
    });
    const asiento = await generarAsientoEnTx(client, schema, empresaId, {
      origen_tipo: "gasto_servicio", origen_id: gastoId, evento_origen: "confirmacion",
      fecha_contable: (h.fecha_contable ?? h.fecha_comprobante) as string,
      glosa: `Gasto y Servicio ${numero}`, moneda: h.moneda ?? "PYG", tipo_cambio: h.tipo_cambio ?? 1,
      lineas: lineasAsiento, createdBy: userId,
    });
    await client.query(
      `UPDATE ${tG} SET estado_contable='contabilizado', asiento_contable_id = $3::uuid WHERE id = $1::uuid AND empresa_id = $2::uuid`,
      [gastoId, empresaId, asiento.id]
    );

    await client.query("COMMIT");
    return (await getGasto(schema, empresaId, gastoId))!.header;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => null);
    throw e instanceof ContabilidadError ? new GastoError(e.message, e.status) : e;
  } finally {
    client.release();
  }
}

export async function updateBorrador(
  schemaRaw: string, empresaId: string, id: string, h: GastoHeaderInput
): Promise<GastoRow> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  validateItems(h.items);
  await assertCuentasValidas(schema, empresaId, h.items.map((i) => i.cuenta_contable_id ?? "").filter(Boolean));
  const { computed, totals } = sumTotals(h.items);
  const tG = quoteSchemaTable(schema, "gastos");
  const tI = quoteSchemaTable(schema, "gasto_items");
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const { rows: cur } = await client.query<{ estado: string }>(
      `SELECT estado FROM ${tG} WHERE id = $1::uuid AND empresa_id = $2::uuid FOR UPDATE`,
      [id, empresaId]
    );
    if (!cur[0]) throw new GastoError("Documento no encontrado.", 404);
    if (cur[0].estado !== "borrador") throw new GastoError("Solo se pueden editar documentos en borrador.", 409);

    const a = headerAssignments(h, totals);
    const setSql = a.cols.map((c, i) => `${c} = $${i + 3}`).join(", ");
    await client.query(
      `UPDATE ${tG} SET ${setSql}, fecha = COALESCE($${a.cols.length + 3}, fecha)
        WHERE id = $1::uuid AND empresa_id = $2::uuid`,
      [id, empresaId, ...a.vals, h.fecha_comprobante ?? h.fecha_contable ?? null]
    );
    await client.query(`DELETE FROM ${tI} WHERE gasto_id = $1::uuid AND empresa_id = $2::uuid`, [id, empresaId]);
    await insertItems(client, tI, empresaId, id, computed);
    await client.query("COMMIT");
    const full = await getGasto(schema, empresaId, id);
    return full!.header;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => null);
    throw e instanceof ContabilidadError ? new GastoError(e.message, e.status) : e;
  } finally {
    client.release();
  }
}

/** Crea un documento en BORRADOR (solicitud de gasto): sin número, sin asiento, sin confirmar. */
export async function crearBorrador(schemaRaw: string, empresaId: string, h: GastoHeaderInput): Promise<GastoRow> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  validateItems(h.items);
  await assertCuentasValidas(schema, empresaId, h.items.map((i) => i.cuenta_contable_id ?? "").filter(Boolean));
  const { computed, totals } = sumTotals(h.items);
  const tG = quoteSchemaTable(schema, "gastos");
  const tI = quoteSchemaTable(schema, "gasto_items");
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const a = headerAssignments(h, totals);
    const fechaFallback = h.fecha_comprobante ?? h.fecha_contable ?? null;
    const cols = [...a.cols, "estado", "tipo", "fecha"];
    const vals = [...a.vals, "borrador", "variable", fechaFallback];
    const ph = vals.map((_, i) => `$${i + 2}`);
    const { rows } = await client.query<{ id: string }>(
      `INSERT INTO ${tG} (empresa_id, ${cols.join(", ")}) VALUES ($1::uuid, ${ph.join(", ")}) RETURNING id`,
      [empresaId, ...vals]
    );
    const gastoId = rows[0].id;
    await insertItems(client, tI, empresaId, gastoId, computed);
    await client.query("COMMIT");
    return (await getGasto(schema, empresaId, gastoId))!.header;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => null);
    throw e instanceof ContabilidadError ? new GastoError(e.message, e.status) : e;
  } finally {
    client.release();
  }
}

export async function deleteBorrador(schemaRaw: string, empresaId: string, id: string): Promise<void> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const tG = quoteSchemaTable(schema, "gastos");
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{ estado: string }>(
      `SELECT estado FROM ${tG} WHERE id = $1::uuid AND empresa_id = $2::uuid FOR UPDATE`,
      [id, empresaId]
    );
    if (!rows[0]) throw new GastoError("Documento no encontrado.", 404);
    if (rows[0].estado !== "borrador") throw new GastoError("Solo se pueden eliminar documentos en borrador.", 409);
    await client.query(`DELETE FROM ${tG} WHERE id = $1::uuid AND empresa_id = $2::uuid`, [id, empresaId]);
    await client.query("COMMIT");
  } catch (e) {
    await client.query("ROLLBACK").catch(() => null);
    throw e instanceof ContabilidadError ? new GastoError(e.message, e.status) : e;
  } finally {
    client.release();
  }
}

/** Requisitos fiscales mínimos para confirmar y aparecer en el Libro de Compras. */
export function faltantesFiscales(h: {
  proveedor_id: string | null; tipo_comprobante: string | null; numero_comprobante: string | null;
  timbrado: string | null; fecha_comprobante: string | null; fecha_contable: string | null; tipo_pago: string | null;
}): string[] {
  const faltan: string[] = [];
  const has = (v: string | null) => !!v && String(v).trim() !== "";
  if (!h.proveedor_id) faltan.push("proveedor");
  if (!has(h.tipo_comprobante)) faltan.push("tipo de comprobante");
  if (!has(h.numero_comprobante)) faltan.push("número de comprobante");
  if (!h.fecha_comprobante) faltan.push("fecha de comprobante");
  if (!h.fecha_contable) faltan.push("fecha contable");
  if (!has(h.tipo_pago)) faltan.push("condición");
  if (requiereTimbrado(h.tipo_comprobante) && !has(h.timbrado)) faltan.push("timbrado");
  return faltan;
}

// ============================================================================
// Solicitud de gasto SIMPLE (Gastos 2.0): flujo liviano solicitud → aprobación,
// SIN asiento contable. Formulario propio (tipo de gasto, único/mensual, método
// de pago, moneda + cotización, compra internacional +10%, vencimiento).
// ============================================================================

export const METODOS_PAGO = ["Efectivo", "Transferencia", "Tarjeta de crédito", "Tarjeta de débito", "Cheque"] as const;
export const INTERES_INTERNACIONAL = 0.10; // 10% sobre compras internacionales

export interface SolicitudGastoInput {
  tipo_gasto: string | null;
  descripcion: string | null;
  recurrencia: "unico" | "mensual";
  metodo_pago: string | null;
  moneda: "PYG" | "USD";
  tipo_cambio: number | null; // cotización USD→Gs (solo si moneda USD)
  internacional: boolean;
  monto_origen: number; // monto en la moneda elegida, ANTES del +10%
  delivery: boolean; // el gasto tiene delivery
  costo_envio: number; // costo del delivery, siempre en Gs (se suma al total, sin el +10%)
  fecha_vencimiento: string | null; // (solo solicitudes viejas) fecha puntual
  dia_vencimiento: number | null; // día del mes (1-31): obligatorio si recurrencia = mensual
  hora_aviso: string | null; // HH:MM — hora (PY) del aviso 2 días antes (solo mensual)
  cliente_id: string | null; // opcional: cliente al que se asocia el gasto
  proveedor_id: string | null; // opcional: proveedor al que se le paga el gasto
  // Datos para transferir (opcionales; solo se guardan si el método es Transferencia).
  transf_banco: string | null;
  transf_cuenta: string | null;
  transf_titular: string | null;
  transf_documento: string | null; // RUC o CI del titular
  transf_alias: string | null;
}

/** Texto corto opcional (datos de transferencia): recortado a 120 caracteres. */
function corto(v: unknown): string | null { const t = txt(v); return t ? t.slice(0, 120) : null; }
/** Datos de transferencia en orden de columnas; vacíos si el método no es Transferencia. */
function datosTransf(h: SolicitudGastoInput): (string | null)[] {
  if (h.metodo_pago !== "Transferencia") return [null, null, null, null, null];
  return [h.transf_banco, h.transf_cuenta, h.transf_titular, h.transf_documento, h.transf_alias];
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function parseSolicitudGastoInput(body: unknown): SolicitudGastoInput {
  const b = (body ?? {}) as Record<string, unknown>;
  const monedaRaw = String(b.moneda ?? "PYG").toUpperCase();
  const recRaw = String(b.recurrencia ?? "unico").toLowerCase();
  return {
    tipo_gasto: txt(b.tipo_gasto),
    descripcion: txt(b.descripcion),
    recurrencia: recRaw === "mensual" ? "mensual" : "unico",
    metodo_pago: txt(b.metodo_pago),
    moneda: monedaRaw === "USD" ? "USD" : "PYG",
    tipo_cambio: b.tipo_cambio != null && String(b.tipo_cambio).trim() !== "" ? Number(b.tipo_cambio) || null : null,
    internacional: b.internacional === true || String(b.internacional) === "true",
    monto_origen: Number(b.monto_origen) || 0,
    delivery: b.delivery === true || String(b.delivery) === "true",
    costo_envio: Math.max(0, Math.round(Number(b.costo_envio) || 0)),
    fecha_vencimiento: txt(b.fecha_vencimiento),
    dia_vencimiento: (() => { const d = Math.trunc(Number(b.dia_vencimiento)); return d >= 1 && d <= 31 ? d : null; })(),
    hora_aviso: (() => { const h = txt(b.hora_aviso); return h && /^\d{2}:\d{2}$/.test(h) ? h : null; })(),
    cliente_id: (() => { const c = txt(b.cliente_id); return c && UUID_RE.test(c) ? c : null; })(),
    proveedor_id: (() => { const p = txt(b.proveedor_id); return p && UUID_RE.test(p) ? p : null; })(),
    transf_banco: corto(b.transf_banco),
    transf_cuenta: corto(b.transf_cuenta),
    transf_titular: corto(b.transf_titular),
    transf_documento: corto(b.transf_documento),
    transf_alias: corto(b.transf_alias),
  };
}

/** Costo del delivery a guardar: en Gs si el gasto tiene delivery, si no null. */
function envioGs(h: SolicitudGastoInput): number | null { return h.delivery ? Math.round(Number(h.costo_envio) || 0) : null; }

/** Totales en Gs: base (×cotización si USD) y total (×1.10 si internacional, + delivery). Autoritativo (server). */
function calcSolicitudGs(h: SolicitudGastoInput): { baseGs: number; totalGs: number } {
  const monto = Number(h.monto_origen) || 0;
  const baseGs = h.moneda === "USD" ? Math.round(monto * (Number(h.tipo_cambio) || 0)) : Math.round(monto);
  const totalGs = (h.internacional ? Math.round(baseGs * (1 + INTERES_INTERNACIONAL)) : baseGs) + (envioGs(h) ?? 0);
  return { baseGs, totalGs };
}

function validarSolicitud(h: SolicitudGastoInput): void {
  if (!h.tipo_gasto) throw new GastoError("Elegí el tipo de gasto.");
  if (!h.descripcion) throw new GastoError("Agregá una descripción.");
  if (!(Number(h.monto_origen) > 0)) throw new GastoError("El monto debe ser mayor que cero.");
  if (h.moneda === "USD" && !(Number(h.tipo_cambio) > 0)) throw new GastoError("Falta la cotización del dólar.");
  if (h.recurrencia === "mensual" && !h.dia_vencimiento) throw new GastoError("Un gasto mensual necesita el día del mes en que vence.");
  if (h.delivery && !(Number(h.costo_envio) > 0)) throw new GastoError("Indicá el costo del delivery.");
  // Dominio: tope US$ 15 (internacional) o ₲ 150.000 si es .com.py (moneda PYG).
  if (h.tipo_gasto === "Dominio") {
    if (h.moneda === "USD" && Number(h.monto_origen) > 15) throw new GastoError("Un dominio no puede superar US$ 15.");
    if (h.moneda === "PYG" && Number(h.monto_origen) > 150000) throw new GastoError("Un dominio .com.py no puede superar ₲ 150.000.");
  }
}

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * SQL: próxima fecha (de hoy en adelante, hora PY) en que cae el día del mes `dia`.
 * Si el mes no tiene ese día (ej. 31 en febrero) toma el último día del mes.
 */
function sqlProximoVencimiento(dia: string, desde = `(now() AT TIME ZONE 'America/Asuncion')::date`): string {
  const hoy = `(${desde})`;
  const enMes = (ms: string) => `(${ms} + (LEAST(z.d, EXTRACT(day FROM (${ms} + interval '1 month' - interval '1 day'))::int) - 1))::date`;
  return `(SELECT CASE WHEN ${enMes("z.ms")} >= z.h THEN ${enMes("z.ms")} ELSE ${enMes("z.ms2")} END
             FROM (SELECT ${hoy} AS h, date_trunc('month', ${hoy})::date AS ms,
                          (date_trunc('month', ${hoy}) + interval '1 month')::date AS ms2, (${dia})::int AS d) z)`;
}
function hoyYmd(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Crea una SOLICITUD de gasto simple en estado 'borrador' (pendiente de aprobación). */
export async function crearSolicitudGasto(
  schemaRaw: string, empresaId: string, h: SolicitudGastoInput,
  quien: { id: string | null; nombre: string | null } = { id: null, nombre: null }
): Promise<GastoRow> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  validarSolicitud(h);
  const { totalGs } = calcSolicitudGs(h);
  const tG = quoteSchemaTable(schema, "gastos");
  const mensual = h.recurrencia === "mensual";
  const venc = h.fecha_vencimiento && FECHA_RE.test(h.fecha_vencimiento) ? h.fecha_vencimiento : null;
  const horaAviso = mensual ? (h.hora_aviso ?? "08:00") : null;
  const tC = quoteSchemaTable(schema, "clientes");
  const { rows } = await pool().query<{ id: string }>(
    `INSERT INTO ${tG}
       (empresa_id, estado, tipo, recurrente, frecuencia, categoria, descripcion,
        metodo_pago, moneda, tipo_cambio, internacional, monto_origen,
        fecha_vencimiento, hora_aviso, subtotal, monto_iva, total, monto, fecha, solicitado_by, solicitado_por, dia_vencimiento, cliente_id,
        transf_banco, transf_cuenta, transf_titular, transf_documento, transf_alias, proveedor_id, costo_envio)
     VALUES ($1::uuid, 'borrador', $2, $3, $4, $5, $6,
             $7, $8, $9::numeric, $10, $11::numeric,
             CASE WHEN $18::int IS NULL THEN $12::date ELSE ${sqlProximoVencimiento("$18")} END,
             $13::time, $14::numeric, 0, $14::numeric, $14::numeric, $15::date, $16::uuid, $17, $18::int,
             (SELECT c.id FROM ${tC} c WHERE c.id = $19::uuid AND c.empresa_id = $1::uuid),
             $20, $21, $22, $23, $24,
             (SELECT p.id FROM ${quoteSchemaTable(schema, "proveedores")} p WHERE p.id = $25::uuid AND p.empresa_id = $1::uuid), $26::numeric)
     RETURNING id`,
    [
      empresaId, mensual ? "fijo" : "variable", mensual, mensual ? "mensual" : null,
      h.tipo_gasto, h.descripcion, h.metodo_pago, h.moneda, h.moneda === "USD" ? h.tipo_cambio : null,
      h.internacional, h.monto_origen, venc, horaAviso, totalGs, hoyYmd(), quien.id, quien.nombre, mensual ? h.dia_vencimiento : null, h.cliente_id,
      ...datosTransf(h), h.proveedor_id, envioGs(h),
    ]
  );
  return (await getGasto(schema, empresaId, rows[0].id))!.header;
}

/** Edita una solicitud en 'borrador'. */
export async function updateSolicitudGasto(schemaRaw: string, empresaId: string, id: string, h: SolicitudGastoInput): Promise<GastoRow> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  validarSolicitud(h);
  const { totalGs } = calcSolicitudGs(h);
  const tG = quoteSchemaTable(schema, "gastos");
  const mensual = h.recurrencia === "mensual";
  const venc = h.fecha_vencimiento && FECHA_RE.test(h.fecha_vencimiento) ? h.fecha_vencimiento : null;
  const horaAviso = mensual ? (h.hora_aviso ?? "08:00") : null;
  const tC = quoteSchemaTable(schema, "clientes");
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const { rows: cur } = await client.query<{ estado: string; preaprobado_at: string | null; gasto_origen_id: string | null }>(
      `SELECT estado, preaprobado_at, gasto_origen_id FROM ${tG} WHERE id = $1::uuid AND empresa_id = $2::uuid FOR UPDATE`,
      [id, empresaId]
    );
    if (!cur[0]) throw new GastoError("Solicitud no encontrada.", 404);
    if (cur[0].gasto_origen_id && mensual) throw new GastoError("Este es el gasto de un mes puntual: no puede pasarse a mensual.", 409);
    if (cur[0].estado !== "borrador") throw new GastoError("Solo se pueden editar solicitudes pendientes.", 409);
    if (cur[0].preaprobado_at) throw new GastoError("Esta solicitud ya está en Directorio: no se puede modificar.", 409);
    await client.query(
      `UPDATE ${tG} SET tipo=$3, recurrente=$4, frecuencia=$5, categoria=$6, descripcion=$7,
         metodo_pago=$8, moneda=$9, tipo_cambio=$10::numeric, internacional=$11, monto_origen=$12::numeric,
         fecha_vencimiento = CASE WHEN $16::int IS NULL THEN $13::date ELSE ${sqlProximoVencimiento("$16")} END,
         subtotal=$14::numeric, total=$14::numeric, monto=$14::numeric,
         hora_aviso=$15::time, dia_vencimiento=$16::int, vencimiento_aviso_at=NULL,
         cliente_id = (SELECT c.id FROM ${tC} c WHERE c.id = $17::uuid AND c.empresa_id = $2::uuid),
         transf_banco=$18, transf_cuenta=$19, transf_titular=$20, transf_documento=$21, transf_alias=$22,
         proveedor_id = (SELECT p.id FROM ${quoteSchemaTable(schema, "proveedores")} p WHERE p.id = $23::uuid AND p.empresa_id = $2::uuid),
         costo_envio=$24::numeric
        WHERE id = $1::uuid AND empresa_id = $2::uuid`,
      [
        id, empresaId, mensual ? "fijo" : "variable", mensual, mensual ? "mensual" : null,
        h.tipo_gasto, h.descripcion, h.metodo_pago, h.moneda, h.moneda === "USD" ? h.tipo_cambio : null,
        h.internacional, h.monto_origen, venc, totalGs, horaAviso, mensual ? h.dia_vencimiento : null, h.cliente_id,
        ...datosTransf(h), h.proveedor_id, envioGs(h),
      ]
    );
    await client.query("COMMIT");
    return (await getGasto(schema, empresaId, id))!.header;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => null);
    throw e;
  } finally {
    client.release();
  }
}

export interface ClienteGastoOpcion { id: string; nombre: string; ruc: string | null }

/**
 * Buscador de clientes para asociar a un gasto: sin tildes, cada palabra en cualquier
 * orden, sobre nombre, empresa, razón social y RUC. Sin texto devuelve los primeros por nombre.
 */
export async function buscarClientesGasto(schemaRaw: string, empresaId: string, q: string): Promise<ClienteGastoOpcion[]> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const tC = quoteSchemaTable(schema, "clientes");
  const palabras = q.trim().split(/\s+/).filter(Boolean).slice(0, 6);
  const params: unknown[] = [empresaId];
  const where = ["cl.empresa_id = $1::uuid", "cl.deleted_at IS NULL"];
  const texto = `unaccent(lower(concat_ws(' ', cl.empresa, cl.nombre_contacto, cl.nombre, cl.razon_social, cl.ruc)))`;
  for (const w of palabras) {
    params.push(`%${w.replace(/[%_\\]/g, "\\$&")}%`);
    where.push(`${texto} LIKE unaccent(lower($${params.length}))`);
  }
  const { rows } = await pool().query<ClienteGastoOpcion>(
    `SELECT cl.id, ${clienteDisplayNameSql("cl")} AS nombre, NULLIF(btrim(cl.ruc), '') AS ruc
       FROM ${tC} cl WHERE ${where.join(" AND ")}
      ORDER BY 2 ASC LIMIT 12`,
    params
  );
  return rows;
}

export interface ProveedorGastoOpcion { id: string; nombre: string; ruc: string | null }

/**
 * Buscador de proveedores para una solicitud de gasto: sin tildes, cada palabra en
 * cualquier orden, sobre nombre, nombre comercial, razón social y RUC. Solo activos.
 */
export async function buscarProveedoresGasto(schemaRaw: string, empresaId: string, q: string): Promise<ProveedorGastoOpcion[]> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const tP = quoteSchemaTable(schema, "proveedores");
  const palabras = q.trim().split(/\s+/).filter(Boolean).slice(0, 6);
  const params: unknown[] = [empresaId];
  const where = ["p.empresa_id = $1::uuid", "COALESCE(p.estado, 'activo') = 'activo'"];
  const texto = `unaccent(lower(concat_ws(' ', p.nombre, p.nombre_comercial, p.razon_social, p.ruc)))`;
  for (const w of palabras) {
    params.push(`%${w.replace(/[%_\\]/g, "\\$&")}%`);
    where.push(`${texto} LIKE unaccent(lower($${params.length}))`);
  }
  const { rows } = await pool().query<ProveedorGastoOpcion>(
    `SELECT p.id, p.nombre, NULLIF(btrim(p.ruc), '') AS ruc
       FROM ${tP} p WHERE ${where.join(" AND ")}
      ORDER BY p.nombre ASC LIMIT 12`,
    params
  );
  return rows;
}

/**
 * Alta rápida de proveedor desde la solicitud de gasto (nombre obligatorio, RUC opcional).
 * Si ya hay uno con el mismo RUC o el mismo nombre (sin tildes ni mayúsculas), devuelve ese:
 * no duplica.
 */
export async function crearProveedorGasto(
  schemaRaw: string, empresaId: string, nombreRaw: unknown, rucRaw: unknown
): Promise<ProveedorGastoOpcion> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const tP = quoteSchemaTable(schema, "proveedores");
  const nombre = (txt(nombreRaw) ?? "").replace(/\s+/g, " ").slice(0, 150);
  const ruc = (txt(rucRaw) ?? "").slice(0, 30) || null;
  if (nombre.length < 2) throw new GastoError("Escribí el nombre del proveedor.", 400);
  const { rows: ya } = await pool().query<ProveedorGastoOpcion>(
    `SELECT p.id, p.nombre, NULLIF(btrim(p.ruc), '') AS ruc FROM ${tP} p
      WHERE p.empresa_id = $1::uuid
        AND (unaccent(lower(btrim(p.nombre))) = unaccent(lower($2))
             OR ($3::text IS NOT NULL AND btrim(p.ruc) = $3::text))
      ORDER BY (COALESCE(p.estado, 'activo') = 'activo') DESC, p.created_at ASC LIMIT 1`,
    [empresaId, nombre, ruc]
  );
  if (ya[0]) return ya[0];
  const { rows } = await pool().query<ProveedorGastoOpcion>(
    `INSERT INTO ${tP} (empresa_id, nombre, ruc, estado) VALUES ($1::uuid, $2, $3, 'activo')
     RETURNING id, nombre, NULLIF(btrim(ruc), '') AS ruc`,
    [empresaId, nombre, ruc]
  );
  return rows[0];
}

/** Gastos APROBADOS asociados a un cliente (Gestión Clientes). Los pendientes y rechazados no figuran. */
export async function listGastosDeCliente(schemaRaw: string, empresaId: string, clienteId: string): Promise<GastoRow[]> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const tG = quoteSchemaTable(schema, "gastos");
  const tP = quoteSchemaTable(schema, "proveedores");
  const { rows } = await pool().query<GastoRow>(
    `SELECT ${HEADER_COLS} FROM ${tG} g LEFT JOIN ${tP} p ON p.id = g.proveedor_id ${joinCliente(schema)}
      WHERE g.empresa_id = $1::uuid AND g.cliente_id = $2::uuid AND g.estado = 'aprobado'
      ORDER BY COALESCE(g.aprobado_at, g.created_at) DESC LIMIT 200`,
    [empresaId, clienteId]
  );
  return rows;
}

/**
 * Visto bueno del encargado (etapa 1): la solicitud pasa a Directorio. NO cambia el
 * estado: sigue 'borrador' (no cuenta como gasto) hasta la decisión de Directorio.
 */
export async function aprobarSolicitudGasto(schemaRaw: string, empresaId: string, id: string, userId: string | null, userNombre: string | null = null): Promise<GastoRow> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const tG = quoteSchemaTable(schema, "gastos");
  const { rows } = await pool().query<{ id: string }>(
    `UPDATE ${tG} SET preaprobado_at = now(), preaprobado_by = $3::uuid, preaprobado_por = $4
      WHERE id = $1::uuid AND empresa_id = $2::uuid AND estado = 'borrador' AND preaprobado_at IS NULL
      RETURNING id`,
    [id, empresaId, userId, userNombre]
  );
  if (!rows[0]) throw new GastoError("Solo se pueden aprobar solicitudes pendientes.", 409);
  return (await getGasto(schema, empresaId, id))!.header;
}

/**
 * Decisión final de Directorio (etapa 2) sobre un gasto con visto bueno:
 * aprobar → 'aprobado' · rechazar → 'rechazado' (motivo OBLIGATORIO).
 * Además da por leídos los avisos de Directorio de ese gasto (ya no hay nada que decidir).
 */
export async function resolverGastoDirectorio(
  schemaRaw: string, empresaId: string, id: string, aprobar: boolean, motivo: string,
  userId: string | null, userNombre: string | null
): Promise<GastoRow> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const tG = quoteSchemaTable(schema, "gastos");
  const m = (motivo ?? "").trim();
  if (!aprobar && m.length < 3) throw new GastoError("Indicá el motivo del rechazo (mínimo 3 caracteres).");
  const { rows } = await pool().query<{ id: string }>(
    aprobar
      ? `UPDATE ${tG} SET estado='aprobado', aprobado_at = now(), aprobado_by = $3::uuid, aprobado_por = $4
          WHERE id = $1::uuid AND empresa_id = $2::uuid AND estado = 'borrador' AND preaprobado_at IS NOT NULL
          RETURNING id`
      : `UPDATE ${tG} SET estado='rechazado', rechazado_at = now(), rechazado_by = $3::uuid, rechazado_por = $4, motivo_rechazo = $5
          WHERE id = $1::uuid AND empresa_id = $2::uuid AND estado = 'borrador' AND preaprobado_at IS NOT NULL
          RETURNING id`,
    aprobar ? [id, empresaId, userId, userNombre] : [id, empresaId, userId, userNombre, m.slice(0, 500)]
  );
  if (!rows[0]) throw new GastoError("Este gasto ya fue resuelto o todavía no llegó a Directorio.", 409);
  try {
    await pool().query(
      `UPDATE ${quoteSchemaTable(schema, "usuario_notificaciones")} SET leida_at = now()
        WHERE empresa_id = $1::uuid AND leida_at IS NULL AND tipo = 'gasto_solicitud'
          AND metadata->>'gasto_id' = $2 AND metadata->>'etapa' = 'directorio'`,
      [empresaId, id]
    );
  } catch (e) {
    console.warn("[resolverGastoDirectorio] avisos", e instanceof Error ? e.message : e);
  }
  return (await getGasto(schema, empresaId, id))!.header;
}

/** Gastos con visto bueno que esperan a Directorio (más viejos primero). */
export async function listGastosEnDirectorio(schemaRaw: string, empresaId: string): Promise<GastoRow[]> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const tG = quoteSchemaTable(schema, "gastos");
  const tP = quoteSchemaTable(schema, "proveedores");
  const { rows } = await pool().query<GastoRow>(
    `SELECT ${HEADER_COLS} FROM ${tG} g LEFT JOIN ${tP} p ON p.id = g.proveedor_id ${joinCliente(schema)}
      WHERE g.empresa_id = $1::uuid AND g.estado = 'borrador' AND g.preaprobado_at IS NOT NULL
      ORDER BY g.preaprobado_at ASC LIMIT 50`,
    [empresaId]
  );
  return rows;
}

/**
 * Rechaza una solicitud (borrador → rechazado) con motivo OBLIGATORIO. No se borra:
 * queda registrada con quién la rechazó, cuándo y por qué (se ve en el reporte de Gastos).
 */
export async function rechazarSolicitudGasto(
  schemaRaw: string, empresaId: string, id: string, motivo: string,
  userId: string | null, userNombre: string | null
): Promise<GastoRow> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const m = (motivo ?? "").trim();
  if (m.length < 3) throw new GastoError("Indicá el motivo del rechazo (mínimo 3 caracteres).");
  const tG = quoteSchemaTable(schema, "gastos");
  const { rows } = await pool().query<{ id: string }>(
    `UPDATE ${tG} SET estado='rechazado', rechazado_at = now(), rechazado_by = $3::uuid, rechazado_por = $4, motivo_rechazo = $5
      WHERE id = $1::uuid AND empresa_id = $2::uuid AND estado = 'borrador' AND preaprobado_at IS NULL
      RETURNING id`,
    [id, empresaId, userId, userNombre, m.slice(0, 500)]
  );
  if (!rows[0]) throw new GastoError("Solo se pueden rechazar solicitudes pendientes.", 409);
  return (await getGasto(schema, empresaId, id))!.header;
}

export interface GastoVencimientoRow {
  id: string;
  categoria: string | null;
  descripcion: string | null;
  total: string | number | null;
  fecha_vencimiento: string | null;
  estado: string;
}

/** "Hoy" / "ahora" en hora Paraguay (los gastos usan fechas de calendario PY). */
const HOY_PY = `(now() AT TIME ZONE 'America/Asuncion')::date`;
const AHORA_PY = `(now() AT TIME ZONE 'America/Asuncion')`;

/** Gastos mensuales que vencen hoy (o vencidos en los últimos 30 días) y siguen activos — para el pop-up al login. */
export async function listGastosVencenHoy(schemaRaw: string, empresaId: string): Promise<GastoVencimientoRow[]> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const tG = quoteSchemaTable(schema, "gastos");
  const { rows } = await pool().query<GastoVencimientoRow>(
    `SELECT id, categoria, descripcion, total, fecha_vencimiento, estado
       FROM ${tG}
      WHERE empresa_id = $1::uuid AND estado IN ('aprobado','borrador')
        AND recurrente = true AND baja_at IS NULL AND fecha_vencimiento IS NOT NULL
        AND fecha_vencimiento <= ${HOY_PY}
        AND fecha_vencimiento >= ${HOY_PY} - 30
      ORDER BY fecha_vencimiento ASC`,
    [empresaId]
  );
  return rows;
}

/**
 * Gastos mensuales que vencen dentro de 2 días y aún no se avisaron — para el cron.
 * Los marca (vencimiento_aviso_at) y los devuelve para notificar. `dryRun` solo lista.
 */
export async function marcarYListarVencimientos(schemaRaw: string, empresaId: string, dryRun = false): Promise<GastoVencimientoRow[]> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const tG = quoteSchemaTable(schema, "gastos");
  // Avisa 2 días antes, a la hora elegida (hora_aviso, default 08:00), hora PY.
  // Se dispara desde ese momento hasta el día del vencimiento (si el cron se atrasó).
  const filtro = `
    empresa_id = $1::uuid AND estado IN ('aprobado','borrador')
    AND recurrente = true AND baja_at IS NULL AND fecha_vencimiento IS NOT NULL
    AND vencimiento_aviso_at IS NULL
    AND fecha_vencimiento >= ${HOY_PY}
    AND ((fecha_vencimiento - 2) + COALESCE(hora_aviso, '08:00'::time)) <= ${AHORA_PY}`;
  // Gastos mensuales por día del mes: cuando el vencimiento ya pasó, se corre al mes
  // siguiente y se rearma el aviso (así avisa TODOS los meses, no una sola vez).
  if (!dryRun) {
    await pool().query(
      `UPDATE ${tG} SET fecha_vencimiento = ${sqlProximoVencimiento("dia_vencimiento")}, vencimiento_aviso_at = NULL
        WHERE empresa_id = $1::uuid AND estado IN ('aprobado','borrador') AND recurrente = true AND baja_at IS NULL
          AND dia_vencimiento IS NOT NULL AND fecha_vencimiento < ${HOY_PY}`,
      [empresaId]
    );
  }
  if (dryRun) {
    const { rows } = await pool().query<GastoVencimientoRow>(
      `SELECT id, categoria, descripcion, total, fecha_vencimiento, estado FROM ${tG} WHERE ${filtro} ORDER BY fecha_vencimiento ASC`,
      [empresaId]
    );
    return rows;
  }
  const { rows } = await pool().query<GastoVencimientoRow>(
    `WITH cand AS (
        SELECT id FROM ${tG} WHERE ${filtro} FOR UPDATE SKIP LOCKED
     )
     UPDATE ${tG} g SET vencimiento_aviso_at = now()
       FROM cand WHERE g.id = cand.id
     RETURNING g.id, g.categoria, g.descripcion, g.total, g.fecha_vencimiento, g.estado`,
    [empresaId]
  );
  return rows;
}

// ============================================================================
// GASTOS MENSUALES — un gasto por mes, con su propia aprobación.
// El gasto mensual aprobado queda como "plantilla". El día de cada vencimiento nace
// el gasto de ESE mes (borrador, enlazado por gasto_origen_id + periodo) y recorre el
// flujo normal: visto bueno del encargado → Directorio. Aprobar el alta NO es pagar:
// todos los vencimientos (también el primero) se revisan y aprueban uno por uno.
// ============================================================================

/** Días antes del vencimiento en que nace el pago del mes (para que haya tiempo de aprobarlo). */
const DIAS_ANTES_PAGO_MES = 2;

export interface GastoMesGenerado {
  id: string;
  categoria: string | null;
  descripcion: string | null;
  total: string | number | null;
  fecha_vencimiento: string | null;
  periodo: string | null;
}

/**
 * Crea el gasto del mes de cada gasto mensual aprobado que vence en 2 días o menos (desde
 * la hora de aviso), así hay tiempo de revisarlo y aprobarlo antes de que venza. Idempotente: un solo gasto por mensual y por mes (índice único).
 * Nace con el monto del último mes aprobado (o el de la plantilla). `dryRun` solo lista.
 * Llamar ANTES de marcarYListarVencimientos (que corre el vencimiento al mes siguiente).
 */
export async function generarGastosDelMes(schemaRaw: string, empresaId: string, dryRun = false, cotizacionHoy: number | null = null): Promise<GastoMesGenerado[]> {
  // Cotización del día (Gs por US$ 1). Sin ella, los gastos en dólares nacen con la del mes anterior.
  const cot = cotizacionHoy != null && Number.isFinite(cotizacionHoy) && cotizacionHoy > 0 ? cotizacionHoy : null;
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const tG = quoteSchemaTable(schema, "gastos");
  const plantillas = `
    SELECT g.*, date_trunc('month', g.fecha_vencimiento)::date AS per
      FROM ${tG} g
     WHERE g.empresa_id = $1::uuid AND g.estado = 'aprobado' AND g.recurrente = true
       AND g.gasto_origen_id IS NULL AND g.baja_at IS NULL
       AND g.dia_vencimiento IS NOT NULL AND g.fecha_vencimiento IS NOT NULL
       AND (g.fecha_vencimiento - ${DIAS_ANTES_PAGO_MES}) <= ${HOY_PY}
       AND ((g.fecha_vencimiento - ${DIAS_ANTES_PAGO_MES}) + COALESCE(g.hora_aviso, '08:00'::time)) <= ${AHORA_PY}
       AND NOT EXISTS (SELECT 1 FROM ${tG} c WHERE c.gasto_origen_id = g.id AND c.periodo = date_trunc('month', g.fecha_vencimiento)::date)`;
  if (dryRun) {
    const { rows } = await pool().query<GastoMesGenerado>(
      `SELECT p.id, p.categoria, p.descripcion, p.total, p.fecha_vencimiento, to_char(p.per, 'YYYY-MM') AS periodo FROM (${plantillas}) p`,
      [empresaId]
    );
    return rows;
  }
  // u = último mes aprobado de ese mensual: de ahí sale el monto con el que nace el mes nuevo.
  const de = (col: string) => `CASE WHEN u.id IS NOT NULL THEN u.${col} ELSE p.${col} END`;
  // Gastos en dólares: el mes nace valuado con la cotización de HOY (misma cuenta que calcSolicitudGs).
  const enUsd = `(${de("moneda")} = 'USD' AND $2::numeric > 0 AND ${de("monto_origen")} > 0)`;
  const baseHoy = `round(${de("monto_origen")} * $2::numeric)`;
  const totalHoy = `(CASE WHEN ${de("internacional")} THEN round(${baseHoy} * ${1 + INTERES_INTERNACIONAL}) ELSE ${baseHoy} END + COALESCE(${de("costo_envio")}, 0))`;
  const cambio = `CASE WHEN ${enUsd} THEN $2::numeric ELSE ${de("tipo_cambio")} END`;
  const total = `CASE WHEN ${enUsd} THEN ${totalHoy} ELSE ${de("total")} END`;
  const { rows } = await pool().query<GastoMesGenerado>(
    `INSERT INTO ${tG}
       (empresa_id, estado, tipo, recurrente, frecuencia, categoria, descripcion,
        metodo_pago, moneda, tipo_cambio, internacional, monto_origen,
        fecha_vencimiento, subtotal, monto_iva, total, monto, fecha, solicitado_by, solicitado_por,
        cliente_id, proveedor_id, transf_banco, transf_cuenta, transf_titular, transf_documento, transf_alias,
        gasto_origen_id, periodo, costo_envio)
     SELECT p.empresa_id, 'borrador', p.tipo, false, NULL, p.categoria, p.descripcion,
            p.metodo_pago, ${de("moneda")}, ${cambio}, ${de("internacional")}, ${de("monto_origen")},
            p.fecha_vencimiento, ${total}, 0, ${total}, ${total}, ${HOY_PY}, p.solicitado_by, p.solicitado_por,
            p.cliente_id, p.proveedor_id, p.transf_banco, p.transf_cuenta, p.transf_titular, p.transf_documento, p.transf_alias,
            p.id, p.per, ${de("costo_envio")}
       FROM (${plantillas}) p
       LEFT JOIN LATERAL (
         SELECT c.id, c.moneda, c.tipo_cambio, c.internacional, c.monto_origen, c.total, c.costo_envio
           FROM ${tG} c WHERE c.gasto_origen_id = p.id AND c.estado = 'aprobado'
          ORDER BY c.periodo DESC LIMIT 1
       ) u ON true
     ON CONFLICT (gasto_origen_id, periodo) WHERE gasto_origen_id IS NOT NULL DO NOTHING
     RETURNING id, categoria, descripcion, total, fecha_vencimiento, to_char(periodo, 'YYYY-MM') AS periodo`,
    [empresaId, cot]
  );
  return rows;
}

/**
 * Revalúa con la cotización de HOY los gastos del mes en dólares que todavía nadie revisó
 * (pendientes, sin visto bueno): así el monto en Gs acompaña al dólar día a día hasta que se
 * aprueban. Lo ya revisado, aprobado o rechazado no se toca. Devuelve cuántos cambió.
 */
export async function revaluarGastosUsdPendientes(schemaRaw: string, empresaId: string, cotizacionHoy: number): Promise<number> {
  if (!(Number.isFinite(cotizacionHoy) && cotizacionHoy > 0)) return 0;
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const tG = quoteSchemaTable(schema, "gastos");
  const base = `round(monto_origen * $2::numeric)`;
  const total = `(CASE WHEN internacional THEN round(${base} * ${1 + INTERES_INTERNACIONAL}) ELSE ${base} END + COALESCE(costo_envio, 0))`;
  const r = await pool().query(
    `UPDATE ${tG} SET tipo_cambio = $2::numeric, subtotal = ${total}, total = ${total}, monto = ${total}
      WHERE empresa_id = $1::uuid AND estado = 'borrador' AND gasto_origen_id IS NOT NULL
        AND preaprobado_at IS NULL AND moneda = 'USD' AND monto_origen > 0
        AND tipo_cambio IS DISTINCT FROM $2::numeric`,
    [empresaId, cotizacionHoy]
  );
  return r.rowCount ?? 0;
}

/**
 * Historial de un gasto mensual: la solicitud original (primer pago) y el gasto de cada
 * mes, del más nuevo al más viejo. Acepta el id del mensual o el de cualquiera de sus meses.
 */
export async function listHistorialGastoMensual(schemaRaw: string, empresaId: string, id: string): Promise<{ origen_id: string; gastos: GastoRow[] } | null> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const tG = quoteSchemaTable(schema, "gastos");
  const tP = quoteSchemaTable(schema, "proveedores");
  const { rows: o } = await pool().query<{ origen: string }>(
    `SELECT COALESCE(gasto_origen_id, id)::text AS origen FROM ${tG} WHERE id = $1::uuid AND empresa_id = $2::uuid`,
    [id, empresaId]
  );
  if (!o[0]) return null;
  const { rows } = await pool().query<GastoRow>(
    `SELECT ${HEADER_COLS} FROM ${tG} g LEFT JOIN ${tP} p ON p.id = g.proveedor_id ${joinCliente(schema)}
      WHERE g.empresa_id = $1::uuid AND (g.id = $2::uuid OR g.gasto_origen_id = $2::uuid)
      ORDER BY (g.gasto_origen_id IS NULL) ASC, g.periodo DESC
      LIMIT 240`,
    [empresaId, o[0].origen]
  );
  return { origen_id: o[0].origen, gastos: rows };
}

/**
 * Da de baja (o reactiva) un gasto mensual: de baja no se vuelve a pedir en los meses
 * siguientes; lo ya aprobado queda en el historial. Al reactivar, el vencimiento pasa al próximo.
 */
export async function bajaGastoMensual(
  schemaRaw: string, empresaId: string, id: string, reactivar: boolean,
  userId: string | null, userNombre: string | null
): Promise<GastoRow> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const tG = quoteSchemaTable(schema, "gastos");
  const { rows } = await pool().query<{ id: string }>(
    reactivar
      ? `UPDATE ${tG} SET baja_at = NULL, baja_by = NULL, baja_por = NULL, vencimiento_aviso_at = NULL,
                fecha_vencimiento = CASE WHEN dia_vencimiento IS NULL THEN fecha_vencimiento ELSE ${sqlProximoVencimiento("dia_vencimiento")} END
          WHERE id = $1::uuid AND empresa_id = $2::uuid AND recurrente = true AND gasto_origen_id IS NULL AND baja_at IS NOT NULL
          RETURNING id`
      : `UPDATE ${tG} SET baja_at = now(), baja_by = $3::uuid, baja_por = $4
          WHERE id = $1::uuid AND empresa_id = $2::uuid AND recurrente = true AND gasto_origen_id IS NULL
            AND baja_at IS NULL AND estado = 'aprobado'
          RETURNING id`,
    reactivar ? [id, empresaId] : [id, empresaId, userId, userNombre]
  );
  if (!rows[0]) throw new GastoError(reactivar ? "Este gasto mensual no está dado de baja." : "Solo se puede dar de baja un gasto mensual aprobado.", 409);
  return (await getGasto(schema, empresaId, id))!.header;
}

/** Anota la factura subida en el gasto (o reemplaza la anterior): archivo, quién y cuándo. */
export async function guardarFacturaGasto(
  schemaRaw: string, empresaId: string, id: string,
  f: { path: string; nombre: string; mime: string; userId: string | null; userNombre: string | null }
): Promise<GastoRow> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const tG = quoteSchemaTable(schema, "gastos");
  const { rows } = await pool().query<{ id: string }>(
    `UPDATE ${tG} SET factura_path = $3, factura_nombre = $4, factura_mime = $5,
            factura_subida_at = now(), factura_subida_by = $6::uuid, factura_subida_por = $7
      WHERE id = $1::uuid AND empresa_id = $2::uuid AND estado <> 'anulado'
      RETURNING id`,
    [id, empresaId, f.path, f.nombre, f.mime, f.userId, f.userNombre]
  );
  if (!rows[0]) throw new GastoError("No se pudo guardar la factura en este gasto.", 409);
  return (await getGasto(schema, empresaId, id))!.header;
}

export async function anularGasto(schemaRaw: string, empresaId: string, id: string, motivo: string, userId: string | null): Promise<GastoRow> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  if (!motivo || motivo.trim().length < 3) throw new GastoError("El motivo de anulación es obligatorio (mín. 3 caracteres).");
  const tG = quoteSchemaTable(schema, "gastos");
  const tA = quoteSchemaTable(schema, "asientos_contables");
  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const { rows } = await client.query<{ estado: string; estado_contable: string; asiento_contable_id: string | null; numero: string | null }>(
      `SELECT estado, estado_contable, asiento_contable_id, numero FROM ${tG} WHERE id = $1::uuid AND empresa_id = $2::uuid FOR UPDATE`,
      [id, empresaId]
    );
    if (!rows[0]) throw new GastoError("Documento no encontrado.", 404);
    if (rows[0].estado !== "confirmado") throw new GastoError("Solo se pueden anular documentos confirmados.", 409);

    let estadoContable = "no_contabilizado";
    // Reversión contable: crea un asiento inverso y marca el original como revertido.
    if (rows[0].estado_contable === "contabilizado" && rows[0].asiento_contable_id) {
      const orig = await getAsientoConDetalles(client, schema, empresaId, rows[0].asiento_contable_id);
      if (orig) {
        const revLineas = orig.detalles.map((d) => ({
          cuenta_contable_id: d.cuenta_contable_id,
          proveedor_id: d.proveedor_id ?? null,
          descripcion: `Reversión: ${d.descripcion ?? ""}`.trim(),
          debe: Number(d.haber) || 0,
          haber: Number(d.debe) || 0,
          documento_tipo: d.documento_tipo ?? null,
          documento_id: d.documento_id ?? null,
        }));
        const rev = await generarAsientoEnTx(client, schema, empresaId, {
          origen_tipo: "reversion", origen_id: id, evento_origen: "reversion",
          fecha_contable: String(orig.cabecera.fecha_contable).slice(0, 10),
          glosa: `Reversión Gasto y Servicio ${rows[0].numero ?? ""}`.trim(),
          moneda: orig.cabecera.moneda, tipo_cambio: Number(orig.cabecera.tipo_cambio) || 1,
          lineas: revLineas, createdBy: userId, asiento_original_id: rows[0].asiento_contable_id,
        });
        await client.query(
          `UPDATE ${tA} SET estado='revertido', asiento_reversion_id = $2::uuid WHERE id = $1::uuid`,
          [rows[0].asiento_contable_id, rev.id]
        );
        estadoContable = "revertido";
      }
    }

    await client.query(
      `UPDATE ${tG} SET estado='anulado', estado_contable = $5, anulado_at = now(), anulado_by = $3::uuid, motivo_anulacion = $4
        WHERE id = $1::uuid AND empresa_id = $2::uuid`,
      [id, empresaId, userId, motivo.trim(), estadoContable]
    );
    await client.query("COMMIT");
    const full = await getGasto(schema, empresaId, id);
    return full!.header;
  } catch (e) {
    await client.query("ROLLBACK").catch(() => null);
    throw e instanceof ContabilidadError ? new GastoError(e.message, e.status) : e;
  } finally {
    client.release();
  }
}

