"use client";

/**
 * Gastos 2.0 — vista "Gastos mensuales": una tarjeta por cada gasto mensual aprobado, con
 * cómo va el mes actual, lo pagado hasta ahora y una tira con los últimos meses. Tocar la
 * tarjeta abre el detalle con el historial completo.
 */
import { useMemo } from "react";
import { esAltaMensual, nombrePeriodo, type Gasto } from "@/lib/gastos/actions";
import { estadoGasto } from "./DetalleGasto";

const gs = (n: number) => `₲ ${Math.round(n).toLocaleString("es-PY")}`;
const fecha = (s?: string | null) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "—";
};
/** Mes actual en Paraguay, 'YYYY-MM'. */
function mesActualPy(): string {
  const p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Asuncion", year: "numeric", month: "2-digit" }).formatToParts(new Date());
  return `${p.find((x) => x.type === "year")?.value}-${p.find((x) => x.type === "month")?.value}`;
}

/** Color del mes en la tira, según cómo terminó (o va). */
const CHIP: Record<string, string> = {
  aprobado: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  rechazado: "bg-rose-50 text-rose-600 ring-rose-200",
  directorio: "bg-sky-50 text-sky-700 ring-sky-200",
  pendiente: "bg-amber-50 text-amber-700 ring-amber-200",
};
const claveMes = (g: Gasto) => (g.estado === "aprobado" ? "aprobado" : g.estado === "rechazado" ? "rechazado" : g.preaprobado_at ? "directorio" : "pendiente");
const TEXTO_MES: Record<string, string> = { aprobado: "Pagado", rechazado: "Rechazado", directorio: "En Directorio", pendiente: "Por revisar" };

type Tarjeta = { alta: Gasto; meses: Gasto[]; actual: Gasto | null; pagado: number; pagos: number; orden: number };

export default function GastosMensualesVista({ gastos, loading, busqueda, puedeAprobar, esDirectorio, onVer, onRevisar }: {
  gastos: Gasto[]; loading: boolean; busqueda: string;
  puedeAprobar: boolean; esDirectorio: boolean;
  /** Abre el detalle (con el historial completo). */
  onVer: (g: Gasto) => void;
  /** Abre la revisión del gasto del mes (visto bueno del encargado). */
  onRevisar: (id: string) => void;
}) {
  const mes = mesActualPy();
  const tarjetas = useMemo<Tarjeta[]>(() => {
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
        // Primero lo que espera una decisión; después por próximo vencimiento; las bajas al final.
        const orden = alta.baja_at ? 3 : actual && actual.estado === "borrador" ? 0 : actual ? 2 : 1;
        return { alta, meses, actual, pagado: ok.reduce((s, m) => s + (m.total ?? m.monto ?? 0), 0), pagos: ok.length, orden };
      })
      .sort((a, b) => a.orden - b.orden || String(a.alta.fecha_vencimiento ?? "").localeCompare(String(b.alta.fecha_vencimiento ?? "")));
  }, [gastos, busqueda, mes]);

  const totalMensual = tarjetas.filter((t) => !t.alta.baja_at).reduce((s, t) => s + (t.alta.total ?? t.alta.monto ?? 0), 0);
  const pagadoMes = tarjetas.reduce((s, t) => s + (t.actual?.estado === "aprobado" ? (t.actual.total ?? t.actual.monto ?? 0) : 0), 0);
  const porDecidir = tarjetas.filter((t) => t.actual?.estado === "borrador").length;

  if (loading) return <p className="rounded-2xl border border-slate-200/80 bg-white px-4 py-10 text-center text-sm text-slate-400 shadow-sm">Cargando…</p>;
  if (tarjetas.length === 0) {
    return <p className="rounded-2xl border border-slate-200/80 bg-white px-4 py-14 text-center text-sm font-medium text-slate-500 shadow-sm">{busqueda ? "Ningún gasto mensual coincide." : "Todavía no hay gastos mensuales aprobados."}</p>;
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {([
          ["Gastos mensuales activos", String(tarjetas.filter((t) => !t.alta.baja_at).length), `${gs(totalMensual)} por mes`],
          [`Pagado en ${nombrePeriodo(mes)}`, gs(pagadoMes), `${tarjetas.filter((t) => t.actual?.estado === "aprobado").length} de ${tarjetas.filter((t) => !t.alta.baja_at).length} pagados`],
          ["Esperan una decisión", String(porDecidir), porDecidir ? "Revisión del encargado o Directorio" : "Nada pendiente este mes"],
        ] as const).map(([l, v, d]) => (
          <div key={l} className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{l}</p>
            <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">{v}</p>
            <p className="mt-0.5 text-xs text-slate-500">{d}</p>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
        {tarjetas.map(({ alta, meses, actual, pagado, pagos }) => {
          const k = actual ? claveMes(actual) : null;
          const puedeRevisar = !!actual && actual.estado === "borrador" && (actual.preaprobado_at ? esDirectorio : puedeAprobar);
          return (
            <div key={alta.id} role="button" tabIndex={0} onClick={() => onVer(alta)} onKeyDown={(e) => { if (e.key === "Enter") onVer(alta); }}
              className={`flex cursor-pointer flex-col rounded-2xl border bg-white p-4 shadow-sm transition hover:border-[#4FAEB2]/60 hover:shadow-md ${alta.baja_at ? "border-slate-200 opacity-70" : "border-slate-200/80"}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900" title={alta.descripcion}>{alta.descripcion || alta.categoria || "Gasto mensual"}</p>
                  <p className="mt-0.5 truncate text-xs text-slate-500">{alta.categoria || "Sin tipo"}{alta.proveedor_nombre ? ` · ${alta.proveedor_nombre}` : ""}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="text-base font-bold tabular-nums text-slate-900">{gs(alta.total ?? alta.monto ?? 0)}</p>
                  <p className="text-[11px] text-slate-400">por mes</p>
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3 py-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 capitalize">{nombrePeriodo(mes)}</p>
                  {alta.baja_at ? (
                    <p className="text-xs font-semibold text-slate-500">Dado de baja</p>
                  ) : actual && k ? (
                    <p className="text-xs font-semibold text-slate-700">
                      <span className={`mr-1.5 inline-block rounded-full px-2 py-0.5 text-[10px] ring-1 ${CHIP[k]}`}>{TEXTO_MES[k]}</span>
                      <span className="tabular-nums">{gs(actual.total ?? actual.monto ?? 0)}</span>
                    </p>
                  ) : (
                    <p className="text-xs font-semibold text-slate-600">Vence el {fecha(alta.fecha_vencimiento)}</p>
                  )}
                </div>
                {puedeRevisar && actual ? (
                  <button type="button"
                    onClick={(e) => { e.stopPropagation(); if (actual.preaprobado_at) onVer(actual); else onRevisar(actual.id); }}
                    className="shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm transition hover:bg-emerald-700">
                    Revisar
                  </button>
                ) : null}
              </div>

              <div className="mt-3 flex flex-wrap gap-1.5">
                {meses.length === 0 ? (
                  <span className="text-[11px] text-slate-400">Sin pagos registrados todavía.</span>
                ) : meses.slice(-6).map((m) => (
                  <span key={m.id} title={`${nombrePeriodo(m.periodo)} · ${estadoGasto(m).label} · ${gs(m.total ?? m.monto ?? 0)}`}
                    className={`rounded-full px-2 py-0.5 text-[10px] font-semibold capitalize ring-1 ${CHIP[claveMes(m)]}`}>
                    {nombrePeriodo(m.periodo, true)}
                  </span>
                ))}
              </div>

              <div className="mt-3 flex items-center justify-between border-t border-slate-100 pt-2.5 text-xs text-slate-500">
                <span>Día {alta.dia_vencimiento ?? "—"} de cada mes</span>
                <span>Pagado: <b className="tabular-nums text-slate-800">{gs(pagado)}</b> <span className="text-slate-400">({pagos})</span></span>
              </div>
            </div>
          );
        })}
      </div>
      <p className="text-center text-[11px] text-slate-400">Tocá una tarjeta para ver el historial completo.</p>
    </div>
  );
}
