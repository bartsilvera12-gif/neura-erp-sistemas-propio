"use client";

/**
 * Gastos 2.0 — BANDEJA de solicitudes de gasto (la pantalla /gastos).
 * Muestra las solicitudes pendientes. Cualquiera con acceso carga una nueva; solo el
 * encargado (Guillermo) o un administrador las aprueba o rechaza (rechazo con motivo
 * obligatorio). Los gastos ya resueltos se ven, bien detallados, en Reportes → Gastos.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { getGastos, nombrePeriodo, type Gasto } from "@/lib/gastos/actions";
import { getPermisosGasto } from "@/lib/gastos/servicios-client";
import SolicitudGastoModal from "./SolicitudGastoModal";
import { DetalleGasto, estadoGasto } from "./DetalleGasto";

const gs = (n: number) => `₲ ${Math.round(n).toLocaleString("es-PY")}`;
const usd = (n: number) => `US$ ${Number(n).toLocaleString("es-PY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const fecha = (s?: string | null) => (s ?? "").slice(0, 10) || "—";

export default function SolicitudesGastoTab() {
  const [gastos, setGastos] = useState<Gasto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busqueda, setBusqueda] = useState("");
  const [puedeAprobar, setPuedeAprobar] = useState(false);
  const [esDirectorio, setEsDirectorio] = useState(false);
  const [verId, setVerId] = useState<string | null>(null);
  const [modal, setModal] = useState<{ mode: "nuevo" | "revisar"; id: string | null } | null>(null);
  const [filtro, setFiltro] = useState<"" | "borrador" | "aprobado" | "rechazado">("");
  const [viendo, setViendo] = useState<Gasto | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try { setGastos(await getGastos()); }
    catch (e) { setError(e instanceof Error ? e.message : "Error de red"); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);
  useEffect(() => { getPermisosGasto().then((r) => { if (r.ok) { setPuedeAprobar(r.data.puede_aprobar); setEsDirectorio(!!r.data.es_directorio); } }); }, []);
  // El aviso emergente o la campanita resolvieron un gasto: refrescar la lista.
  useEffect(() => {
    const f = () => void load();
    window.addEventListener("neura:gasto-resuelto", f);
    return () => window.removeEventListener("neura:gasto-resuelto", f);
  }, [load]);

  // Abrir un gasto puntual si el aviso trae ?ver=<id> (sin Suspense): los pendientes se
  // abren para revisar; los que están en Directorio o ya resueltos, en su detalle.
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setVerId(new URLSearchParams(window.location.search).get("ver"));
    } catch { /* noop */ }
  }, []);
  useEffect(() => {
    if (!verId || loading) return;
    const g = gastos.find((x) => x.id === verId);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setVerId(null);
    if (!g) return;
    if (g.estado === "borrador" && !g.preaprobado_at) setModal({ mode: "revisar", id: g.id });
    else setViendo(g);
  }, [verId, loading, gastos]);

  // La bandeja muestra las solicitudes del flujo nuevo: pendientes primero, después las
  // ya resueltas (aprobadas o rechazadas), cada una con su estado.
  const ORDEN: Record<string, number> = { borrador: 0, aprobado: 1, rechazado: 2 };
  const todas = useMemo(
    () => gastos
      .filter((g) => g.estado === "borrador" || g.estado === "aprobado" || g.estado === "rechazado")
      .sort((x, y) => (ORDEN[x.estado ?? ""] ?? 9) - (ORDEN[y.estado ?? ""] ?? 9)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [gastos]
  );
  const pendientes = useMemo(() => todas.filter((g) => g.estado === "borrador"), [todas]);
  const cuenta = (e: string) => todas.filter((g) => g.estado === e).length;
  const solicitudes = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return todas.filter((g) => {
      if (filtro && g.estado !== filtro) return false;
      if (!q) return true;
      return (g.categoria ?? "").toLowerCase().includes(q)
        || (g.descripcion ?? "").toLowerCase().includes(q)
        || (g.solicitado_por ?? "").toLowerCase().includes(q)
        || (g.cliente_nombre ?? "").toLowerCase().includes(q)
        || (g.proveedor_nombre ?? "").toLowerCase().includes(q);
    });
  }, [todas, busqueda, filtro]);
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
            Pedidos de gasto con su estado. {puedeAprobar ? "Revisá los pendientes y aprobalos o rechazalos (con motivo)." : "Los revisa Guillermo."} La aprobación final la da Directorio.
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {/* ?desde=solicitudes: el reporte muestra "Volver a solicitudes" solo si se llegó por acá. */}
          <Link href="/reportes/gastos?desde=solicitudes"
            className="inline-flex items-center gap-1.5 rounded-xl border border-[#4FAEB2]/40 bg-white px-4 py-2.5 text-sm font-semibold text-[#3F8E91] shadow-sm transition hover:bg-[#4FAEB2]/10">
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M3 3v18h18" /><path d="M7 15v-4M12 15V8M17 15v-6" /></svg>
            Ver reporte de gastos
          </Link>
          <button onClick={() => setModal({ mode: "nuevo", id: null })}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-br from-[#4FAEB2] to-[#3F8E91] px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-[#4FAEB2]/25 transition hover:brightness-105">
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.5} strokeLinecap="round"><path d="M12 5v14M5 12h14" /></svg>
            Nueva solicitud de gasto
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-slate-200/80 bg-white p-2.5 shadow-sm">
        <div className="relative">
          <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
          <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar por tipo, descripción, cliente o quién la pidió…"
            className="w-full rounded-xl border border-[#4FAEB2]/25 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-800 shadow-sm transition placeholder:text-slate-400 hover:border-[#4FAEB2]/50 focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/25" />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {([["", "Todas", todas.length], ["borrador", "Por aprobar", cuenta("borrador")], ["aprobado", "Aprobadas", cuenta("aprobado")], ["rechazado", "Rechazadas", cuenta("rechazado")]] as const).map(([k, l, n]) => (
          <button key={k} onClick={() => setFiltro(k)}
            className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${filtro === k ? "bg-[#3F8E91] text-white shadow-sm" : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>
            {l}
            <span className={`rounded-full px-1.5 text-[10px] ${filtro === k ? "bg-white/20" : "bg-slate-100 text-slate-500"}`}>{n}</span>
          </button>
        ))}
        {pendientes.length > 0 ? (
          <span className="ml-auto text-xs text-slate-500">Pendiente de aprobar: <b className="tabular-nums text-slate-800">{gs(totalPendiente)}</b></span>
        ) : null}
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}

      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[940px] text-sm">
            <thead className="border-b border-slate-200 bg-gradient-to-r from-[#4FAEB2]/10 to-transparent text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-4 py-3 text-left">Tipo de gasto</th>
                <th className="px-4 py-3 text-left">Descripción</th>
                <th className="px-4 py-3 text-left">Solicitó</th>
                <th className="px-4 py-3 text-center">Recurrencia</th>
                <th className="px-4 py-3 text-left">Vencimiento</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-center">Estado</th>
                <th className="px-4 py-3 text-right" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={8} className="px-4 py-10 text-center text-slate-400">Cargando…</td></tr>
              ) : solicitudes.length === 0 ? (
                <tr><td colSpan={8} className="px-4 py-14 text-center text-sm font-medium text-slate-500">{busqueda || filtro ? "Ninguna solicitud coincide." : "Todavía no hay solicitudes de gasto."}</td></tr>
              ) : solicitudes.map((g) => (
                <tr key={g.id} onClick={() => (g.estado === "borrador" && !g.preaprobado_at ? setModal({ mode: "revisar", id: g.id }) : setViendo(g))} className="cursor-pointer transition hover:bg-[#4FAEB2]/[0.05]">
                  <td className="px-4 py-3 font-medium text-slate-800">{g.categoria || <span className="font-normal italic text-slate-400">—</span>}</td>
                  <td className="px-4 py-3 text-xs text-slate-500">
                    {g.descripcion || "—"}
                    {g.proveedor_nombre ? <span className="mt-0.5 block text-[11px] font-medium text-slate-600">Proveedor: {g.proveedor_nombre}</span> : null}
                    {g.cliente_nombre ? <span className="mt-0.5 block text-[11px] font-medium text-[#3F8E91]">Cliente: {g.cliente_nombre}</span> : null}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">{g.solicitado_por || "—"}</td>
                  <td className="px-4 py-3 text-center">
                    {g.gasto_origen_id
                      ? <span className="inline-block whitespace-nowrap rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200">Mensual · {nombrePeriodo(g.periodo, true)}</span>
                      : g.recurrente
                        ? <span className="inline-block rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200">Mensual</span>
                        : <span className="inline-block rounded-full bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-500 ring-1 ring-slate-200">Único</span>}
                    {g.baja_at ? <span className="mt-1 block text-[10px] font-semibold uppercase tracking-wide text-slate-400">De baja</span> : null}
                  </td>
                  <td className="px-4 py-3 text-xs tabular-nums text-slate-500">{g.baja_at ? "—" : g.recurrente ? (g.dia_vencimiento ? `Día ${g.dia_vencimiento} · próx. ${fecha(g.fecha_vencimiento)}` : fecha(g.fecha_vencimiento)) : g.gasto_origen_id ? fecha(g.fecha_vencimiento) : "—"}</td>
                  <td className="px-4 py-3 text-right font-semibold tabular-nums text-slate-800">
                    {gs(g.total ?? g.monto ?? 0)}
                    {g.moneda === "USD" && g.monto_origen ? <span className="block text-[11px] font-normal text-slate-400">{usd(g.monto_origen)}{g.internacional ? " +10%" : ""}</span> : null}
                  </td>
                  <td className="px-4 py-3 text-center">
                    <span className={`inline-block whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${estadoGasto(g).cls}`}>{estadoGasto(g).label}</span>
                    {g.estado === "rechazado" && g.motivo_rechazo ? <span className="mx-auto mt-0.5 block max-w-[14rem] truncate text-[11px] text-slate-400" title={g.motivo_rechazo}>{g.motivo_rechazo}</span> : null}
                  </td>
                  <td className="px-4 py-3 text-right">
                    {g.estado === "borrador" && (g.preaprobado_at ? esDirectorio : puedeAprobar)
                      ? <span className="inline-block rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white shadow-sm">Revisar</span>
                      : <span className="inline-block rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-600">Ver</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {viendo && <DetalleGasto g={viendo} esDirectorio={esDirectorio} puedeAprobar={puedeAprobar} onClose={() => setViendo(null)} onResuelto={() => { setViendo(null); load(); }} onCambio={load} />}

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
