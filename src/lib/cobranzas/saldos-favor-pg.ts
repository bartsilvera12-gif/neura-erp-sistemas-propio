import "server-only";
import { getChatPostgresPool, quoteSchemaTable } from "@/lib/supabase/chat-pg-pool";
import { assertAllowedChatDataSchema } from "@/lib/supabase/chat-data-schema";
import { getConfigContable, generarAsientoEnTx, getAsientoConDetalles, ContabilidadError, type AsientoLineaInput } from "@/lib/contabilidad/asientos-pg";
import { clienteDisplayNameSql } from "@/lib/clientes/display-name";
import { evaluarAnulacionFactura } from "@/lib/facturacion/anulacion-rules";
import { TZ_PY } from "@/lib/format/hora-py";

/**
 * Saldo a favor de clientes.
 *
 * Nace al ANULAR una factura que ya tiene pagos: en vez de revertir el cobro, la plata
 * queda a favor del cliente (cuenta contable de Anticipos de Clientes) con su origen
 * (método, fecha, número de operación). Después se APLICA a otras facturas, por el total
 * o por una parte, sin volver a tocar el banco:
 *   - generar (pago ya en Anticipos)      → sin asiento (la plata ya está ahí).
 *   - generar (pago contra Clientes/CxC)  → Debe Clientes / Haber Anticipos.
 *   - aplicar a factura con asiento       → Debe Anticipos / Haber Clientes.
 *   - aplicar a factura sin asiento       → sin asiento; el pago nuevo queda como anticipo
 *     y se reclasifica solo cuando se aprueba el DTE (igual que cualquier cobro).
 * El pago de origen queda 'revertido' (no cuenta como cobrado de la factura anulada); lo
 * cobrado se cuenta en la factura donde se aplica, con el pago nuevo (método saldo_favor).
 */

export class SaldoFavorError extends Error {
  status: number;
  constructor(message: string, status = 400) { super(message); this.status = status; }
}

function pool() {
  const p = getChatPostgresPool();
  if (!p) throw new Error("Pool no disponible.");
  return p;
}

function hoyPY(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ_PY, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

const monedaAsiento = (m: string) => (m === "USD" ? "USD" : "PYG");

export interface Actor {
  /** Id del usuario en el catálogo del ERP (auditoría de asientos y créditos). */
  catalogId: string | null;
  /** Id de auth (para `facturas.anulado_por` y el historial del cliente). */
  authUserId: string | null;
  email: string | null;
}

// ── Consulta previa a anular ────────────────────────────────────────────────

export interface PagoActivo {
  id: string; monto: number; fecha_pago: string | null; metodo_pago: string; referencia: string | null;
  banco_origen: string | null;
}
export interface InfoAnulacion {
  estado: string; numero_factura: string; moneda: string; estado_sifen: string | null;
  pagos: PagoActivo[]; total_pagado: number; tiene_cliente: boolean;
  /** Motivo por el que no se puede anular aunque el pago quede a favor (SIFEN), o null. */
  bloqueo: string | null;
}

/** Qué pagos vigentes tiene la factura y si se puede anular dejándolos a favor. */
export async function infoAnulacionFactura(schemaRaw: string, empresaId: string, facturaId: string): Promise<InfoAnulacion | null> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const tF = quoteSchemaTable(schema, "facturas");
  const tFE = quoteSchemaTable(schema, "factura_electronica");
  const tP = quoteSchemaTable(schema, "pagos");
  const tC = quoteSchemaTable(schema, "cobros_pendientes");
  const { rows: fr } = await pool().query<{ estado: string; numero_factura: string; moneda: string; cliente_id: string | null; estado_sifen: string | null }>(
    `SELECT f.estado, f.numero_factura, f.moneda, f.cliente_id,
            (SELECT fe.estado_sifen FROM ${tFE} fe WHERE fe.factura_id=f.id AND fe.empresa_id=f.empresa_id LIMIT 1) AS estado_sifen
       FROM ${tF} f WHERE f.id=$1::uuid AND f.empresa_id=$2::uuid`, [facturaId, empresaId]
  );
  const f = fr[0];
  if (!f) return null;
  const { rows: pr } = await pool().query<{ id: string; monto: string; fecha_pago: string | null; metodo_pago: string | null; referencia: string | null; banco_origen: string | null }>(
    `SELECT p.id, p.monto, to_char(p.fecha_pago,'YYYY-MM-DD') AS fecha_pago, p.metodo_pago, p.referencia, c.banco_origen
       FROM ${tP} p LEFT JOIN ${tC} c ON c.id = p.cobro_pendiente_id
      WHERE p.factura_id=$1::uuid AND p.empresa_id=$2::uuid AND p.estado_contable <> 'revertido'
      ORDER BY p.fecha_pago, p.created_at`, [facturaId, empresaId]
  );
  const pagos = pr.map((p) => ({ id: p.id, monto: Number(p.monto), fecha_pago: p.fecha_pago, metodo_pago: p.metodo_pago ?? "efectivo", referencia: p.referencia, banco_origen: p.banco_origen }));
  // Reglas SIFEN de siempre, sin contar los pagos (acá justamente se resuelven).
  const decision = evaluarAnulacionFactura({ estadoFactura: f.estado, pagosCount: 0, estadoSifen: f.estado_sifen });
  return {
    estado: f.estado, numero_factura: f.numero_factura, moneda: f.moneda, estado_sifen: f.estado_sifen,
    pagos, total_pagado: pagos.reduce((s, p) => s + p.monto, 0), tiene_cliente: !!f.cliente_id,
    bloqueo: decision.puede_anular ? null : decision.motivo_bloqueo,
  };
}

// ── Anular factura dejando los pagos como saldo a favor ─────────────────────

export interface AnularConSaldoResult { saldo_generado: number; creditos: number; asiento_reversion_venta_id: string | null; cliente_id: string }

/**
 * Anula la factura y deja sus pagos vigentes como saldo a favor del cliente. Atómico:
 * créditos + (si hace falta) asiento Clientes→Anticipos + reversión del asiento de venta
 * + pagos de origen 'revertido' + factura 'Anulado' + historial del cliente.
 */
export async function anularFacturaConSaldoFavor(schemaRaw: string, empresaId: string, facturaId: string, motivoRaw: string, actor: Actor): Promise<AnularConSaldoResult> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const motivo = String(motivoRaw ?? "").trim();
  if (motivo.length < 5) throw new SaldoFavorError("El motivo es obligatorio (mínimo 5 caracteres).");
  const tF = quoteSchemaTable(schema, "facturas");
  const tFE = quoteSchemaTable(schema, "factura_electronica");
  const tP = quoteSchemaTable(schema, "pagos");
  const tC = quoteSchemaTable(schema, "cobros_pendientes");
  const tS = quoteSchemaTable(schema, "saldos_favor");
  const tA = quoteSchemaTable(schema, "asientos_contables");
  const tH = quoteSchemaTable(schema, "cliente_historial");
  const config = await getConfigContable(schema, empresaId);
  const hoy = hoyPY();

  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const { rows: fr } = await client.query<{ estado: string; saldo: string; monto: string; moneda: string; numero_factura: string; cliente_id: string | null; estado_contable: string; asiento_contable_id: string | null }>(
      `SELECT estado, saldo, monto, moneda, numero_factura, cliente_id, estado_contable, asiento_contable_id
         FROM ${tF} WHERE id=$1::uuid AND empresa_id=$2::uuid FOR UPDATE`, [facturaId, empresaId]
    );
    const f = fr[0];
    if (!f) throw new SaldoFavorError("Factura no encontrada.", 404);
    if (!f.cliente_id) throw new SaldoFavorError("La factura no tiene cliente: no se puede dejar un saldo a favor.");

    const { rows: fe } = await client.query<{ estado_sifen: string | null }>(
      `SELECT estado_sifen FROM ${tFE} WHERE factura_id=$1::uuid AND empresa_id=$2::uuid LIMIT 1`, [facturaId, empresaId]
    );
    const estadoSifen = fe[0]?.estado_sifen ?? null;
    const decision = evaluarAnulacionFactura({ estadoFactura: f.estado, pagosCount: 0, estadoSifen });
    if (!decision.puede_anular) throw new SaldoFavorError(decision.motivo_bloqueo, 409);

    const { rows: pagos } = await client.query<{ id: string; monto: string; fecha_pago: string | null; metodo_pago: string | null; referencia: string | null; estado_contable: string; es_anticipo: boolean; cobro_pendiente_id: string | null }>(
      `SELECT id, monto, to_char(fecha_pago,'YYYY-MM-DD') AS fecha_pago, metodo_pago, referencia, estado_contable, es_anticipo, cobro_pendiente_id
         FROM ${tP} WHERE factura_id=$1::uuid AND empresa_id=$2::uuid AND estado_contable <> 'revertido'
        ORDER BY fecha_pago, created_at FOR UPDATE`, [facturaId, empresaId]
    );
    if (pagos.length === 0) throw new SaldoFavorError("La factura no tiene pagos vigentes para dejar a favor.", 409);

    let total = 0;
    const origenes: { monto: number; metodo: string; fecha: string | null; referencia: string | null }[] = [];
    for (const p of pagos) {
      const monto = Number(p.monto);
      if (!(monto > 0)) continue;
      let enAnticipos = false;
      if (p.estado_contable === "contabilizado") {
        enAnticipos = true;
        if (!p.es_anticipo) {
          // El cobro bajó la cuenta del cliente: se devuelve a Clientes y pasa a Anticipos.
          if (!config?.cuenta_clientes_id || !config?.cuenta_anticipos_clientes_id) {
            throw new ContabilidadError("Faltan las cuentas de Clientes/Anticipos en Configuración Contable.");
          }
          const lineas: AsientoLineaInput[] = [
            { cuenta_contable_id: config.cuenta_clientes_id, descripcion: "Clientes / CxC", debe: monto, haber: 0, documento_tipo: "cobro", documento_id: p.id },
            { cuenta_contable_id: config.cuenta_anticipos_clientes_id, descripcion: "Saldo a favor del cliente", debe: 0, haber: monto, documento_tipo: "cobro", documento_id: p.id },
          ];
          await generarAsientoEnTx(client, schema, empresaId, {
            origen_tipo: "reclasificacion_anticipo", origen_id: p.id, evento_origen: "saldo_favor_generado",
            fecha_contable: hoy, glosa: `Saldo a favor por anulación de ${f.numero_factura}`,
            moneda: monedaAsiento(f.moneda), tipo_cambio: 1, lineas, createdBy: actor.catalogId,
          });
        }
      }
      let banco: string | null = null, titular: string | null = null;
      if (p.cobro_pendiente_id) {
        const { rows: cr } = await client.query<{ banco_origen: string; titular: string }>(
          `SELECT banco_origen, titular FROM ${tC} WHERE id=$1::uuid AND empresa_id=$2::uuid`, [p.cobro_pendiente_id, empresaId]
        );
        banco = cr[0]?.banco_origen ?? null; titular = cr[0]?.titular ?? null;
      }
      await client.query(
        `INSERT INTO ${tS} (empresa_id, cliente_id, monto, saldo, moneda, en_anticipos, factura_origen_id, pago_origen_id,
           cobro_pendiente_id, metodo_pago, fecha_pago, referencia, banco_origen, titular, motivo, created_by)
         VALUES ($1::uuid,$2::uuid,$3::numeric,$3::numeric,$4,$5::boolean,$6::uuid,$7::uuid,$8::uuid,$9,$10::date,$11,$12,$13,$14,$15::uuid)`,
        [empresaId, f.cliente_id, monto, f.moneda === "USD" ? "USD" : "GS", enAnticipos, facturaId, p.id,
         p.cobro_pendiente_id, p.metodo_pago, p.fecha_pago, p.referencia, banco, titular, motivo, actor.catalogId]
      );
      // El pago de origen deja de contar como cobrado de esta factura.
      await client.query(`UPDATE ${tP} SET estado_contable='revertido', es_anticipo=false WHERE id=$1::uuid AND empresa_id=$2::uuid`, [p.id, empresaId]);
      total += monto;
      origenes.push({ monto, metodo: p.metodo_pago ?? "efectivo", fecha: p.fecha_pago, referencia: p.referencia });
    }
    if (!(total > 0)) throw new SaldoFavorError("Los pagos de la factura no tienen monto para dejar a favor.", 409);

    // Reversión del asiento de la venta (solo si la factura llegó a contabilizarse).
    let reversionVentaId: string | null = null;
    if (f.estado_contable === "contabilizado" && f.asiento_contable_id) {
      const orig = await getAsientoConDetalles(client, schema, empresaId, f.asiento_contable_id);
      if (orig && orig.detalles.length > 0) {
        const lineas: AsientoLineaInput[] = orig.detalles.map((l) => ({
          cuenta_contable_id: l.cuenta_contable_id,
          descripcion: `Reversión: ${l.descripcion ?? ""}`.slice(0, 200),
          debe: Number(l.haber) || 0, haber: Number(l.debe) || 0,
          documento_tipo: "factura_venta", documento_id: facturaId,
        }));
        const asiento = await generarAsientoEnTx(client, schema, empresaId, {
          origen_tipo: "reversion", origen_id: facturaId, evento_origen: "factura_anulada",
          fecha_contable: hoy, glosa: `Reversión venta ${f.numero_factura} (factura anulada)`,
          moneda: monedaAsiento(f.moneda), tipo_cambio: 1, lineas, createdBy: actor.catalogId,
          asiento_original_id: f.asiento_contable_id,
        });
        reversionVentaId = asiento.id;
        await client.query(`UPDATE ${tA} SET estado='revertido', asiento_reversion_id=$3::uuid WHERE id=$1::uuid AND empresa_id=$2::uuid`,
          [f.asiento_contable_id, empresaId, asiento.id]);
      }
    }

    await client.query(
      `UPDATE ${tF} SET estado='Anulado', saldo=0, anulado_at=now(), anulado_por=$3::uuid, anulacion_motivo=$4,
              estado_contable = CASE WHEN $5::boolean THEN 'revertido' ELSE estado_contable END, updated_at=now()
        WHERE id=$1::uuid AND empresa_id=$2::uuid`,
      [facturaId, empresaId, actor.authUserId, motivo, reversionVentaId != null]
    );

    await client.query(
      `INSERT INTO ${tH} (empresa_id, cliente_id, tipo, accion, factura_id, creado_por_auth_user_id, creado_por_email, detalle)
       VALUES ($1::uuid,$2::uuid,'factura_anulada',$3,$4::uuid,$5::uuid,$6,$7::jsonb)`,
      [empresaId, f.cliente_id, `Anulación de factura ${f.numero_factura}: el pago quedó como saldo a favor`, facturaId,
       actor.authUserId, actor.email, JSON.stringify({
         evento: "factura_anulada_con_saldo_favor", factura_id: facturaId, numero_factura: f.numero_factura, motivo,
         monto_previo: Number(f.monto), saldo_previo: Number(f.saldo), estado_sifen_previo: estadoSifen,
         saldo_a_favor: total, pagos: origenes,
       })]
    );

    await client.query("COMMIT");
    return { saldo_generado: total, creditos: origenes.length, asiento_reversion_venta_id: reversionVentaId, cliente_id: f.cliente_id };
  } catch (e) {
    await client.query("ROLLBACK").catch(() => null);
    throw e;
  } finally {
    client.release();
  }
}

// ── Aplicar saldo a favor a una factura ─────────────────────────────────────

export interface AplicarResult { aplicado: number; saldo_factura: number; estado_factura: string; disponible_restante: number; pagos: string[] }

/**
 * Aplica saldo a favor del cliente a una factura pendiente (más antiguo primero).
 * `monto` null = todo lo que se pueda (el menor entre el saldo de la factura y lo disponible).
 * Nace un pago (método saldo_favor) por cada crédito usado: no se vuelve a ingresar banco.
 */
export async function aplicarSaldoFavor(
  schemaRaw: string, empresaId: string, facturaId: string, montoPedido: number | null, actor: Actor,
  opts: { automatica?: boolean } = {}
): Promise<AplicarResult> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const tF = quoteSchemaTable(schema, "facturas");
  const tP = quoteSchemaTable(schema, "pagos");
  const tS = quoteSchemaTable(schema, "saldos_favor");
  const tSA = quoteSchemaTable(schema, "saldos_favor_aplicaciones");
  const tH = quoteSchemaTable(schema, "cliente_historial");
  const config = await getConfigContable(schema, empresaId);
  const hoy = hoyPY();
  const automatica = opts.automatica === true;

  const client = await pool().connect();
  try {
    await client.query("BEGIN");
    const { rows: fr } = await client.query<{ estado: string; saldo: string; moneda: string; numero_factura: string; cliente_id: string | null; estado_contable: string }>(
      `SELECT estado, saldo, moneda, numero_factura, cliente_id, estado_contable
         FROM ${tF} WHERE id=$1::uuid AND empresa_id=$2::uuid FOR UPDATE`, [facturaId, empresaId]
    );
    const f = fr[0];
    if (!f) throw new SaldoFavorError("Factura no encontrada.", 404);
    if (["Anulado", "Corregida NC"].includes(f.estado)) throw new SaldoFavorError("La factura está anulada o corregida por NC.", 409);
    if (!f.cliente_id) throw new SaldoFavorError("La factura no tiene cliente.");
    const saldoFactura = Number(f.saldo);
    if (!(saldoFactura > 0)) throw new SaldoFavorError("La factura no tiene saldo pendiente.", 409);
    const moneda = f.moneda === "USD" ? "USD" : "GS";

    const { rows: creditos } = await client.query<{ id: string; saldo: string; en_anticipos: boolean; referencia: string | null }>(
      `SELECT id, saldo, en_anticipos, referencia FROM ${tS}
        WHERE empresa_id=$1::uuid AND cliente_id=$2::uuid AND moneda=$3 AND saldo > 0
        ORDER BY created_at, id FOR UPDATE`, [empresaId, f.cliente_id, moneda]
    );
    const disponible = creditos.reduce((s, c) => s + Number(c.saldo), 0);
    if (!(disponible > 0)) throw new SaldoFavorError("El cliente no tiene saldo a favor disponible.", 409);

    const monto = montoPedido == null ? Math.min(saldoFactura, disponible) : Number(montoPedido);
    if (!Number.isFinite(monto) || !(monto > 0)) throw new SaldoFavorError("El monto a aplicar debe ser mayor a 0.");
    if (monto > saldoFactura) throw new SaldoFavorError(`El monto (${monto}) supera el saldo de la factura (${saldoFactura}).`);
    if (monto > disponible) throw new SaldoFavorError(`El monto (${monto}) supera el saldo a favor disponible (${disponible}).`);

    const facturaContabilizada = f.estado_contable === "contabilizado";
    const pagosIds: string[] = [];
    let restante = monto;
    for (const c of creditos) {
      if (!(restante > 0)) break;
      const usar = Math.min(restante, Number(c.saldo));
      const esAnticipo = c.en_anticipos && !facturaContabilizada;
      const { rows: pr } = await client.query<{ id: string }>(
        `INSERT INTO ${tP} (empresa_id, factura_id, cliente_id, monto, fecha_pago, metodo_pago, referencia,
           es_anticipo, estado_contable, saldo_favor_id)
         VALUES ($1::uuid,$2::uuid,$3::uuid,$4::numeric,$5::date,'saldo_favor',$6,$7::boolean,$8,$9::uuid) RETURNING id`,
        [empresaId, facturaId, f.cliente_id, usar, hoy, c.referencia, esAnticipo,
         c.en_anticipos ? "contabilizado" : "no_contabilizado", c.id]
      );
      const pagoId = pr[0].id;
      let asientoId: string | null = null;
      if (c.en_anticipos && facturaContabilizada) {
        if (!config?.cuenta_anticipos_clientes_id || !config?.cuenta_clientes_id) {
          throw new ContabilidadError("Faltan las cuentas de Anticipos/Clientes en Configuración Contable.");
        }
        const lineas: AsientoLineaInput[] = [
          { cuenta_contable_id: config.cuenta_anticipos_clientes_id, descripcion: "Aplicación de saldo a favor", debe: usar, haber: 0, documento_tipo: "cobro", documento_id: pagoId },
          { cuenta_contable_id: config.cuenta_clientes_id, descripcion: "Clientes / CxC", debe: 0, haber: usar, documento_tipo: "cobro", documento_id: pagoId },
        ];
        const asiento = await generarAsientoEnTx(client, schema, empresaId, {
          origen_tipo: "reclasificacion_anticipo", origen_id: pagoId, evento_origen: "saldo_favor_aplicado",
          fecha_contable: hoy, glosa: `Aplicación saldo a favor ${f.numero_factura}`,
          moneda: monedaAsiento(f.moneda), tipo_cambio: 1, lineas, createdBy: actor.catalogId,
        });
        asientoId = asiento.id;
        await client.query(`UPDATE ${tP} SET asiento_contable_id=$3::uuid WHERE id=$1::uuid AND empresa_id=$2::uuid`, [pagoId, empresaId, asientoId]);
      }
      await client.query(
        `INSERT INTO ${tSA} (empresa_id, saldo_favor_id, factura_id, pago_id, monto, fecha, automatica, asiento_contable_id, created_by)
         VALUES ($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5::numeric,$6::date,$7::boolean,$8::uuid,$9::uuid)`,
        [empresaId, c.id, facturaId, pagoId, usar, hoy, automatica, asientoId, actor.catalogId]
      );
      await client.query(`UPDATE ${tS} SET saldo = saldo - $3::numeric WHERE id=$1::uuid AND empresa_id=$2::uuid`, [c.id, empresaId, usar]);
      pagosIds.push(pagoId);
      restante -= usar;
    }

    const nuevoSaldo = Math.max(0, saldoFactura - monto);
    const nuevoEstado = nuevoSaldo <= 0 ? "Pagado" : f.estado === "Vencido" ? "Vencido" : "Pendiente";
    await client.query(`UPDATE ${tF} SET saldo=$3::numeric, estado=$4, updated_at=now() WHERE id=$1::uuid AND empresa_id=$2::uuid`,
      [facturaId, empresaId, nuevoSaldo, nuevoEstado]);

    await client.query(
      `INSERT INTO ${tH} (empresa_id, cliente_id, tipo, accion, factura_id, creado_por_auth_user_id, creado_por_email, detalle)
       VALUES ($1::uuid,$2::uuid,'saldo_favor_aplicado',$3,$4::uuid,$5::uuid,$6,$7::jsonb)`,
      [empresaId, f.cliente_id,
       `Saldo a favor aplicado a ${f.numero_factura}${automatica ? " (automático al generar la factura)" : ""}`,
       facturaId, actor.authUserId, actor.email, JSON.stringify({
         evento: "saldo_favor_aplicado", factura_id: facturaId, numero_factura: f.numero_factura,
         monto, automatica, saldo_factura: nuevoSaldo, disponible_restante: disponible - monto,
       })]
    );

    await client.query("COMMIT");
    return { aplicado: monto, saldo_factura: nuevoSaldo, estado_factura: nuevoEstado, disponible_restante: disponible - monto, pagos: pagosIds };
  } catch (e) {
    await client.query("ROLLBACK").catch(() => null);
    throw e;
  } finally {
    client.release();
  }
}

// ── Descuento automático en facturas de suscripción pendientes ──────────────

export interface AutoAplicadoResult { facturas: number; aplicado: number; detalle: { factura_id: string; numero_factura: string; aplicado: number; saldo_factura: number }[] }

/**
 * Descuenta solo el saldo a favor del cliente de sus facturas de SUSCRIPCIÓN pendientes
 * (la que vence primero, primero). Si el saldo no alcanza para una factura, aplica lo que
 * queda y la factura sigue pendiente por la diferencia. Cada aplicación es su propia
 * transacción y queda registrada como automática. Nunca lanza: devuelve lo que pudo aplicar.
 */
export async function aplicarSaldoFavorAPendientes(schemaRaw: string, empresaId: string, clienteId: string, actor: Actor): Promise<AutoAplicadoResult> {
  const res: AutoAplicadoResult = { facturas: 0, aplicado: 0, detalle: [] };
  try {
    const schema = assertAllowedChatDataSchema(schemaRaw);
    const tF = quoteSchemaTable(schema, "facturas");
    const tS = quoteSchemaTable(schema, "saldos_favor");
    const { rows } = await pool().query<{ id: string; numero_factura: string }>(
      `SELECT f.id, f.numero_factura FROM ${tF} f
        WHERE f.empresa_id=$1::uuid AND f.cliente_id=$2::uuid AND f.saldo > 0
          AND f.estado IN ('Pendiente','Vencido')
          AND (f.tipo = 'suscripcion' OR f.suscripcion_id IS NOT NULL)
          AND EXISTS (SELECT 1 FROM ${tS} s WHERE s.empresa_id=f.empresa_id AND s.cliente_id=f.cliente_id AND s.moneda=f.moneda AND s.saldo > 0)
        ORDER BY f.fecha_vencimiento NULLS LAST, f.fecha, f.created_at`, [empresaId, clienteId]
    );
    for (const f of rows) {
      try {
        const r = await aplicarSaldoFavor(schema, empresaId, f.id, null, actor, { automatica: true });
        res.facturas++; res.aplicado += r.aplicado;
        res.detalle.push({ factura_id: f.id, numero_factura: f.numero_factura, aplicado: r.aplicado, saldo_factura: r.saldo_factura });
      } catch (e) {
        // Sin saldo en esa moneda (ya se agotó) u otra traba puntual: se sigue con la próxima.
        if (!(e instanceof SaldoFavorError)) console.error("[saldo a favor automático]", f.numero_factura, e instanceof Error ? e.message : e);
      }
    }
  } catch (e) {
    console.error("[saldo a favor automático]", e instanceof Error ? e.message : e);
  }
  return res;
}

// ── Lecturas ────────────────────────────────────────────────────────────────

export interface AplicacionRow { factura_id: string; numero_factura: string | null; monto: number; fecha: string; automatica: boolean }
export interface SaldoFavorRow {
  id: string; cliente_id: string; cliente_nombre?: string | null; monto: number; saldo: number; moneda: string;
  metodo_pago: string | null; fecha_pago: string | null; referencia: string | null; banco_origen: string | null; titular: string | null;
  factura_origen_id: string | null; numero_factura_origen: string | null; motivo: string | null; created_at: string;
  aplicaciones: AplicacionRow[];
}

/** Créditos de la empresa (o de un cliente), con su origen y sus aplicaciones. */
export async function listSaldosFavor(schemaRaw: string, empresaId: string, f: { clienteId?: string | null; soloDisponibles?: boolean } = {}): Promise<SaldoFavorRow[]> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const tS = quoteSchemaTable(schema, "saldos_favor");
  const tSA = quoteSchemaTable(schema, "saldos_favor_aplicaciones");
  const tF = quoteSchemaTable(schema, "facturas");
  const tCl = quoteSchemaTable(schema, "clientes");
  const params: unknown[] = [empresaId];
  const where = ["s.empresa_id = $1::uuid"];
  if (f.clienteId) { params.push(f.clienteId); where.push(`s.cliente_id = $${params.length}::uuid`); }
  if (f.soloDisponibles) where.push("s.saldo > 0");
  const { rows } = await pool().query<Omit<SaldoFavorRow, "aplicaciones" | "monto" | "saldo"> & { monto: string; saldo: string }>(
    `SELECT s.id, s.cliente_id, ${clienteDisplayNameSql("cl")} AS cliente_nombre, s.monto, s.saldo, s.moneda,
            s.metodo_pago, to_char(s.fecha_pago,'YYYY-MM-DD') AS fecha_pago, s.referencia, s.banco_origen, s.titular,
            s.factura_origen_id, fo.numero_factura AS numero_factura_origen, s.motivo, s.created_at
       FROM ${tS} s
       LEFT JOIN ${tCl} cl ON cl.id = s.cliente_id
       LEFT JOIN ${tF} fo ON fo.id = s.factura_origen_id
      WHERE ${where.join(" AND ")}
      ORDER BY (s.saldo > 0) DESC, s.created_at DESC LIMIT 500`, params
  );
  if (rows.length === 0) return [];
  const { rows: apl } = await pool().query<{ saldo_favor_id: string; factura_id: string; numero_factura: string | null; monto: string; fecha: string; automatica: boolean }>(
    `SELECT a.saldo_favor_id, a.factura_id, fa.numero_factura, a.monto, to_char(a.fecha,'YYYY-MM-DD') AS fecha, a.automatica
       FROM ${tSA} a LEFT JOIN ${tF} fa ON fa.id = a.factura_id
      WHERE a.empresa_id=$1::uuid AND a.saldo_favor_id = ANY($2::uuid[]) ORDER BY a.created_at`,
    [empresaId, rows.map((r) => r.id)]
  );
  const porCredito = new Map<string, AplicacionRow[]>();
  for (const a of apl) {
    const l = porCredito.get(a.saldo_favor_id) ?? [];
    l.push({ factura_id: a.factura_id, numero_factura: a.numero_factura, monto: Number(a.monto), fecha: a.fecha, automatica: a.automatica });
    porCredito.set(a.saldo_favor_id, l);
  }
  return rows.map((r) => ({ ...r, monto: Number(r.monto), saldo: Number(r.saldo), aplicaciones: porCredito.get(r.id) ?? [] }));
}

/** Clientes con saldo a favor disponible (para el descuento automático al generar facturas). */
export async function clientesConSaldoFavor(schemaRaw: string, empresaId: string): Promise<Set<string>> {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const tS = quoteSchemaTable(schema, "saldos_favor");
  const { rows } = await pool().query<{ cliente_id: string }>(
    `SELECT DISTINCT cliente_id FROM ${tS} WHERE empresa_id=$1::uuid AND saldo > 0`, [empresaId]
  );
  return new Set(rows.map((r) => r.cliente_id));
}
