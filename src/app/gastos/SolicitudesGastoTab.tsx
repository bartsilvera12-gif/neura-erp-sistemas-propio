"use client";

/**
 * Pestaña "Solicitudes de gasto" (Gastos 2.0): lista los gastos en estado
 * 'borrador' (= solicitudes pendientes de aprobación). "Nueva solicitud" abre el
 * formulario simple; "Revisar" lo abre en modo edición con Aprobar / Rechazar.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { getGastos, type Gasto } from "@/lib/gastos/actions";
import { eliminarBorrador } from "@/lib/gastos/servicios-client";
import SolicitudGastoModal from "./SolicitudGastoModal";

const gs = (n: number) => `₲ ${Math.round(n).toLocaleString("es-PY")}`;
const usd = (n: number) => `US$ ${Number(n).toLocaleString("es-PY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fecha = (s?: string | null) => (s ?? "").slice(0, 10) || "—";

export default function SolicitudesGastoTab({ onCountChange }: { onCountChange?: (n: number) => void } = {}) {
  const [gastos, setGastos] = useState<Gasto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [modal, setModal] = useState<{ mode: "nuevo" | "revisar"; id: string | null } | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const all = await getGastos();
      setGastos(all);
      onCountChange?.(all.filter((g) => g.estado === "borrador").length);
    }
    catch (e) { setError(e instanceof Error ? e.message : "Error de red"); }
    finally { setLoading(false); }
  }, [onCountChange]);

  useEffect(() => { load(); }, [load]);

  const solicitudes = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return gastos
      .filter((g) => g.estado === "borrador")
      .filter((g) => !q
        || (g.categoria ?? "").toLowerCase().includes(q)
        || (g.descripcion ?? "").toLowerCase().includes(q));
  }, [gastos, busqueda]);

  async function rechazar(id: string) {
    if (!window.confirm("¿Rechazar y eliminar esta solicitud de gasto?")) return;
    setError(null);
    const r = await eliminarBorrador(id);
    if (!r.ok) { setError(r.error); return; }
    if (modal) setModal(null);
    await load();
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold tracking-tight text-slate-900">Solicitudes de gasto</h2>
          <p className="text-sm text-slate-500">Pedidos de gasto pendientes de aprobación. Al crearlos se le avisa a Guillermo.</p>
        </div>
        <button onClick={() => setModal({ mode: "nuevo", id: null })}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-br from-[#4FAEB2] to-[#3F8E91] px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-[#4FAEB2]/25 transition hover:brightness-105">
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
          Nueva solicitud de gasto
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200/80 bg-white p-2.5 shadow-sm">
        <div className="relative">
          <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
          <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por tipo o descripción…"
            className="w-full rounded-xl border border-[#4FAEB2]/25 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-800 shadow-sm transition placeholder:text-slate-400 hover:border-[#4FAEB2]/50 focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/25" />
        </div>
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="border-b border-slate-200 bg-gradient-to-r from-[#4FAEB2]/10 to-transparent text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left">Tipo de gasto</th>
                <th className="px-4 py-3 text-left">Descripción</th>
                <th className="px-4 py-3 text-center">Recurrencia</th>
                <th className="px-4 py-3 text-left">Vencimiento</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-slate-400">Cargando…</td></tr>
              ) : solicitudes.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-14 text-center text-sm font-medium text-slate-500">No hay solicitudes de gasto pendientes.</td></tr>
              ) : solicitudes.map((g) => (
                <tr key={g.id} className="transition hover:bg-[#4FAEB2]/[0.04]">
                  <td className="px-4 py-2.5 font-medium text-slate-800">{g.categoria || <span className="font-normal italic text-slate-400">—</span>}</td>
                  <td className="px-4 py-2.5 text-xs text-slate-500">{g.descripcion || "—"}</td>
                  <td className="px-4 py-2.5 text-center">
                    {g.recurrente
                      ? <span className="inline-block rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200">Mensual</span>
                      : <span className="inline-block rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-500 ring-1 ring-slate-200">Único</span>}
                  </td>
                  <td className="px-4 py-2.5 text-xs tabular-nums text-slate-500">{g.recurrente ? fecha(g.fecha_vencimiento) : "—"}</td>
                  <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-slate-800">
                    {gs(g.total ?? g.monto ?? 0)}
                    {g.moneda === "USD" && g.monto_origen ? <span className="block text-[11px] font-normal text-slate-400">{usd(g.monto_origen)}{g.internacional ? " +10%" : ""}</span> : null}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center justify-end gap-1.5 text-xs">
                      <button onClick={() => setModal({ mode: "revisar", id: g.id })} className="rounded-lg bg-emerald-600 px-2.5 py-1 font-semibold text-white shadow-sm transition hover:bg-emerald-700">Revisar</button>
                      <button onClick={() => rechazar(g.id)} className="rounded-lg px-2 py-1 font-medium text-rose-600 transition hover:bg-rose-50">Rechazar</button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {modal && (
        <SolicitudGastoModal
          mode={modal.mode}
          gastoId={modal.id}
          onClose={() => setModal(null)}
          onSaved={() => { setModal(null); load(); }}
          onRechazar={modal.mode === "revisar" && modal.id ? () => rechazar(modal.id!) : undefined}
        />
      )}
    </div>
  );
}
