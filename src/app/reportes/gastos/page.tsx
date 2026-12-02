"use client";

/**
 * Reportes → Gastos. Todos los gastos (aprobados, rechazados, pendientes y anteriores) con
 * filtros, buscador y el detalle completo de cada uno: quién lo pidió, quién lo aprobó o
 * rechazó, el motivo del rechazo, moneda, cotización, interés internacional y vencimiento.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { getGastos, type Gasto } from "@/lib/gastos/actions";
import { FechaSelect } from "@/components/ui/FechaSelect";
import { CapaModal, ALTO_MAX_MODAL } from "@/erp2/components/CapaModal";

const gs = (n: number) => `₲ ${Math.round(Number(n) || 0).toLocaleString("es-PY")}`;
const usd = (n: number) => `US$ ${Number(n).toLocaleString("es-PY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const dia = (s?: string | null) => (s ?? "").slice(0, 10) || "—";
const fechaHora = (s?: string | null) =>
  s ? new Date(s).toLocaleString("es-PY", { timeZone: "America/Asuncion", day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—";
/** Buscador sin tildes ni mayúsculas, con las palabras en cualquier orden. */
const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

const ESTADO: Record<string, { label: string; cls: string }> = {
  borrador: { label: "Pendiente", cls: "bg-amber-50 text-amber-700 ring-1 ring-amber-200" },
  aprobado: { label: "Aprobado", cls: "bg-emerald-50 text-emerald-700 ring-1 ring-emerald-200" },
  rechazado: { label: "Rechazado", cls: "bg-rose-50 text-rose-600 ring-1 ring-rose-200" },
  anulado: { label: "Anulado", cls: "bg-slate-100 text-slate-500 ring-1 ring-slate-200" },
  confirmado: { label: "Registrado", cls: "bg-teal-50 text-teal-700 ring-1 ring-teal-200" },
  historico: { label: "Histórico", cls: "bg-slate-100 text-slate-600 ring-1 ring-slate-200" },
};
const estadoDe = (e?: string | null) => ESTADO[e ?? ""] ?? { label: e || "—", cls: "bg-slate-100 text-slate-500" };

const SEL = "mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm";

export default function ReporteGastosPage() {
  const [gastos, setGastos] = useState<Gasto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [estado, setEstado] = useState("");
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

  const tipos = useMemo(() => Array.from(new Set(gastos.map((g) => g.categoria).filter(Boolean))).sort(), [gastos]);

  const filtrados = useMemo(() => {
    const palabras = norm(q.trim()).split(/\s+/).filter(Boolean);
    return gastos.filter((g) => {
      if (estado && (g.estado ?? "") !== estado) return false;
      if (tipo && g.categoria !== tipo) return false;
      if (recurrencia === "mensual" && !g.recurrente) return false;
      if (recurrencia === "unico" && g.recurrente) return false;
      const f = (g.fecha ?? "").slice(0, 10);
      if (desde && f && f < desde) return false;
      if (hasta && f && f > hasta) return false;
      if (!palabras.length) return true;
      const texto = norm([g.categoria, g.descripcion, g.solicitado_por, g.aprobado_por, g.rechazado_por, g.metodo_pago, g.motivo_rechazo, estadoDe(g.estado).label].filter(Boolean).join(" "));
      return palabras.every((p) => texto.includes(p));
    });
  }, [gastos, q, desde, hasta, estado, tipo, recurrencia]);

  const kpi = useMemo(() => {
    const de = (e: string) => filtrados.filter((g) => g.estado === e);
    const suma = (l: Gasto[]) => l.reduce((s, g) => s + (g.total ?? g.monto ?? 0), 0);
    return { cantidad: filtrados.length, aprobado: suma(de("aprobado")), pendiente: suma(de("borrador")), rechazado: suma(de("rechazado")) };
  }, [filtrados]);

  const hayFiltros = !!(q || desde || hasta || estado || tipo || recurrencia);
  function limpiar() { setQ(""); setDesde(""); setHasta(""); setEstado(""); setTipo(""); setRecurrencia(""); }

  return (
    <div className="w-full min-w-0 space-y-5">
      <div>
        <nav className="mb-1 text-xs text-slate-500">
          <Link href="/reportes" className="hover:text-[#4FAEB2]">Reportes</Link> / <span className="font-semibold text-slate-700">Gastos</span>
        </nav>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Gastos</h1>
        <p className="mt-1 text-sm text-slate-500">Todos los gastos con su estado. Tocá una fila para ver el detalle completo: quién lo pidió, quién lo aprobó o rechazó y por qué.</p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label="Gastos" valor={String(kpi.cantidad)} />
        <Kpi label="Aprobado" valor={gs(kpi.aprobado)} clase="border-emerald-100 bg-emerald-50" texto="text-emerald-700" />
        <Kpi label="Pendiente de aprobar" valor={gs(kpi.pendiente)} clase="border-amber-100 bg-amber-50" texto="text-amber-700" />
        <Kpi label="Rechazado" valor={gs(kpi.rechazado)} clase="border-rose-100 bg-rose-50" texto="text-rose-700" />
      </div>

      <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="relative">
          <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar por tipo, descripción, quién lo pidió o aprobó, motivo…"
            className="w-full rounded-xl border border-[#4FAEB2]/25 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-800 shadow-sm transition placeholder:text-slate-400 hover:border-[#4FAEB2]/50 focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/25" />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <label className="text-xs font-semibold text-slate-500">Desde
            <FechaSelect value={desde} onChange={(e) => setDesde(e.target.value)} className={SEL} /></label>
          <label className="text-xs font-semibold text-slate-500">Hasta
            <FechaSelect value={hasta} onChange={(e) => setHasta(e.target.value)} className={SEL} /></label>
          <label className="text-xs font-semibold text-slate-500">Estado
            <select value={estado} onChange={(e) => setEstado(e.target.value)} className={SEL}>
              <option value="">Todos</option>
              <option value="borrador">Pendientes</option>
              <option value="aprobado">Aprobados</option>
              <option value="rechazado">Rechazados</option>
              <option value="anulado">Anulados</option>
            </select></label>
          <label className="text-xs font-semibold text-slate-500">Tipo de gasto
            <select value={tipo} onChange={(e) => setTipo(e.target.value)} className={SEL}>
              <option value="">Todos</option>
              {tipos.map((t) => <option key={t} value={t}>{t}</option>)}
            </select></label>
          <label className="text-xs font-semibold text-slate-500">Recurrencia
            <select value={recurrencia} onChange={(e) => setRecurrencia(e.target.value)} className={SEL}>
              <option value="">Todas</option>
              <option value="unico">Único</option>
              <option value="mensual">Mensual</option>
            </select></label>
          <div className="flex items-end">
            <button onClick={limpiar} disabled={!hayFiltros} className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-500 hover:bg-slate-50 disabled:opacity-40">Limpiar filtros</button>
          </div>
        </div>
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full min-w-[980px] text-left text-sm">
          <thead className="border-b bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2.5 pl-5">Fecha</th>
              <th className="px-3 py-2.5">Tipo de gasto</th>
              <th className="px-3 py-2.5">Descripción</th>
              <th className="px-3 py-2.5">Solicitó</th>
              <th className="px-3 py-2.5">Resolvió</th>
              <th className="px-3 py-2.5 text-center">Recurrencia</th>
              <th className="px-3 py-2.5 text-right">Total</th>
              <th className="px-3 py-2.5 pr-5">Estado</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={8} className="px-5 py-10 text-center text-sm text-slate-400">Cargando…</td></tr>
            ) : filtrados.length === 0 ? (
              <tr><td colSpan={8} className="px-5 py-10 text-center text-sm text-slate-400">{hayFiltros ? "Ningún gasto coincide con los filtros." : "Todavía no hay gastos cargados."}</td></tr>
            ) : filtrados.map((g) => {
              const e = estadoDe(g.estado);
              return (
                <tr key={g.id} onClick={() => setViendo(g)} title="Ver detalle del gasto"
                  className="cursor-pointer border-b border-slate-50 last:border-0 hover:bg-[#4FAEB2]/[0.06]">
                  <td className="whitespace-nowrap py-3 pl-5 text-xs tabular-nums text-slate-600">{dia(g.fecha)}</td>
                  <td className="px-3 py-3 font-semibold text-slate-800">{g.categoria || "—"}</td>
                  <td className="px-3 py-3 text-xs text-slate-500">{g.descripcion || "—"}</td>
                  <td className="px-3 py-3 text-xs text-slate-600">{g.solicitado_por || "—"}</td>
                  <td className="px-3 py-3 text-xs text-slate-600">{g.estado === "rechazado" ? g.rechazado_por || "—" : g.estado === "aprobado" ? g.aprobado_por || "—" : "—"}</td>
                  <td className="px-3 py-3 text-center text-xs text-slate-600">{g.recurrente ? "Mensual" : "Único"}</td>
                  <td className="whitespace-nowrap px-3 py-3 text-right font-bold tabular-nums text-slate-900">{gs(g.total ?? g.monto ?? 0)}</td>
                  <td className="py-3 pr-5"><span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${e.cls}`}>{e.label}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {viendo && <DetalleGasto g={viendo} onClose={() => setViendo(null)} />}
    </div>
  );
}

function Kpi({ label, valor, clase = "border-slate-100 bg-slate-50", texto = "text-slate-800" }: { label: string; valor: string; clase?: string; texto?: string }) {
  return (
    <div className={`rounded-xl border px-4 py-3 ${clase}`}>
      <p className="text-xs text-slate-500">{label}</p>
      <p className={`text-lg font-bold tabular-nums ${texto}`}>{valor}</p>
    </div>
  );
}

function Dato({ l, v }: { l: string; v: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">{l}</dt>
      <dd className="mt-0.5 text-sm font-semibold text-slate-800 [overflow-wrap:anywhere]">{v}</dd>
    </div>
  );
}

/** Detalle completo de un gasto: datos, cálculo del total y trazabilidad (quién y por qué). */
function DetalleGasto({ g, onClose }: { g: Gasto; onClose: () => void }) {
  const e = estadoDe(g.estado);
  const total = g.total ?? g.monto ?? 0;
  const esUSD = g.moneda === "USD";
  const baseGs = esUSD ? Math.round((g.monto_origen ?? 0) * (g.tipo_cambio ?? 0)) : Math.round(g.monto_origen ?? total);
  const interes = g.internacional ? total - baseGs : 0;
  return (
    <CapaModal onClose={onClose} z="z-[120]">
      <div className={`flex w-full max-w-xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-black/5 ${ALTO_MAX_MODAL}`}>
        <div className="relative flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-[#4FAEB2]/12 via-white to-white px-5 py-4">
          <span className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-[#4FAEB2] to-[#3F8E91]" />
          <div className="min-w-0">
            <h2 className="text-lg font-semibold tracking-tight text-slate-900">{g.categoria || "Gasto"}</h2>
            <p className="text-xs text-slate-500 [overflow-wrap:anywhere]">{g.descripcion || "Sin descripción"}</p>
          </div>
          <button onClick={onClose} aria-label="Cerrar" className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700">
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto bg-slate-50/50 p-5">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${e.cls}`}>{e.label}</span>
            <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">{g.recurrente ? "Mensual" : "Único"}</span>
            {g.internacional ? <span className="rounded-full bg-sky-50 px-2.5 py-1 text-[11px] font-semibold text-sky-700">Compra internacional</span> : null}
          </div>

          {g.estado === "rechazado" && (
            <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
              <p className="font-semibold">Rechazado{g.rechazado_por ? ` por ${g.rechazado_por}` : ""}{g.rechazado_at ? ` · ${fechaHora(g.rechazado_at)}` : ""}</p>
              <p className="mt-0.5 text-xs"><b>Motivo:</b> {g.motivo_rechazo || "—"}</p>
            </div>
          )}
          {g.estado === "aprobado" && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              <p className="font-semibold">Aprobado{g.aprobado_por ? ` por ${g.aprobado_por}` : ""}{g.aprobado_at ? ` · ${fechaHora(g.aprobado_at)}` : ""}</p>
            </div>
          )}
          {g.estado === "borrador" && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
              <p className="font-semibold">Pendiente de aprobación</p>
              <p className="mt-0.5 text-xs">Se aprueba o rechaza desde <Link href="/gastos" className="font-semibold underline">Gastos</Link>.</p>
            </div>
          )}

          <dl className="grid grid-cols-2 gap-x-5 gap-y-4 rounded-2xl border border-slate-200/70 bg-white p-4">
            <Dato l="Solicitó" v={g.solicitado_por || "—"} />
            <Dato l="Cargado" v={fechaHora(g.created_at)} />
            <Dato l="Fecha del gasto" v={dia(g.fecha)} />
            <Dato l="Método de pago" v={g.metodo_pago || "—"} />
            {g.recurrente ? <Dato l="Vencimiento" v={g.dia_vencimiento ? `Día ${g.dia_vencimiento} de cada mes (próximo: ${dia(g.fecha_vencimiento)})` : dia(g.fecha_vencimiento)} /> : null}
            {g.recurrente ? <Dato l="Hora del aviso" v={g.hora_aviso ? String(g.hora_aviso).slice(0, 5) : "—"} /> : null}
            {g.numero ? <Dato l="Número" v={g.numero} /> : null}
          </dl>

          <div className="space-y-1.5 rounded-2xl border border-[#4FAEB2]/25 bg-gradient-to-br from-[#4FAEB2]/[0.07] to-transparent p-4 text-sm">
            {esUSD && g.monto_origen != null ? (
              <>
                <div className="flex justify-between text-slate-600"><span>Monto en dólares</span><span className="tabular-nums">{usd(g.monto_origen)}</span></div>
                <div className="flex justify-between text-slate-600"><span>Cotización usada</span><span className="tabular-nums">{gs(g.tipo_cambio ?? 0)} por US$ 1</span></div>
              </>
            ) : null}
            {g.internacional ? (
              <>
                <div className="flex justify-between text-slate-600"><span>Base</span><span className="tabular-nums">{gs(baseGs)}</span></div>
                <div className="flex justify-between text-slate-600"><span>Interés internacional 10 %</span><span className="tabular-nums">{gs(interes)}</span></div>
              </>
            ) : null}
            <div className="mt-0.5 flex items-center justify-between border-t border-[#4FAEB2]/20 pt-2.5">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">Total</span>
              <span className="text-lg font-bold tabular-nums text-[#2f6f72]">{gs(total)}</span>
            </div>
          </div>
        </div>

        <div className="flex shrink-0 justify-end border-t border-slate-100 bg-white p-4">
          <button onClick={onClose} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50">Cerrar</button>
        </div>
      </div>
    </CapaModal>
  );
}
