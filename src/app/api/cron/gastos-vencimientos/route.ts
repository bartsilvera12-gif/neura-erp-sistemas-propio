import { NextRequest, NextResponse } from "next/server";
import { getChatPostgresPool } from "@/lib/supabase/chat-pg-pool";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { generarGastosDelMes, marcarYListarVencimientos, revaluarGastosUsdPendientes } from "@/lib/gastos/server/gastos-pg";
import { getCotizacionMercadoUSD } from "@/lib/cotizacion/mercado";
import { notificarRevisionMensualGasto, notificarVencimientoGasto } from "@/lib/gastos/solicitud-gasto-notificar";

export const runtime = "nodejs";

/**
 * Cron de VENCIMIENTOS de gastos mensuales. Protegido por `CRON_SECRET` (Bearer).
 * Dos días antes del vencimiento avisa (campanita) a Guillermo y Juliana. Idempotente:
 * cada gasto se avisa una sola vez (marca `vencimiento_aviso_at`).
 *
 * Programar: diario 08:00 PY (UTC-3) → 11:00 UTC → cron `0 11 * * *`.
 * `dryRun=1` → solo cuenta, no marca ni avisa.
 */
function isAuthorized(req: NextRequest): boolean {
  const expected = process.env.CRON_SECRET?.trim();
  if (!expected) return false;
  return (req.headers.get("authorization") ?? "") === `Bearer ${expected}`;
}
function parseBool(v: string | null): boolean {
  const s = (v ?? "").trim().toLowerCase();
  return s === "1" || s === "true" || s === "yes";
}

async function resolverEmpresaIds(): Promise<string[]> {
  const fromEnv = (process.env.FACTURACION_MENSUAL_EMPRESA_IDS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (fromEnv.length > 0) return fromEnv;
  const schemaRaw = (process.env.APP_DB_SCHEMA ?? "neura").trim();
  const schema = /^[a-z0-9_]+$/.test(schemaRaw) ? schemaRaw : "neura";
  const pool = getChatPostgresPool();
  if (!pool) return [];
  const r = await pool.query(`SELECT id::text AS id FROM "${schema}".empresas`);
  return (r.rows as Array<{ id: string }>).map((x) => x.id).filter(Boolean);
}

async function handle(req: NextRequest) {
  if (!isAuthorized(req)) return NextResponse.json({ ok: false, error: "no autorizado" }, { status: 401 });
  const dryRun = parseBool(new URL(req.url).searchParams.get("dryRun"));

  let empresaIds: string[];
  try { empresaIds = await resolverEmpresaIds(); }
  catch (e) { return NextResponse.json({ ok: false, error: `No se pudieron resolver empresas: ${e instanceof Error ? e.message : e}` }, { status: 500 }); }

  // Gastos 2.0 vive en el schema de la app (neura). Otras empresas del catálogo
  // resuelven a schemas con una tabla `gastos` vieja (sin `estado`): se omiten.
  const appSchemaRaw = (process.env.APP_DB_SCHEMA ?? "neura").trim();
  const appSchema = /^[a-z0-9_]+$/.test(appSchemaRaw) ? appSchemaRaw : "neura";

  // Cotización del día para valuar los gastos en dólares. Si la fuente falla (valor de
  // respaldo), no se revalúa nada: se sigue con la última cotización guardada.
  let cotHoy: number | null = null;
  try {
    const c = await getCotizacionMercadoUSD();
    if (!c.stale && c.venta > 0) cotHoy = c.venta;
  } catch { /* sin cotización: no se revalúa */ }

  let avisados = 0;
  let generados = 0;
  let revaluados = 0;
  const detalle: Array<{ empresa_id: string; avisos: number; error?: string }> = [];
  for (const empresaId of empresaIds) {
    try {
      const schema = await fetchDataSchemaForEmpresaId(empresaId);
      if (schema !== appSchema) continue; // solo el schema de la app
      // Primero el gasto del mes de cada mensual que venció hoy (nace pendiente de revisión);
      // después los avisos, que además corren el vencimiento al mes siguiente.
      // Los gastos en dólares que nadie revisó todavía siguen la cotización del día.
      if (!dryRun && cotHoy) revaluados += await revaluarGastosUsdPendientes(schema, empresaId, cotHoy);
      const delMes = await generarGastosDelMes(schema, empresaId, dryRun, cotHoy);
      if (!dryRun) {
        for (const g of delMes) {
          await notificarRevisionMensualGasto(empresaId, {
            gastoId: g.id, tipoGasto: g.categoria, descripcion: g.descripcion,
            totalGs: Number(g.total) || 0, periodo: g.periodo,
            fechaVencimiento: g.fecha_vencimiento ? String(g.fecha_vencimiento).slice(0, 10) : null,
          });
        }
      }
      generados += delMes.length;
      const rows = await marcarYListarVencimientos(schema, empresaId, dryRun);
      if (!dryRun) {
        for (const g of rows) {
          await notificarVencimientoGasto(empresaId, {
            gastoId: g.id,
            tipoGasto: g.categoria,
            descripcion: g.descripcion,
            totalGs: Number(g.total) || 0,
            fechaVencimiento: g.fecha_vencimiento ? String(g.fecha_vencimiento).slice(0, 10) : null,
          });
        }
      }
      avisados += rows.length;
      detalle.push({ empresa_id: empresaId.slice(0, 8), avisos: rows.length });
    } catch (e) {
      detalle.push({ empresa_id: empresaId.slice(0, 8), avisos: 0, error: e instanceof Error ? e.message : String(e) });
    }
  }

  return NextResponse.json({ ok: true, dry_run: dryRun, empresas: empresaIds.length, avisados, gastos_del_mes: generados, cotizacion_usd: cotHoy, revaluados_usd: revaluados, detalle });
}

export async function GET(req: NextRequest) { return handle(req); }
export async function POST(req: NextRequest) { return handle(req); }
