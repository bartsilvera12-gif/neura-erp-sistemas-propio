"use client";

/**
 * Gastos 2.0 — vista "Gastos mensuales": un renglón por cada gasto mensual aprobado, con
 * cómo va el mes actual, los últimos meses y lo pagado hasta ahora. Tocar el renglón abre
 * el detalle (y de ahí el historial completo).
 */
import { useEffect, useMemo, useState } from "react";
import { esAltaMensual, nombrePeriodo, type Gasto } from "@/lib/gastos/actions";
import { getCotizacionMercado } from "@/lib/gastos/servicios-client";
import { estadoGasto } from "./DetalleGasto";

const gs = (n: number) => `₲ ${Math.round(n).toLocaleString("es-PY")}`;
const usd = (n: number) => `US$ ${n.toLocaleString("es-PY", { maximumFractionDigits: 2 })}`;
const esUsd = (g: Gasto) => g.moneda === "USD" && (g.monto_origen ?? 0) > 0;
/**
 * Lo que cuesta HOY un gasto mensual: los que están en dólares se valúan con la cotización
 * del día (misma cuenta que el servidor: ×cotización, +10 % si es internacional, + delivery).
 * Sin cotización, o si está en guaraníes, vale el monto guardado.
 */
function valorHoy(g: Gasto, cot: number | null): number {
  if (!cot || !esUsd(g)) return g.total ?? g.monto ?? 0;
  const base = Math.round((g.monto_origen ?? 0) * cot);
  return (g.internacional ? Math.round(base * 1.1) : base) + (g.costo_envio ?? 0);
}
const fecha = (s?: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s ?? "");
  return m ? `${m[3]}/${m[2]}` : "—";
};
/** Mes actual en Paraguay, 'YYYY-MM'. */
function mesActualPy(): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Asuncion", year: "numeric", month: "2-digit" }).formatToParts(new Date());
  return `${p.find((x) => x.type === "year")?.value}-${p.find((x) => x.type === "month")?.value}`;
}

/** Color del mes según cómo terminó (o va). */
const CHIP: Record<string, string> = {
  aprobado: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  rechazado: "bg-rose-50 text-rose-600 ring-rose-200",
  directorio: "bg-sky-50 text-sky-700 ring-sky-200",
  pendiente: "bg-amber-50 text-amber-700 ring-amber-200",
};
const claveMes = (g: Gasto) => (g.estado === "aprobado" ? "aprobado" : g.estado === "rechazado" ? "rechazado" : g.preaprobado_at ? "directorio" : "pendiente");
const TEXTO_MES: Record<string, string> = { aprobado: "Pagado", rechazado: "Rechazado", directorio: "En Directorio", pendiente: "Por revisar" };

type Fila = { alta: Gasto; meses: Gasto[]; actual: Gasto | null; pagado: number; pagos: number; orden: number };

export default function GastosMensualesVista({ gastos, loading, busqueda, puedeAprobar, esDirectorio, onVer, onRevisar }: {
  gastos: Gasto[]; loading: boolean; busqueda: string;
  puedeAprobar: boolean; esDirectorio: boolean;
  /** Abre el detalle (con el historial completo). */
  onVer: (g: Gasto) => void;
  /** Abre la revisión del gasto del mes (visto bueno del encargado). */
  onRevisar: (id: string) => void;
}) {
  const mes = mesActualPy();
  // Cotización del día, para mostrar cuánto cuestan hoy los gastos en dólares.
  const [cot, setCot] = useState<number | null>(null);
  useEffect(() => {
    let vivo = true;
    getCotizacionMercado().then((r) => { if (vivo && r.ok && !r.data.stale && r.data.venta > 0) setCot(r.data.venta); }).catch(() => {});
    return () => { vivo = false; };
  }, []);
  const filas = useMemo<Fila[]>(() => {
    const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
    const palabras = norm(busqueda.trim()).split(/\s+/).filter(Boolean);
    const porOrigen = new Map<string, Gasto[]>();
    for (const g of gastos) {
      if (!g.gasto_origen_id) continue;
      const l = porOrigen.get(g.gasto_origen_id) ?? [];
      l.push(g);
      porOrigen.set(g.gasto_origen_id, l);
    }
    return gastos
      .filter((g) => esAltaMensual(g) && g.estado === "aprobado")
      .filter((g) => {
        if (!palabras.length) return true;
        const t = norm([g.categoria, g.descripcion, g.proveedor_nombre, g.cliente_nombre, g.solicitado_por].filter(Boolean).join(" "));
        return palabras.every((p) => t.includes(p));
      })
      .map((alta) => {
        const meses = (porOrigen.get(alta.id) ?? []).slice().sort((a, b) => String(a.periodo ?? "").localeCompare(String(b.periodo ?? "")));
        const actual = meses.find((m) => m.periodo === mes) ?? null;
        const ok = meses.filter((m) => m.estado === "aprobado");
        // Primero lo que espera una decisión; después lo que falta vencer (por fecha); lo pagado; las bajas al final.
        const orden = alta.baja_at ? 3 : actual && actual.estado === "borrador" ? 0 : actual ? 2 : 1;
        return { alta, meses, actual, pagado: ok.reduce((s, m) => s + (m.total ?? m.monto ?? 0), 0), pagos: ok.length, orden };
      })
      .sort((a, b) => a.orden - b.orden || String(a.alta.fecha_vencimiento ?? "").localeCompare(String(b.alta.fecha_vencimiento ?? "")));
  }, [gastos, busqueda, mes]);

  const activos = filas.filter((t) => !t.alta.baja_at);
  const totalMensual = activos.reduce((s, t) => s + valorHoy(t.alta, cot), 0);
  const hayUsd = filas.some((t) => esUsd(t.alta));
  const pagadosMes = filas.filter((t) => t.actual?.estado === "aprobado");
  const pagadoMes = pagadosMes.reduce((s, t) => s + (t.actual?.total ?? t.actual?.monto ?? 0), 0);
  const porDecidir = filas.filter((t) => t.actual?.estado === "borrador").length;

  return (
    <div className="space-y-3">
      {/* Resumen en una línea. */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-slate-500">
        <span><b className="tabular-nums text-slate-800">{activos.length}</b> activos · <b className="tabular-nums text-slate-800">{gs(totalMensual)}</b> por mes</span>
        <span>Pagado en {nombrePeriodo(mes)}: <b className="tabular-nums text-slate-800">{gs(pagadoMes)}</b> <span className="text-slate-400">({pagadosMes.length} de {activos.length})</span></span>
        {hayUsd && cot ? <span title="Los gastos en dólares se muestran con la cotización de mercado de hoy. Lo ya pagado queda con la cotización del día en que se aprobó.">Dólar hoy: <b className="tabular-nums text-slate-800">{gs(cot)}</b></span> : null}
        {porDecidir > 0 ? <span className="rounded-full bg-amber-50 px-2.5 py-0.5 font-semibold text-amber-700 ring-1 ring-amber-200">{porDecidir} {porDecidir === 1 ? "espera" : "esperan"} una decisión</span> : null}
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-sm">
            <thead className="border-b border-slate-200 bg-gradient-to-r from-[#4FAEB2]/10 to-transparent text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left">Gasto</th>
                <th className="px-4 py-3 text-center">Vence</th>
                <th className="px-4 py-3 text-right">Por mes</th>
                <th className="px-4 py-3 text-left"><span className="capitalize">{nombrePeriodo(mes)}</span></th>
                <th className="px-4 py-3 text-left">Últimos meses</th>
                <th className="px-4 py-3 text-right">Pagado</th>
                <th className="px-4 py-3 text-right" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-400">Cargando…</td></tr>
              ) : filas.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-14 text-center text-sm font-medium text-slate-500">{busqueda ? "Ningún gasto mensual coincide." : "Todavía no hay gastos mensuales aprobados."}</td></tr>
              ) : filas.map(({ alta, meses, actual, pagado, pagos }) => {
                const k = actual ? claveMes(actual) : null;
                const puedeRevisar = !!actual && actual.estado === "borrador" && (actual.preaprobado_at ? esDirectorio : puedeAprobar);
                return (
                  <tr key={alta.id} onClick={() => onVer(alta)} title="Ver detalle e historial"
                    className={`cursor-pointer transition hover:bg-[#4FAEB2]/[0.05] ${alta.baja_at ? "opacity-60" : ""}`}>
                    <td className="px-4 py-3">
                      <p className="max-w-[22rem] truncate font-medium text-slate-800">{alta.descripcion || alta.categoria || "Gasto mensual"}</p>
                      <p className="mt-0.5 max-w-[22rem] truncate text-xs text-slate-500">{alta.categoria || "Sin tipo"}{alta.proveedor_nombre ? ` · ${alta.proveedor_nombre}` : ""}</p>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-center text-xs text-slate-600">Día {alta.dia_vencimiento ?? "—"}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-right font-semibold tabular-nums text-slate-800">
                      {gs(valorHoy(alta, cot))}
                      {esUsd(alta) ? (
                        <span className="block text-[11px] font-normal text-slate-400">
                          {usd(alta.monto_origen ?? 0)}{alta.internacional ? " + 10 %" : ""}{cot ? " · al dólar de hoy" : ""}
                        </span>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {alta.baja_at ? (
                        <span className="inline-block rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-500 ring-1 ring-slate-200">Dado de baja</span>
                      ) : actual && k ? (
                        <span className="inline-flex items-center gap-1.5">
                          <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ${CHIP[k]}`}>
                            {k === "aprobado" ? <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3.5} strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg> : null}
                            {TEXTO_MES[k]}
                          </span>
                          {(actual.total ?? 0) !== valorHoy(alta, cot) ?<span className="text-xs tabular-nums text-slate-500">{gs(actual.total ?? actual.monto ?? 0)}</span> : null}
                        </span>
                      ) : (
                        <span className="text-xs text-slate-500">Vence el {fecha(alta.fecha_vencimiento)}</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {meses.length === 0 ? <span className="text-xs text-slate-300">—</span> : meses.slice(-6).map((m) => (
                          <span key={m.id} title={`${nombrePeriodo(m.periodo)} · ${m.estado === "aprobado" ? "Pagado" : estadoGasto(m).label} · ${gs(m.total ?? m.monto ?? 0)} · ${m.factura_path ? "con factura" : "sin factura"}`}
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ring-1 ${CHIP[claveMes(m)]}`}>
                            {nombrePeriodo(m.periodo, true)}
                            {m.factura_path ? <svg className="h-2.5 w-2.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" aria-label="Con factura"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" /><path d="M14 3v5h5" /></svg> : null}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right text-xs text-slate-500">
                      <b className="text-sm tabular-nums text-slate-800">{gs(pagado)}</b>
                      <span className="block text-[11px] text-slate-400">{pagos} {pagos === 1 ? "pago" : "pagos"}</span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      {puedeRevisar && actual ? (
                        <button type="button"
                          onClick={(e) => { e.stopPropagation(); if (actual.preaprobado_at) onVer(actual); else onRevisar(actual.id); }}
                          className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700">
                          Revisar
                        </button>
                      ) : (
                        <span className="inline-block rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600">Ver</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
