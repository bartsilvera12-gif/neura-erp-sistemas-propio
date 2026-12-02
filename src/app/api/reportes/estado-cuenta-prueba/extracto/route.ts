import { NextRequest, NextResponse } from "next/server";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { successResponse, errorResponse } from "@/lib/api/response";
import { requireModulosApiAccess } from "@/lib/contabilidad/contabilidad-auth";
import { extraerTransacciones, type ExtractoTx } from "@/lib/cobranzas/extracto-conciliacion";
import { getMovimientosParaCruce, type MovimientoEC } from "@/lib/reportes/estado-cuenta-prueba-pg";

export const runtime = "nodejs";
export const maxDuration = 120;

const MAX_BYTES = 15 * 1024 * 1024;
const EXT_OK = /\.(pdf|xlsx|xls|csv)$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TOL_MONTO = 1;
const TOL_DIAS = 5;

const normRef = (s: string | null | undefined) => String(s ?? "").replace(/[\s.\-/]/g, "").toLowerCase();
function dias(a: string | null, b: string | null): number {
  if (!a || !b) return 0;
  const x = Date.parse(a), y = Date.parse(b);
  return Number.isNaN(x) || Number.isNaN(y) ? 0 : Math.abs(x - y) / 86400000;
}

type Par = { sistema: MovimientoEC; banco: ExtractoTx };

/** Cruza movimientos del sistema contra los del extracto: primero por referencia, después por monto + fecha cercana. */
function cruzar(sistema: MovimientoEC[], banco: ExtractoTx[], monto: (m: MovimientoEC) => number) {
  const usados = new Set<number>();
  const conciliados: Par[] = [];
  const soloSistema: MovimientoEC[] = [];
  for (const m of sistema) {
    const ref = normRef(m.referencia);
    const refOk = ref.length >= 5 && !/^(.)\1*$/.test(ref);
    let i = -1;
    if (refOk) {
      i = banco.findIndex((b, k) => {
        if (usados.has(k)) return false;
        const r = normRef(b.referencia);
        return r.length >= 5 && (r === ref || r.includes(ref) || ref.includes(r)) && Math.abs(b.monto - monto(m)) <= TOL_MONTO;
      });
    }
    if (i < 0) i = banco.findIndex((b, k) => !usados.has(k) && Math.abs(b.monto - monto(m)) <= TOL_MONTO && dias(b.fecha, m.fecha) <= TOL_DIAS);
    if (i >= 0) { usados.add(i); conciliados.push({ sistema: m, banco: banco[i] }); }
    else soloSistema.push(m);
  }
  return { conciliados, soloSistema, soloBanco: banco.filter((_, k) => !usados.has(k)) };
}

const suma = (xs: number[]) => Math.round(xs.reduce((s, x) => s + x, 0));

/**
 * POST /api/reportes/estado-cuenta-prueba/extracto
 * multipart: file (extracto PDF/Excel/CSV) + desde + hasta.
 * Compara lo que el sistema dice que entró y salió (sin efectivo) contra los créditos y
 * débitos del extracto. Solo lectura: no guarda el extracto ni modifica nada.
 */
export async function POST(request: NextRequest) {
  const auth = await requireModulosApiAccess(request, ["reportes"], "Reportes");
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  try {
    const form = await request.formData();
    const file = form.get("file");
    const desde = String(form.get("desde") ?? "");
    const hasta = String(form.get("hasta") ?? "");
    if (!DATE_RE.test(desde) || !DATE_RE.test(hasta) || desde > hasta) return NextResponse.json(errorResponse("Rango de fechas inválido"), { status: 400 });
    if (!(file instanceof File) || file.size === 0) return NextResponse.json(errorResponse("Subí el extracto (PDF o Excel)"), { status: 400 });
    if (!EXT_OK.test(file.name || "")) return NextResponse.json(errorResponse("El archivo debe ser PDF, Excel (.xlsx/.xls) o CSV"), { status: 400 });
    if (file.size > MAX_BYTES) return NextResponse.json(errorResponse("El archivo supera el límite de 15 MB"), { status: 400 });

    let extracto;
    try {
      extracto = await extraerTransacciones(Buffer.from(await file.arrayBuffer()), file.name || "extracto.pdf");
    } catch (e) {
      const raw = e instanceof Error ? e.message : "Error al analizar el archivo";
      const saturado = (e as { status?: number })?.status === 529 || /overloaded/i.test(raw);
      console.error("[estado-cuenta-prueba/extracto] extract", raw.slice(0, 200));
      return NextResponse.json(
        errorResponse(saturado ? "El servicio de IA está saturado en este momento. Probá de nuevo en unos segundos." : `No se pudo leer el extracto: ${raw}`),
        { status: 422 }
      );
    }

    // Solo los movimientos del extracto que caen dentro del período elegido.
    const enRango = extracto.transacciones.filter((t) => !t.fecha || (t.fecha >= desde && t.fecha <= hasta));
    const fueraDeRango = extracto.transacciones.length - enRango.length;
    const creditos = enRango.filter((t) => t.tipo === "credito");
    const debitos = enRango.filter((t) => t.tipo === "debito");

    const schema = await fetchDataSchemaForEmpresaId(auth.empresaId);
    const movs = await getMovimientosParaCruce(schema, auth.empresaId, desde, hasta);
    const ingresosSis = movs.filter((m) => m.ingreso > 0);
    const egresosSis = movs.filter((m) => m.egreso > 0);

    const ing = cruzar(ingresosSis, creditos, (m) => m.ingreso);
    const egr = cruzar(egresosSis, debitos, (m) => m.egreso);

    const totalIngSis = suma(ingresosSis.map((m) => m.ingreso));
    const totalEgrSis = suma(egresosSis.map((m) => m.egreso));
    const totalCred = suma(creditos.map((t) => t.monto));
    const totalDeb = suma(debitos.map((t) => t.monto));

    return NextResponse.json(successResponse({
      archivo: file.name,
      via: extracto.via,
      banco: extracto.banco,
      moneda: extracto.moneda,
      fuera_de_rango: fueraDeRango,
      ingresos: {
        sistema: totalIngSis, banco: totalCred, diferencia: totalCred - totalIngSis,
        conciliados: ing.conciliados.length, monto_conciliado: suma(ing.conciliados.map((p) => p.sistema.ingreso)),
        solo_sistema: ing.soloSistema, solo_banco: ing.soloBanco,
      },
      egresos: {
        sistema: totalEgrSis, banco: totalDeb, diferencia: totalDeb - totalEgrSis,
        conciliados: egr.conciliados.length, monto_conciliado: suma(egr.conciliados.map((p) => p.sistema.egreso)),
        solo_sistema: egr.soloSistema, solo_banco: egr.soloBanco,
      },
    }));
  } catch (e) {
    console.error("[estado-cuenta-prueba/extracto]", e instanceof Error ? e.message : e);
    return NextResponse.json(errorResponse("No se pudo analizar el extracto."), { status: 500 });
  }
}
