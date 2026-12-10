"use client";

/**
 * Reportes → Gastos. Gastos ya RESUELTOS (aprobados y rechazados) con filtros, buscador y
 * el detalle completo de cada uno. Los pendientes de aprobación viven en la bandeja (/gastos).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { esAltaMensual, esMensual, getGastos, nombrePeriodo, type Gasto } from "@/lib/gastos/actions";
import { FechaSelect } from "@/components/ui/FechaSelect";
import { DetalleGasto, dia, estadoDe, fechaHora, gs, usd } from "@/app/gastos/DetalleGasto";

/** Buscador sin tildes ni mayúsculas, con las palabras en cualquier orden. */
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

const CAMPO = "w-full rounded-xl border border-[#4FAEB2]/25 bg-white px-3 py-2 text-sm text-slate-800 shadow-sm transition hover:border-[#4FAEB2]/50 focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/25";
const ETIQUETA = "mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400";

type FiltroEstado = "" | "aprobado" | "rechazado";

export default function ReporteGastosPage() {
  const [gastos, setGastos] = useState<Gasto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [estado, setEstado] = useState<FiltroEstado>("");
  const [tipo, setTipo] = useState("");
  const [recurrencia, setRecurrencia] = useState("");
  const [viendo, setViendo] = useState<Gasto | null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try { setGastos(await getGastos()); }
    catch (e) { setError(e instanceof Error ? e.message : "Error de red"); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { load(); }, [load]);

  // Si se llegó desde el botón "Ver reporte de gastos" de la bandeja, "volver" lleva a solicitudes.
  const [desdeSolicitudes, setDesdeSolicitudes] = useState(false);
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (new URLSearchParams(window.location.search).get("desde") === "solicitudes") setDesdeSolicitudes(true);
    } catch { /* noop */ }
  }, []);

  // Solo lo resuelto: aprobados y rechazados. Más recientes primero (por fecha de resolución).
  const resueltos = useMemo(() => {
    const cuando = (g: Gasto) => String(g.aprobado_at ?? g.rechazado_at ?? g.created_at ?? "");
    // El alta aprobada de un gasto mensual no es plata gastada: lo que cuenta es el pago
    // de cada mes (su propio gasto, aprobado por Directorio). El alta se ve en Gastos.
    return gastos
      .filter((g) => (g.estado === "aprobado" && !esAltaMensual(g)) || g.estado === "rechazado")
      .sort((a, b) => cuando(b).localeCompare(cuando(a)));
  }, [gastos]);
  const pendientes = useMemo(() => gastos.filter((g) => g.estado === "borrador").length, [gastos]);

  const tipos = useMemo(() => Array.from(new Set(resueltos.map((g) => g.categoria).filter(Boolean))).sort(), [resueltos]);

  // Todo menos el filtro de estado (así los contadores de las pestañas no dependen de él).
  const base = useMemo(() => {
    const palabras = norm(q.trim()).split(/\s+/).filter(Boolean);
    return resueltos.filter((g) => {
      if (tipo && g.categoria !== tipo) return false;
      if (recurrencia === "mensual" && !esMensual(g)) return false;
      if (recurrencia === "unico" && esMensual(g)) return false;
      const f = (g.fecha ?? "").slice(0, 10);
      if (desde && f && f < desde) return false;
      if (hasta && f && f > hasta) return false;
      if (!palabras.length) return true;
      const texto = norm([g.categoria, g.descripcion, g.solicitado_por, g.preaprobado_por, g.aprobado_por, g.rechazado_por, g.cliente_nombre, g.proveedor_nombre, g.metodo_pago, g.motivo_rechazo, estadoDe(g.estado).label].filter(Boolean).join(" "));
      return palabras.every((p) => texto.includes(p));
    });
  }, [resueltos, q, desde, hasta, tipo, recurrencia]);
  const filtrados = useMemo(() => (estado ? base.filter((g) => g.estado === estado) : base), [base, estado]);

  const resumen = useMemo(() => {
    const de = (e: string) => base.filter((g) => g.estado === e);
    const suma = (l: Gasto[]) => l.reduce((s, g) => s + (g.total ?? g.monto ?? 0), 0);
    const ap = de("aprobado"), re = de("rechazado");
    return {
      aprobados: ap.length, montoAprobado: suma(ap),
      rechazados: re.length, montoRechazado: suma(re),
      mensual: suma(ap.filter(esMensual)),
    };
  }, [base]);
  // El total al pie suma solo lo aprobado: un rechazo no es plata gastada.
  const totalLista = filtrados.filter((g) => g.estado === "aprobado").reduce((s, g) => s + (g.total ?? g.monto ?? 0), 0);

  const hayFiltros = !!(q || desde || hasta || tipo || recurrencia);
  function limpiar() { setQ(""); setDesde(""); setHasta(""); setTipo(""); setRecurrencia(""); }

  const PESTANAS: { k: FiltroEstado; l: string; n: number }[] = [
    { k: "", l: "Todos", n: base.length },
    { k: "aprobado", l: "Aprobados", n: resumen.aprobados },
    { k: "rechazado", l: "Rechazados", n: resumen.rechazados },
  ];

  return (
    <div className="w-full min-w-0 space-y-5 pb-10">
      {/* Encabezado */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          {desdeSolicitudes ? (
            <Link href="/gastos" className="mb-2 inline-flex items-center gap-1.5 rounded-lg border border-[#4FAEB2]/40 bg-white px-3 py-1.5 text-xs font-semibold text-[#3F8E91] shadow-sm transition hover:bg-[#4FAEB2]/10">
              <span aria-hidden="true">←</span> Volver a solicitudes de gasto
            </Link>
          ) : (
            <nav className="mb-1.5 text-xs text-slate-400">
              <Link href="/reportes" className="transition hover:text-[#3F8E91]">Reportes</Link>
              <span className="mx-1.5">/</span>
              <span className="font-semibold text-slate-600">Gastos</span>
            </nav>
          )}
          <div className="flex items-center gap-2">
            <span className="inline-block h-2 w-2 rounded-full bg-[#4FAEB2] shadow-[0_0_0_3px_rgba(79,174,178,0.18)]" />
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#4FAEB2]">Finanzas · Reporte</p>
          </div>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Gastos</h1>
          <p className="mt-1 max-w-2xl text-sm text-slate-500">Gastos ya aprobados o rechazados. Tocá una fila para ver quién lo pidió, quién lo resolvió y por qué.</p>
        </div>
        {pendientes > 0 ? (
          <Link href="/gastos" className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-2 text-sm font-semibold text-amber-800 transition hover:bg-amber-100">
            <span className="grid h-5 min-w-5 place-items-center rounded-full bg-amber-500 px-1.5 text-[11px] font-bold text-white">{pendientes}</span>
            {pendientes === 1 ? "solicitud por aprobar" : "solicitudes por aprobar"}
            <span aria-hidden="true">→</span>
          </Link>
        ) : null}
      </div>

      {/* Resumen: una sola franja */}
      <div className="grid grid-cols-1 divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <Resumen etiqueta="Aprobado" valor={gs(resumen.montoAprobado)} nota={`${resumen.aprobados} ${resumen.aprobados === 1 ? "gasto" : "gastos"}`} punto="bg-emerald-500" />
        <Resumen etiqueta="De eso, mensual" valor={gs(resumen.mensual)} nota="se repite cada mes" punto="bg-amber-500" />
        <Resumen etiqueta="Rechazado" valor={gs(resumen.montoRechazado)} nota={`${resumen.rechazados} ${resumen.rechazados === 1 ? "solicitud" : "solicitudes"}`} punto="bg-rose-500" />
      </div>

      {/* Filtros */}
      <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          {PESTANAS.map((t) => (
            <button key={t.k} onClick={() => setEstado(t.k)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${estado === t.k ? "bg-[#3F8E91] text-white shadow-sm" : "border border-slate-200 bg-white text-slate-600 hover:bg-slate-50"}`}>
              {t.l}
              <span className={`rounded-full px-1.5 text-[10px] ${estado === t.k ? "bg-white/20" : "bg-slate-100 text-slate-500"}`}>{t.n}</span>
            </button>
          ))}
          {hayFiltros ? (
            <button onClick={limpiar} className="ml-auto rounded-lg px-2.5 py-1 text-xs font-semibold text-[#3F8E91] transition hover:bg-[#4FAEB2]/10">Limpiar filtros</button>
          ) : null}
        </div>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-12">
          <div className="col-span-2 lg:col-span-4">
            <label className={ETIQUETA}>Buscar</label>
            <div className="relative">
              <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Tipo, descripción, cliente, persona…" className={`${CAMPO} pl-9`} />
            </div>
          </div>
          <div className="lg:col-span-2">
            <label className={ETIQUETA}>Desde</label>
            <FechaSelect value={desde} onChange={(e) => setDesde(e.target.value)} className={CAMPO} />
          </div>
          <div className="lg:col-span-2">
            <label className={ETIQUETA}>Hasta</label>
            <FechaSelect value={hasta} onChange={(e) => setHasta(e.target.value)} className={CAMPO} />
          </div>
          <div className="lg:col-span-2">
            <label className={ETIQUETA}>Tipo de gasto</label>
            <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={CAMPO}>
              <option value="">Todos</option>
              {tipos.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div className="lg:col-span-2">
            <label className={ETIQUETA}>Recurrencia</label>
            <select value={recurrencia} onChange={(e) => setRecurrencia(e.target.value)} className={CAMPO}>
              <option value="">Todas</option>
              <option value="unico">Único</option>
              <option value="mensual">Mensual</option>
            </select>
          </div>
        </div>
      </div>

      {error && <div className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">{error}</div>}

      {/* Tabla */}
      <div className="overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1040px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-gradient-to-r from-[#4FAEB2]/10 to-transparent text-[11px] font-semibold uppercase tracking-wider text-slate-500">
              <tr>
                <th className="px-5 py-3">Gasto</th>
                <th className="px-4 py-3">Solicitó</th>
                <th className="px-4 py-3">Aprobaciones</th>
                <th className="px-4 py-3 text-center">Recurrencia</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-5 py-3">Estado</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={6} className="px-5 py-12 text-center text-sm text-slate-400">Cargando…</td></tr>
              ) : filtrados.length === 0 ? (
                <tr><td colSpan={6} className="px-5 py-14 text-center">
                  <p className="text-sm font-medium text-slate-500">{hayFiltros || estado ? "Ningún gasto coincide con los filtros." : "Todavía no hay gastos aprobados ni rechazados."}</p>
                  {!hayFiltros && !estado && pendientes > 0 ? <p className="mt-1 text-xs text-slate-400">Hay {pendientes} por aprobar en <Link href="/gastos" className="font-semibold text-[#3F8E91] hover:underline">Gastos</Link>.</p> : null}
                </td></tr>
              ) : filtrados.map((g) => {
                const e = estadoDe(g.estado);
                const rechazado = g.estado === "rechazado";
                const quien = rechazado ? g.rechazado_por : g.aprobado_por;
                const cuando = rechazado ? g.rechazado_at : g.aprobado_at;
                return (
                  <tr key={g.id} onClick={() => setViendo(g)} title="Ver detalle del gasto" className="cursor-pointer transition hover:bg-[#4FAEB2]/[0.05]">
                    <td className="px-5 py-3">
                      <p className="max-w-[26rem] truncate font-semibold text-slate-800">{g.descripcion || g.categoria || "—"}</p>
                      <p className="mt-0.5 max-w-[26rem] truncate text-xs text-slate-500">{g.descripcion ? g.categoria || "Sin tipo" : "Sin descripción"}</p>
                      {g.proveedor_nombre ? <p className="mt-0.5 max-w-[26rem] truncate text-[11px] font-medium text-slate-600">Proveedor: {g.proveedor_nombre}</p> : null}
                      {g.cliente_nombre ? <p className="mt-0.5 max-w-[26rem] truncate text-[11px] font-medium text-[#3F8E91]">Cliente: {g.cliente_nombre}</p> : null}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      <p>{g.solicitado_por || "—"}</p>
                      <p className="mt-0.5 tabular-nums text-slate-400">{dia(g.created_at)}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {/* Las dos firmas: visto bueno del encargado y decisión de Directorio. */}
                      {g.preaprobado_por ? (
                        <p><span className="text-slate-400">Visto bueno:</span> {g.preaprobado_por}{g.preaprobado_at ? <span className="tabular-nums text-slate-400"> · {fechaHora(g.preaprobado_at)}</span> : null}</p>
                      ) : null}
                      <p className={g.preaprobado_por ? "mt-0.5" : ""}>
                        <span className="text-slate-400">{g.preaprobado_por ? "Directorio:" : rechazado ? "Rechazó:" : "Aprobó:"}</span>{" "}
                        <span className="font-semibold text-slate-700">{quien || "—"}</span>
                        {cuando ? <span className="tabular-nums text-slate-400"> · {fechaHora(cuando)}</span> : null}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-center">
                      {esMensual(g)
                        ? <span className="inline-block whitespace-nowrap rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 ring-1 ring-amber-200">Mensual{g.gasto_origen_id ? ` · ${nombrePeriodo(g.periodo, true)}` : g.dia_vencimiento ? ` · día ${g.dia_vencimiento}` : ""}</span>
                        : <span className="text-xs text-slate-400">Único</span>}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-right">
                      <p className={`font-bold tabular-nums ${rechazado ? "text-slate-400 line-through" : "text-slate-900"}`}>{gs(g.total ?? g.monto ?? 0)}</p>
                      {g.moneda === "USD" && g.monto_origen ? <p className="mt-0.5 text-[11px] tabular-nums text-slate-400">{usd(g.monto_origen)}{g.internacional ? " +10%" : ""}</p> : null}
                    </td>
                    <td className="px-5 py-3">
                      <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${e.cls}`}>{e.label}</span>
                      {rechazado && g.motivo_rechazo ? <p className="mt-1 max-w-[14rem] truncate text-[11px] text-slate-400" title={g.motivo_rechazo}>{g.motivo_rechazo}</p> : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
            {!loading && filtrados.length > 0 ? (
              <tfoot className="border-t border-slate-200 bg-slate-50/70 text-sm">
                <tr>
                  <td className="px-5 py-3 text-xs font-semibold uppercase tracking-wider text-slate-500" colSpan={4}>
                    {filtrados.length} {filtrados.length === 1 ? "gasto listado" : "gastos listados"} · total aprobado
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 text-right font-bold tabular-nums text-[#2f6f72]">{gs(totalLista)}</td>
                  <td />
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      </div>

      {viendo && <DetalleGasto g={viendo} onClose={() => setViendo(null)} />}
    </div>
  );
}

function Resumen({ etiqueta, valor, nota, punto }: { etiqueta: string; valor: string; nota: string; punto: string }) {
  return (
    <div className="px-5 py-4">
      <div className="flex items-center gap-1.5">
        <span className={`h-1.5 w-1.5 rounded-full ${punto}`} />
        <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">{etiqueta}</p>
      </div>
      <p className="mt-1 text-2xl font-bold tabular-nums tracking-tight text-slate-900">{valor}</p>
      <p className="text-xs text-slate-400">{nota}</p>
    </div>
  );
}
