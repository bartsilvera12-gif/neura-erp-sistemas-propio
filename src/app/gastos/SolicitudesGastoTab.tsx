"use client";

/**
 * Gastos 2.0 — BANDEJA de solicitudes de gasto (la pantalla /gastos).
 * Muestra las solicitudes pendientes. Cualquiera con acceso carga una nueva; solo el
 * encargado (Guillermo) o un administrador las aprueba o rechaza (rechazo con motivo
 * obligatorio). Los gastos ya resueltos se ven, bien detallados, en Reportes → Gastos.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { getGastos, type Gasto } from "@/lib/gastos/actions";
import { getPermisosGasto } from "@/lib/gastos/servicios-client";
import SolicitudGastoModal from "./SolicitudGastoModal";

const gs = (n: number) => `₲ ${Math.round(n).toLocaleString("es-PY")}`;
const usd = (n: number) => `US$ ${Number(n).toLocaleString("es-PY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fecha = (s?: string | null) => (s ?? "").slice(0, 10) || "—";

export default function SolicitudesGastoTab() {
  const [gastos, setGastos] = useState<Gasto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [puedeAprobar, setPuedeAprobar] = useState(false);
  const [modal, setModal] = useState<{ mode: "nuevo" | "revisar"; id: string | null } | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try { setGastos(await getGastos()); }
    catch (e) { setError(e instanceof Error ? e.message : "Error de red"); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { getPermisosGasto().then((r) => { if (r.ok) setPuedeAprobar(r.data.puede_aprobar); }); }, []);

  // Abrir una solicitud puntual si el aviso trae ?ver=<id> (sin Suspense).
  useEffect(() => {
    try {
      const v = new URLSearchParams(window.location.search).get("ver");
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (v) setModal({ mode: "revisar", id: v });
    } catch { /* noop */ }
  }, []);

  const pendientes = useMemo(() => gastos.filter((g) => g.estado === "borrador"), [gastos]);
  const solicitudes = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return pendientes;
    return pendientes.filter((g) =>
      (g.categoria ?? "").toLowerCase().includes(q)
      || (g.descripcion ?? "").toLowerCase().includes(q)
      || (g.solicitado_por ?? "").toLowerCase().includes(q));
  }, [pendientes, busqueda]);
  const totalPendiente = pendientes.reduce((s, g) => s + (g.total ?? g.monto ?? 0), 0);

  return (
    <div className="space-y-5 pb-10">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-block h-2 w-2 rounded-full bg-[#4FAEB2] shadow-[0_0_0_3px_rgba(79,174,178,0.18)]" />
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#4FAEB2]">Finanzas · Gastos</p>
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Solicitudes de gasto</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">
            Bandeja de pedidos de gasto por aprobar. {puedeAprobar ? "Revisá cada uno y aprobalo o rechazalo (con motivo)." : "Los aprueba o rechaza Guillermo."} Todos los gastos, con su detalle, están en{" "}
            <Link href="/reportes/gastos" className="font-semibold text-[#3F8E91] hover:underline">Reportes → Gastos</Link>.
          </p>
        </div>
        <button onClick={() => setModal({ mode: "nuevo", id: null })}
          className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-br from-[#4FAEB2] to-[#3F8E91] px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-[#4FAEB2]/25 transition hover:brightness-105">
          <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
          Nueva solicitud de gasto
        </button>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:max-w-md">
        <div className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-sm">
          <span className="absolute inset-y-0 left-0 w-1 bg-amber-500" />
          <p className="pl-1 text-[11px] font-medium text-slate-400">Por aprobar</p>
          <p className="mt-0.5 pl-1 text-xl font-bold tabular-nums text-slate-800">{pendientes.length}</p>
        </div>
        <div className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white px-4 py-3.5 shadow-sm">
          <span className="absolute inset-y-0 left-0 w-1 bg-[#3F8E91]" />
          <p className="pl-1 text-[11px] font-medium text-slate-400">Monto pendiente</p>
          <p className="mt-0.5 pl-1 text-xl font-bold tabular-nums text-slate-800">{gs(totalPendiente)}</p>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200/80 bg-white p-2.5 shadow-sm">
        <div className="relative">
          <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
          <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por tipo, descripción o quién la pidió…"
            className="w-full rounded-xl border border-[#4FAEB2]/25 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-800 shadow-sm transition placeholder:text-slate-400 hover:border-[#4FAEB2]/50 focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/25" />
        </div>
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="border-b border-slate-200 bg-gradient-to-r from-[#4FAEB2]/10 to-transparent text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left">Tipo de gasto</th>
                <th className="px-4 py-3 text-left">Descripción</th>
                <th className="px-4 py-3 text-left">Solicitó</th>
                <th className="px-4 py-3 text-center">Recurrencia</th>
                <th className="px-4 py-3 text-left">Vencimiento</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-right" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={7} className="px-4 py-10 text-center text-slate-400">Cargando…</td></tr>
              ) : solicitudes.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-14 text-center text-sm font-medium text-slate-500">{busqueda ? "Ninguna solicitud coincide." : "No hay solicitudes de gasto por aprobar."}</td></tr>
              ) : solicitudes.map((g) => (
                <tr key={g.id} onClick={() => setModal({ mode: "revisar", id: g.id })} className="cursor-pointer transition hover:bg-[#4FAEB2]/[0.05]">
                  <td className="px-4 py-3 font-medium text-slate-800">{g.categoria || <span className="font-normal italic text-slate-400">—</span>}</td>
                  <td className="px-4 py-3 text-xs text-slate-500">{g.descripcion || "—"}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">{g.solicitado_por || "—"}</td>
                  <td className="px-4 py-3 text-center">
                    {g.recurrente
                      ? <span className="inline-block rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200">Mensual</span>
                      : <span className="inline-block rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-500 ring-1 ring-slate-200">Único</span>}
                  </td>
                  <td className="px-4 py-3 text-xs tabular-nums text-slate-500">{g.recurrente ? (g.dia_vencimiento ? `Día ${g.dia_vencimiento} · próx. ${fecha(g.fecha_vencimiento)}` : fecha(g.fecha_vencimiento)) : "—"}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-800">
                    {gs(g.total ?? g.monto ?? 0)}
                    {g.moneda === "USD" && g.monto_origen ? <span className="block text-[11px] font-normal text-slate-400">{usd(g.monto_origen)}{g.internacional ? " +10%" : ""}</span> : null}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <span className="inline-block rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm">{puedeAprobar ? "Revisar" : "Ver"}</span>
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
          puedeAprobar={puedeAprobar}
          onClose={() => setModal(null)}
          onSaved={() => { setModal(null); load(); }}
        />
      )}
    </div>
  );
}
