"use client";

/**
 * Gastos 2.0 — pestaña "Gastos": lista de gastos APROBADOS (+ registros legacy).
 * El alta se hace como Solicitud de gasto (formulario simple) → al aprobarse cae acá.
 * Ya no genera asiento contable (flujo de aprobación simple, decisión del dueño).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { getGastos, type Gasto, type GastoEstado } from "@/lib/gastos/actions";
import { FechaSelect } from "@/components/ui/FechaSelect";
import SolicitudGastoModal from "./SolicitudGastoModal";

const gs = (n: number) => `₲ ${Math.round(n).toLocaleString("es-PY")}`;
const usd = (n: number) => `US$ ${Number(n).toLocaleString("es-PY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fecha = (s?: string | null) => (s ?? "").slice(0, 10) || "—";

const ESTADO_BADGE: Record<string, string> = {
  aprobado: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200",
  confirmado: "bg-teal-50 text-teal-700 ring-1 ring-teal-200",
  historico: "bg-amber-50 text-amber-700 ring-1 ring-amber-200",
  anulado: "bg-rose-50 text-rose-600 ring-1 ring-rose-200",
  borrador: "bg-slate-100 text-slate-600 ring-1 ring-slate-200",
};
const ESTADO_LBL: Record<string, string> = {
  aprobado: "Aprobado", confirmado: "Registrado", historico: "Histórico", anulado: "Anulado", borrador: "Pendiente",
};

function firstOfMonth(): string { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-01`; }
function today(): string { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }

export default function GastosServiciosClient() {
  const [gastos, setGastos] = useState<Gasto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filtroEstado, setFiltroEstado] = useState<string>("");
  const [busqueda, setBusqueda] = useState("");
  const [desde, setDesde] = useState<string>(firstOfMonth());
  const [hasta, setHasta] = useState<string>(today());
  const [formOpen, setFormOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try { setGastos(await getGastos()); }
    catch (e) { setError(e instanceof Error ? e.message : "Error de red"); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const visibles = useMemo(() => gastos.filter((g) => g.estado !== "borrador"), [gastos]);

  const filtradas = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return visibles.filter((g) => {
      if (filtroEstado && (g.estado ?? "") !== filtroEstado) return false;
      const f = (g.fecha ?? "").slice(0, 10);
      if (desde && f && f < desde) return false;
      if (hasta && f && f > hasta) return false;
      if (!q) return true;
      return (g.categoria ?? "").toLowerCase().includes(q) || (g.descripcion ?? "").toLowerCase().includes(q) || (g.numero ?? "").toLowerCase().includes(q);
    });
  }, [visibles, filtroEstado, busqueda, desde, hasta]);

  const resumen = useMemo(() => {
    const noAnul = visibles.filter((g) => g.estado !== "anulado");
    const totalGs = noAnul.reduce((s, g) => s + (g.total ?? g.monto ?? 0), 0);
    return {
      total: visibles.length,
      aprobados: visibles.filter((g) => g.estado === "aprobado").length,
      mensuales: noAnul.filter((g) => g.recurrente).length,
      montoGs: totalGs,
    };
  }, [visibles]);

  const hayFiltros = !!(busqueda || desde || hasta || filtroEstado);

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-block h-2 w-2 rounded-full bg-[#4FAEB2] shadow-[0_0_0_3px_rgba(79,174,178,0.18)]" />
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#4FAEB2]">Finanzas · Gastos</p>
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Gastos</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">Gastos aprobados de la empresa. Para registrar uno nuevo se crea una solicitud que aprueba Guillermo.</p>
        </div>
        <button onClick={() => setFormOpen(true)} className="group inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-br from-[#4FAEB2] to-[#3F8E91] px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-[#4FAEB2]/25 transition hover:shadow-lg hover:brightness-105 active:scale-[0.98]">
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
          Nueva solicitud de gasto
        </button>
      </div>

      {/* Resumen */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { l: "Gastos", v: String(resumen.total), dot: "#4FAEB2" },
          { l: "Aprobados", v: String(resumen.aprobados), dot: "#10b981" },
          { l: "Mensuales", v: String(resumen.mensuales), dot: "#f59e0b" },
          { l: "Total", v: gs(resumen.montoGs), dot: "#3F8E91" },
        ].map((k) => (
          <div key={k.l} className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-sm">
            <span className="absolute inset-y-0 left-0 w-1" style={{ background: k.dot }} />
            <div className="flex items-center gap-1.5 pl-1">
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: k.dot }} />
              <p className="text-[11px] font-medium text-slate-400">{k.l}</p>
            </div>
            <p className="mt-0.5 pl-1 text-xl font-bold tabular-nums text-slate-800">{k.v}</p>
          </div>
        ))}
      </div>

      {/* Filtros */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-200/80 bg-white p-2.5 shadow-sm">
        <div className="relative min-w-[16rem] flex-1">
          <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
          <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por tipo o descripción…"
            className="w-full rounded-xl border border-[#4FAEB2]/25 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-800 shadow-sm transition placeholder:text-slate-400 hover:border-[#4FAEB2]/50 focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/25" />
        </div>
        <label className="flex items-center gap-1.5 text-xs font-medium text-slate-500">Desde
          <FechaSelect value={desde} onChange={(e) => setDesde(e.target.value)} className={INPUT_SM} />
        </label>
        <label className="flex items-center gap-1.5 text-xs font-medium text-slate-500">Hasta
          <FechaSelect value={hasta} onChange={(e) => setHasta(e.target.value)} className={INPUT_SM} />
        </label>
        {(desde || hasta) && (
          <button onClick={() => { setDesde(""); setHasta(""); }} className="rounded-lg px-2 py-1 text-xs font-semibold text-[#3F8E91] transition hover:bg-[#4FAEB2]/10">Todas las fechas</button>
        )}
        <div className="relative">
          <select value={filtroEstado} onChange={(e) => setFiltroEstado(e.target.value)}
            className={`${INPUT_SM} min-w-[10rem] cursor-pointer appearance-none pr-9`}>
            <option value="">Todos los estados</option>
            <option value="aprobado">Aprobados</option>
            <option value="confirmado">Registrados</option>
            <option value="historico">Históricos</option>
            <option value="anulado">Anulados</option>
          </select>
          <svg className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#3F8E91]" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6" /></svg>
        </div>
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}

      {/* Tabla */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[800px] text-sm">
            <thead className="border-b border-slate-200 bg-gradient-to-r from-[#4FAEB2]/10 to-transparent text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left">Tipo de gasto</th>
                <th className="px-4 py-3 text-left">Descripción</th>
                <th className="px-4 py-3 text-center">Recurrencia</th>
                <th className="px-4 py-3 text-left">Fecha</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-center">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-400">Cargando…</td></tr>
              ) : filtradas.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-14 text-center">
                  <div className="mx-auto flex max-w-xs flex-col items-center gap-2 text-slate-400">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#4FAEB2]/10 text-[#4FAEB2]">
                      <svg className="h-6 w-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="M14 2v4a2 2 0 0 0 2 2h4" /><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z" /><path d="M8 13h8M8 17h5" /></svg>
                    </div>
                    <p className="text-sm font-medium text-slate-500">{hayFiltros ? "No hay gastos que coincidan." : "Todavía no hay gastos aprobados."}</p>
                  </div>
                </td></tr>
              ) : filtradas.map((g) => {
                const est = (g.estado ?? "") as GastoEstado;
                return (
                  <tr key={g.id} className={`transition hover:bg-[#4FAEB2]/[0.04] ${est === "anulado" ? "opacity-60" : ""}`}>
                    <td className="px-4 py-2.5 font-medium text-slate-800">{g.categoria || <span className="font-normal italic text-slate-400">—</span>}</td>
                    <td className="px-4 py-2.5 text-xs text-slate-500">{g.descripcion || "—"}</td>
                    <td className="px-4 py-2.5 text-center">
                      {g.recurrente
                        ? <span className="inline-block rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-semibold text-amber-700 ring-1 ring-amber-200">Mensual{g.fecha_vencimiento ? ` · ${fecha(g.fecha_vencimiento)}` : ""}</span>
                        : <span className="text-[11px] text-slate-400">Único</span>}
                    </td>
                    <td className="px-4 py-2.5 text-xs tabular-nums text-slate-500">{fecha(g.fecha)}</td>
                    <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-slate-800">
                      {gs(g.total ?? g.monto ?? 0)}
                      {g.moneda === "USD" && g.monto_origen ? <span className="block text-[11px] font-normal text-slate-400">{usd(g.monto_origen)}{g.internacional ? " +10%" : ""}</span> : null}
                    </td>
                    <td className="px-4 py-2.5 text-center">
                      <span className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${ESTADO_BADGE[est] ?? "bg-slate-100 text-slate-500"}`}>
                        {ESTADO_LBL[est] ?? est ?? "—"}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {formOpen && (
        <SolicitudGastoModal mode="nuevo" gastoId={null} onClose={() => setFormOpen(false)} onSaved={() => { setFormOpen(false); load(); }} />
      )}
    </div>
  );
}

const INPUT_SM = "rounded-lg border border-[#4FAEB2]/25 bg-white px-2.5 py-1.5 text-sm text-slate-800 shadow-sm transition hover:border-[#4FAEB2]/50 focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/25";
