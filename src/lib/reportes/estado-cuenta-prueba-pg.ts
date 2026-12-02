import "server-only";
import { getChatPostgresPool, quoteSchemaTable } from "@/lib/supabase/chat-pg-pool";
import { assertAllowedChatDataSchema } from "@/lib/supabase/chat-data-schema";
import { clienteDisplayNameSql } from "@/lib/clientes/display-name";

/**
 * Estado de cuenta (PANTALLA DE PRUEBA) — solo lectura.
 *
 * Arma un libro único de movimientos de plata a partir de lo que ya existe en el ERP:
 *   · cobros (pagos de clientes)
 *   · movimientos de caja que no vienen de un cobro
 *   · gastos aprobados (por fecha de aprobación: el ERP todavía no registra el pago)
 *   · pagos a proveedores (por cada medio de pago) y compras al contado
 * y los agrupa por "cuenta" según el medio de pago (Banco / Efectivo / Tarjeta / Otros),
 * porque el ERP todavía no tiene cuentas bancarias propias cargadas.
 *
 * El saldo de apertura es el acumulado del sistema antes de la fecha "desde".
 * No escribe nada ni toca el estado de cuenta existente.
 */

const TZ = "America/Asuncion";

function pool() {
  const p = getChatPostgresPool();
  if (!p) throw new Error("Pool no disponible.");
  return p;
}

export type CuentaEC = "Banco" | "Efectivo" | "Tarjeta" | "Otros";
export type TipoMovEC = "cobro" | "caja" | "gasto" | "pago_proveedor" | "compra";

export type MovimientoEC = {
  id: string;
  fecha: string; // YYYY-MM-DD
  tipo: TipoMovEC;
  cuenta: CuentaEC;
  medio: string | null;
  detalle: string;
  contraparte: string | null;
  referencia: string | null;
  ingreso: number;
  egreso: number;
  link: string | null;
};

export type SaldoCuentaEC = { cuenta: CuentaEC; apertura: number; ingresos: number; egresos: number; cierre: number; movimientos: number };

/** Medio de pago (texto libre) → cuenta. */
function cuentaSql(col: string): string {
  const c = `lower(coalesce(${col}, ''))`;
  return `CASE
    WHEN ${c} LIKE '%efectivo%' THEN 'Efectivo'
    WHEN ${c} LIKE '%transfer%' OR ${c} LIKE '%banc%' OR ${c} LIKE '%deposit%' OR ${c} LIKE '%depósit%'
      OR ${c} LIKE '%debito%' OR ${c} LIKE '%débito%' OR ${c} LIKE '%cheque%' OR ${c} LIKE '%qr%' THEN 'Banco'
    WHEN ${c} LIKE '%tarjeta%' OR ${c} LIKE '%credito%' OR ${c} LIKE '%crédito%' THEN 'Tarjeta'
    ELSE 'Otros' END`;
}

/** CTE con todos los movimientos de plata de la empresa ($1), sin filtro de fecha. */
function libroSql(schema: string): string {
  const t = (n: string) => quoteSchemaTable(schema, n);
  return `
    libro AS (
      SELECT 'cobro-' || p.id::text AS id, p.fecha_pago::date AS fecha, 'cobro'::text AS tipo,
             ${cuentaSql("p.metodo_pago")} AS cuenta,
             COALESCE(p.metodo_pago, '') || CASE WHEN NULLIF(btrim(cp.banco_origen), '') IS NOT NULL THEN ' · ' || btrim(cp.banco_origen) ELSE '' END AS medio,
             CASE WHEN p.es_anticipo THEN 'Anticipo de cliente'
                  WHEN f.numero_factura IS NOT NULL THEN 'Cobro factura ' || f.numero_factura
                  ELSE 'Cobro' END AS detalle,
             CASE WHEN cl.id IS NULL THEN NULL ELSE ${clienteDisplayNameSql("cl")} END AS contraparte,
             COALESCE(NULLIF(btrim(cp.numero_operacion), ''), NULLIF(btrim(p.referencia), '')) AS referencia,
             p.monto::numeric AS ingreso, 0::numeric AS egreso,
             CASE WHEN p.factura_id IS NOT NULL THEN '/facturas/' || p.factura_id::text END AS link
        FROM ${t("pagos")} p
        LEFT JOIN ${t("facturas")} f ON f.id = p.factura_id
        LEFT JOIN ${t("clientes")} cl ON cl.id = COALESCE(p.cliente_id, f.cliente_id)
        LEFT JOIN ${t("cobros_pendientes")} cp ON cp.id = p.cobro_pendiente_id
       WHERE p.empresa_id = $1::uuid

      UNION ALL
      SELECT 'caja-' || m.id::text, (m.created_at AT TIME ZONE '${TZ}')::date, 'caja',
             ${cuentaSql("m.medio_pago")}, m.medio_pago,
             COALESCE(NULLIF(btrim(m.concepto), ''), 'Movimiento de caja'),
             NULL, NULLIF(btrim(COALESCE(m.numero, m.referencia)), ''),
             CASE WHEN lower(m.tipo) = 'ingreso' THEN m.monto ELSE 0 END::numeric,
             CASE WHEN lower(m.tipo) = 'egreso' THEN m.monto ELSE 0 END::numeric,
             NULL
        FROM ${t("caja_movimientos")} m
       WHERE m.empresa_id = $1::uuid AND m.anulado_at IS NULL AND m.pago_id IS NULL
         AND lower(m.tipo) IN ('ingreso', 'egreso')

      UNION ALL
      SELECT 'gasto-' || g.id::text, COALESCE((g.aprobado_at AT TIME ZONE '${TZ}')::date, g.fecha), 'gasto',
             ${cuentaSql("g.metodo_pago")}, g.metodo_pago,
             'Gasto · ' || COALESCE(NULLIF(btrim(g.categoria), ''), 'sin tipo')
               || CASE WHEN NULLIF(btrim(g.descripcion), '') IS NOT NULL THEN ' — ' || btrim(g.descripcion) ELSE '' END,
             CASE WHEN cg.id IS NULL THEN NULL ELSE ${clienteDisplayNameSql("cg")} END,
             NULLIF(btrim(g.numero_comprobante), ''),
             0::numeric, COALESCE(g.total, g.monto, 0)::numeric,
             '/gastos?ver=' || g.id::text
        FROM ${t("gastos")} g
        LEFT JOIN ${t("clientes")} cg ON cg.id = g.cliente_id
       WHERE g.empresa_id = $1::uuid AND COALESCE(g.estado, '') NOT IN ('borrador', 'anulado', 'rechazado')

      UNION ALL
      SELECT 'pagoprov-' || pm.id::text, pp.fecha::date, 'pago_proveedor',
             ${cuentaSql("pm.metodo")}, pm.metodo,
             'Pago a proveedor' || CASE WHEN pp.numero IS NOT NULL THEN ' ' || pp.numero ELSE '' END,
             pr.nombre, NULLIF(btrim(pm.referencia), ''),
             0::numeric, pm.monto::numeric, NULL
        FROM ${t("pagos_proveedores")} pp
        JOIN ${t("pagos_proveedores_medios")} pm ON pm.pago_id = pp.id
        LEFT JOIN ${t("proveedores")} pr ON pr.id = pp.proveedor_id
       WHERE pp.empresa_id = $1::uuid AND pp.anulado_at IS NULL AND COALESCE(pp.estado, '') <> 'anulado'

      UNION ALL
      SELECT 'compra-' || c.id::text, (c.fecha AT TIME ZONE '${TZ}')::date, 'compra',
             'Otros', 'contado',
             'Compra al contado' || CASE WHEN c.numero_control IS NOT NULL THEN ' ' || c.numero_control ELSE '' END,
             c.proveedor_nombre, NULLIF(btrim(c.numero_comprobante), ''),
             0::numeric, c.total::numeric, NULL
        FROM ${t("compras")} c
       WHERE c.empresa_id = $1::uuid AND c.anulado_at IS NULL
         AND COALESCE(c.estado, '') NOT IN ('anulada', 'anulado') AND lower(COALESCE(c.tipo_pago, '')) = 'contado'
    )`;
}

const n = (v: unknown) => { const x = Number(v); return Number.isFinite(x) ? Math.round(x) : 0; };
const ymd = (v: unknown) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v ?? "").slice(0, 10));

export async function getEstadoCuentaPrueba(schemaRaw: string, empresaId: string, desde: string, hasta: string) {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const t = (name: string) => quoteSchemaTable(schema, name);
  const db = pool();

  const [saldosQ, movsQ, cobrarQ, cobrarTopQ, pagarQ, gastosPendQ, mensualesQ, salariosQ] = await Promise.all([
    db.query(
      `WITH ${libroSql(schema)}
       SELECT cuenta,
              COALESCE(SUM(ingreso - egreso) FILTER (WHERE fecha < $2::date), 0) AS apertura,
              COALESCE(SUM(ingreso) FILTER (WHERE fecha >= $2::date AND fecha <= $3::date), 0) AS ingresos,
              COALESCE(SUM(egreso) FILTER (WHERE fecha >= $2::date AND fecha <= $3::date), 0) AS egresos,
              COUNT(*) FILTER (WHERE fecha >= $2::date AND fecha <= $3::date) AS movimientos
         FROM libro WHERE fecha <= $3::date GROUP BY cuenta`,
      [empresaId, desde, hasta]
    ),
    db.query(
      `WITH ${libroSql(schema)}
       SELECT id, fecha::text AS fecha, tipo, cuenta, medio, detalle, contraparte, referencia, ingreso, egreso, link
         FROM libro WHERE fecha >= $2::date AND fecha <= $3::date
        ORDER BY fecha ASC, id ASC LIMIT 3000`,
      [empresaId, desde, hasta]
    ),
    db.query(
      `SELECT COALESCE(SUM(f.saldo), 0) AS total, COUNT(*) AS cantidad,
              COALESCE(SUM(f.saldo) FILTER (WHERE f.fecha_vencimiento < (now() AT TIME ZONE '${TZ}')::date), 0) AS vencido,
              COUNT(*) FILTER (WHERE f.fecha_vencimiento < (now() AT TIME ZONE '${TZ}')::date) AS vencidas,
              -- Reparto según cuándo vence (si no tiene vencimiento, por fecha de emisión) respecto del período.
              COALESCE(SUM(f.saldo) FILTER (WHERE COALESCE(f.fecha_vencimiento, f.fecha) < $2::date), 0) AS de_antes,
              COUNT(*) FILTER (WHERE COALESCE(f.fecha_vencimiento, f.fecha) < $2::date) AS de_antes_n,
              COALESCE(SUM(f.saldo) FILTER (WHERE COALESCE(f.fecha_vencimiento, f.fecha) BETWEEN $2::date AND $3::date), 0) AS del_periodo,
              COUNT(*) FILTER (WHERE COALESCE(f.fecha_vencimiento, f.fecha) BETWEEN $2::date AND $3::date) AS del_periodo_n,
              COALESCE(SUM(f.saldo) FILTER (WHERE COALESCE(f.fecha_vencimiento, f.fecha) > $3::date), 0) AS despues,
              COUNT(*) FILTER (WHERE COALESCE(f.fecha_vencimiento, f.fecha) > $3::date) AS despues_n
         FROM ${t("facturas")} f
         LEFT JOIN ${t("clientes")} cl ON cl.id = f.cliente_id
        WHERE f.empresa_id = $1::uuid AND f.saldo > 0 AND f.estado <> 'Anulado' AND COALESCE(cl.estado, '') <> 'inactivo'`,
      [empresaId, desde, hasta]
    ),
    db.query(
      `WITH d AS (
         SELECT f.cliente_id, f.saldo,
                COALESCE(NULLIF(lower(btrim(cl.tipo_servicio_cliente)), ''), 'sin tipo') AS tipo,
                (now() AT TIME ZONE '${TZ}')::date - f.fecha_vencimiento AS dias
           FROM ${t("facturas")} f
           LEFT JOIN ${t("clientes")} cl ON cl.id = f.cliente_id
          WHERE f.empresa_id = $1::uuid AND f.saldo > 0 AND f.estado <> 'Anulado' AND COALESCE(cl.estado, '') <> 'inactivo'
       )
       SELECT 'tipo' AS dim, tipo AS clave, COUNT(*) AS facturas, COUNT(DISTINCT cliente_id) AS clientes,
              SUM(saldo) AS total, COALESCE(SUM(saldo) FILTER (WHERE dias > 0), 0) AS vencido
         FROM d GROUP BY tipo
       UNION ALL
       SELECT 'antiguedad', CASE WHEN dias IS NULL OR dias <= 0 THEN '0' WHEN dias <= 30 THEN '1' WHEN dias <= 60 THEN '2' WHEN dias <= 90 THEN '3' ELSE '4' END AS clave,
              COUNT(*), COUNT(DISTINCT cliente_id), SUM(saldo), COALESCE(SUM(saldo) FILTER (WHERE dias > 0), 0)
         FROM d GROUP BY 2`,
      [empresaId]
    ),
    db.query(
      `SELECT c.id, c.numero_control, c.proveedor_nombre, (c.fecha AT TIME ZONE '${TZ}')::date::text AS fecha,
              ((c.fecha AT TIME ZONE '${TZ}')::date + COALESCE(c.plazo_dias, 0))::text AS vence,
              c.total - COALESCE((SELECT SUM(a.monto) FROM ${t("pagos_proveedores_aplicaciones")} a
                                   JOIN ${t("pagos_proveedores")} pp ON pp.id = a.pago_id
                                  WHERE a.compra_id = c.id AND pp.anulado_at IS NULL), 0) AS saldo
         FROM ${t("compras")} c
        WHERE c.empresa_id = $1::uuid AND c.anulado_at IS NULL
          AND COALESCE(c.estado, '') NOT IN ('anulada', 'anulado') AND lower(COALESCE(c.tipo_pago, '')) = 'credito'
        ORDER BY c.fecha ASC LIMIT 200`,
      [empresaId]
    ),
    db.query(
      `SELECT COALESCE(SUM(COALESCE(total, monto, 0)), 0) AS total, COUNT(*) AS cantidad,
              COUNT(*) FILTER (WHERE preaprobado_at IS NOT NULL) AS en_directorio
         FROM ${t("gastos")} WHERE empresa_id = $1::uuid AND estado = 'borrador'`,
      [empresaId]
    ),
    db.query(
      `SELECT COALESCE(SUM(COALESCE(total, monto, 0)), 0) AS total, COUNT(*) AS cantidad,
              -- Los que ya figuran como egreso dentro del período (para no restarlos dos veces).
              COALESCE(SUM(COALESCE(total, monto, 0)) FILTER (
                WHERE COALESCE((aprobado_at AT TIME ZONE '${TZ}')::date, fecha) BETWEEN $2::date AND $3::date), 0) AS en_periodo
         FROM ${t("gastos")} WHERE empresa_id = $1::uuid AND estado = 'aprobado' AND recurrente IS TRUE`,
      [empresaId, desde, hasta]
    ),
    // Salarios: salario base de los usuarios activos (lo que se carga en la ficha del usuario).
    db.query(
      `SELECT COALESCE(SUM(salario_base), 0) AS total,
              COUNT(*) FILTER (WHERE COALESCE(salario_base, 0) > 0) AS con_salario,
              COUNT(*) FILTER (WHERE COALESCE(salario_base, 0) <= 0) AS sin_salario
         FROM ${t("usuarios")} WHERE empresa_id = $1::uuid AND COALESCE(estado, 'activo') = 'activo'`,
      [empresaId]
    ),
  ]);

  const ORDEN: CuentaEC[] = ["Banco", "Efectivo", "Tarjeta", "Otros"];
  const cuentas: SaldoCuentaEC[] = ORDEN.map((c) => {
    const r = saldosQ.rows.find((x) => x.cuenta === c);
    const apertura = n(r?.apertura), ingresos = n(r?.ingresos), egresos = n(r?.egresos);
    return { cuenta: c, apertura, ingresos, egresos, cierre: apertura + ingresos - egresos, movimientos: n(r?.movimientos) };
  }).filter((c) => c.apertura !== 0 || c.ingresos !== 0 || c.egresos !== 0 || c.cuenta === "Banco" || c.cuenta === "Efectivo");

  const total = cuentas.reduce(
    (s, c) => ({ apertura: s.apertura + c.apertura, ingresos: s.ingresos + c.ingresos, egresos: s.egresos + c.egresos, cierre: s.cierre + c.cierre }),
    { apertura: 0, ingresos: 0, egresos: 0, cierre: 0 }
  );

  const movimientos: MovimientoEC[] = movsQ.rows.map((r) => ({
    id: String(r.id), fecha: ymd(r.fecha), tipo: r.tipo as TipoMovEC, cuenta: r.cuenta as CuentaEC,
    medio: r.medio ?? null, detalle: String(r.detalle ?? ""), contraparte: r.contraparte ?? null,
    referencia: r.referencia ?? null, ingreso: n(r.ingreso), egreso: n(r.egreso), link: r.link ?? null,
  }));

  const porPagarFilas = pagarQ.rows.map((r) => ({
    id: String(r.id), numero: r.numero_control ?? null, proveedor: r.proveedor_nombre ?? "—", fecha: ymd(r.fecha), vence: ymd(r.vence), saldo: n(r.saldo),
  })).filter((r) => r.saldo > 0);

  const cq = cobrarQ.rows[0] ?? {};
  const sumaPagar = (f: (v: string) => boolean) => porPagarFilas.filter((r) => f(r.vence)).reduce((s, r) => s + r.saldo, 0);
  const gastosPend = n(gastosPendQ.rows[0]?.total);
  // Lo comprometido repartido según cuándo vence respecto del período elegido.
  const reparto = {
    cobrar: { de_antes: n(cq.de_antes), de_antes_n: n(cq.de_antes_n), del_periodo: n(cq.del_periodo), del_periodo_n: n(cq.del_periodo_n), despues: n(cq.despues), despues_n: n(cq.despues_n) },
    // Los gastos por aprobar se cuentan en el período: son pedidos en curso.
    pagar: { de_antes: sumaPagar((v) => v < desde), del_periodo: sumaPagar((v) => v >= desde && v <= hasta) + gastosPend, despues: sumaPagar((v) => v > hasta) },
  };
  const porCobrar = { total: n(cobrarQ.rows[0]?.total), cantidad: n(cobrarQ.rows[0]?.cantidad), vencido: n(cobrarQ.rows[0]?.vencido), vencidas: n(cobrarQ.rows[0]?.vencidas),
    por_tipo: cobrarTopQ.rows.filter((r) => r.dim === "tipo")
      .map((r) => ({ tipo: String(r.clave), facturas: n(r.facturas), clientes: n(r.clientes), total: n(r.total), vencido: n(r.vencido) }))
      .sort((a, b) => b.total - a.total),
    por_antiguedad: ["0", "1", "2", "3", "4"].map((k) => {
      const r = cobrarTopQ.rows.find((x) => x.dim === "antiguedad" && String(x.clave) === k);
      return { tramo: k, facturas: n(r?.facturas), total: n(r?.total) };
    }) };
  const porPagar = { total: porPagarFilas.reduce((s, r) => s + r.saldo, 0), cantidad: porPagarFilas.length, top: porPagarFilas.slice(0, 8) };
  const gastosPorAprobar = { total: n(gastosPendQ.rows[0]?.total), cantidad: n(gastosPendQ.rows[0]?.cantidad), en_directorio: n(gastosPendQ.rows[0]?.en_directorio) };
  const gastosMensuales = { total: n(mensualesQ.rows[0]?.total), cantidad: n(mensualesQ.rows[0]?.cantidad), en_periodo: n(mensualesQ.rows[0]?.en_periodo) };

  const salarios = { total: n(salariosQ.rows[0]?.total), con_salario: n(salariosQ.rows[0]?.con_salario), sin_salario: n(salariosQ.rows[0]?.sin_salario) };

  return {
    periodo: { desde, hasta },
    costo_mensual: { total: salarios.total + gastosMensuales.total, salarios, gastos_mensuales: gastosMensuales },
    cuentas,
    total,
    movimientos,
    truncado: movsQ.rows.length >= 3000,
    comprometido: {
      por_cobrar: porCobrar,
      por_pagar: porPagar,
      gastos_por_aprobar: gastosPorAprobar,
      gastos_mensuales: gastosMensuales,
      reparto,
      proyeccion: total.cierre + porCobrar.total - porPagar.total - gastosPorAprobar.total,
    },
  };
}

/** Egresos e ingresos por Banco del período, para cruzarlos contra el extracto. */
export async function getMovimientosParaCruce(schemaRaw: string, empresaId: string, desde: string, hasta: string) {
  const schema = assertAllowedChatDataSchema(schemaRaw);
  const { rows } = await pool().query(
    `WITH ${libroSql(schema)}
     SELECT id, fecha::text AS fecha, tipo, cuenta, medio, detalle, contraparte, referencia, ingreso, egreso, link
       FROM libro WHERE fecha >= $2::date AND fecha <= $3::date AND cuenta <> 'Efectivo'
      ORDER BY fecha ASC, id ASC LIMIT 5000`,
    [empresaId, desde, hasta]
  );
  return rows.map((r): MovimientoEC => ({
    id: String(r.id), fecha: ymd(r.fecha), tipo: r.tipo as TipoMovEC, cuenta: r.cuenta as CuentaEC,
    medio: r.medio ?? null, detalle: String(r.detalle ?? ""), contraparte: r.contraparte ?? null,
    referencia: r.referencia ?? null, ingreso: n(r.ingreso), egreso: n(r.egreso), link: r.link ?? null,
  }));
}
