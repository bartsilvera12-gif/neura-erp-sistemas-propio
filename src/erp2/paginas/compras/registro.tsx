"use client";

/**
 * Registro de compras ya resueltas (Reportes): pagadas y rechazadas, con quién aprobó,
 * quién pagó y cuándo. Buscador sin tildes ni mayúsculas. Tocar una fila abre la orden.
 */
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Search } from "lucide-react";
import { apiFetch } from "@/erp2/lib/api/client-fetch";
import { TZ_PY } from "@/erp2/lib/fecha/paraguay";
import { DetalleOrden } from "./ordenes";

type FilaCurso = {
  id: string; numero_oc: string; fecha: string; proveedor_nombre: string | null; estado: string; total: number; moneda?: string;
  usuario_nombre?: string | null; observacion?: string | null;
  pago_metodo?: string | null; pago_referencia?: string | null; pago_confirmado_at?: string | null; pago_por?: string | null;
  aprobada_at?: string | null; aprobada_por?: string | null; rechazada_at?: string | null; rechazada_por?: string | null; motivo_rechazo?: string | null;
};

const gs = (v: number | string) => `Gs. ${Math.round(Number(v) || 0).toLocaleString("es-PY")}`;
const usd = (v: number | string) => `US$ ${(Number(v) || 0).toLocaleString("es-PY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const montoOC = (o: { total: number | string; moneda?: string }) => (o.moneda === "USD" ? usd(o.total) : gs(o.total));
const TH = "whitespace-nowrap px-3 py-3 text-left text-[11px] font-bold uppercase tracking-wider text-[var(--brand)]";
const THEAD = "border-b-2 border-[var(--brand)]/15 bg-[var(--brand)]/5";
const CARD = "overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm";
const fechaHora = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("es-PY", { timeZone: TZ_PY, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
/** Para buscar sin tildes ni mayúsculas. */
const plano = (t: unknown) => String(t ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();


export default function RegistroCompras() {
  const [viendo, setViendo] = useState<string | null>(null);
  const [recarga, setRecarga] = useState(0);
  const [cargando, setCargando] = useState(true);
  const [hechas, setHechas] = useState<FilaCurso[]>([]);
  const [buscar, setBuscar] = useState("");

  // Registro: compras ya pagadas y solicitudes rechazadas.
  useEffect(() => {
    let cancel = false;
    apiFetch<{ rows: FilaCurso[] }>(`/api/ordenes-compra?historial=1&por_pagina=100`)
      .then((r) => { if (!cancel) setHechas(r.rows ?? []); }).catch(() => {}).finally(() => { if (!cancel) setCargando(false); });
    return () => { cancel = true; };
  }, [recarga]);

  const hechasFiltradas = useMemo(() => {
    const palabras = plano(buscar).split(/\s+/).filter(Boolean);
    if (!palabras.length) return hechas;
    return hechas.filter((h) => {
      const texto = plano([h.numero_oc, h.proveedor_nombre, h.observacion, h.usuario_nombre, h.aprobada_por, h.pago_por, h.rechazada_por, h.motivo_rechazo, h.pago_referencia, h.pago_metodo].join(" "));
      return palabras.every((p) => texto.includes(p));
    });
  }, [hechas, buscar]);

  const totalPagado = useMemo(() => hechasFiltradas.filter((h) => h.estado !== "rechazada" && h.moneda !== "USD").reduce((t, h) => t + Number(h.total || 0), 0), [hechasFiltradas]);

  return (
    <div className="space-y-5 pb-10">
      <div className="flex items-start gap-3">
        <Link href="/reportes" aria-label="Volver a reportes" className="mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 hover:border-slate-300">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[var(--brand)]">Reportes</p>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Compras aprobadas y pagadas</h1>
          <p className="mt-1 text-sm text-slate-500">Registro de las compras ya resueltas. Total pagado en lo que se ve: <b className="text-slate-800">{gs(totalPagado)}</b>.</p>
        </div>
      </div>

      <section className={CARD}>
        <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
          <span className="grid h-7 min-w-7 place-items-center rounded-full bg-slate-500 px-2 text-xs font-bold text-white">{hechas.length}</span>
          <div className="min-w-0 flex-1">
            <h3 className="text-sm font-semibold text-slate-800">Registro de compras</h3>
            <p className="text-xs text-slate-500">Lo ya pagado y lo rechazado: quién lo aprobó, quién lo pagó y cuándo.</p>
          </div>
          <label className="relative w-full sm:w-64">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input value={buscar} onChange={(e) => setBuscar(e.target.value)} placeholder="Buscar por N°, proveedor, cliente…"
              className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-8 pr-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-[var(--brand)] focus:outline-none" />
          </label>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-sm">
            <thead className={THEAD}>
              <tr>
                <th className={`${TH} pl-5`}>N° OC</th>
                <th className={TH}>Proveedor</th>
                <th className={TH}>Detalle</th>
                <th className={`${TH} text-right`}>Costo</th>
                <th className={TH}>Aprobó</th>
                <th className={TH}>Pago</th>
                <th className={`${TH} pr-5`}>Estado</th>
              </tr>
            </thead>
            <tbody>
              {hechasFiltradas.length === 0 ? (
                <tr><td colSpan={7} className="px-5 py-10 text-center text-sm text-slate-400">{cargando ? "Cargando…" : hechas.length ? "Nada coincide con la búsqueda." : "Todavía no hay compras pagadas ni rechazadas."}</td></tr>
              ) : hechasFiltradas.map((h) => {
                const rechazada = h.estado === "rechazada";
                return (
                  <tr key={h.id} onClick={() => setViendo(h.id)} className="cursor-pointer border-b border-slate-50 align-top last:border-0 hover:bg-slate-50/60">
                    <td className="whitespace-nowrap py-3 pl-5 font-mono text-xs font-semibold text-slate-800">{h.numero_oc}</td>
                    <td className="px-3 py-3 font-semibold text-slate-800">{h.proveedor_nombre ?? "—"}</td>
                    <td className="max-w-[240px] px-3 py-3 text-xs text-slate-600"><span className="line-clamp-2">{h.observacion || (h.usuario_nombre ? `Pidió ${h.usuario_nombre}` : "—")}</span></td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-bold tabular-nums text-slate-900">{Number(h.total) ? montoOC(h) : "—"}</td>
                    <td className="px-3 py-3 text-xs text-slate-600">
                      {rechazada ? "—" : <>{h.aprobada_por ?? "—"}{h.aprobada_at ? <span className="block text-[11px] text-slate-400">{fechaHora(h.aprobada_at)}</span> : null}</>}
                    </td>
                    <td className="px-3 py-3 text-xs text-slate-600">
                      {rechazada ? (
                        <>{h.rechazada_por ? `Rechazó ${h.rechazada_por}` : "—"}{h.motivo_rechazo ? <span className="block text-[11px] text-rose-600">Motivo: {h.motivo_rechazo}</span> : null}</>
                      ) : (
                        <>{h.pago_por ?? "—"}<span className="block text-[11px] text-slate-400">{[fechaHora(h.pago_confirmado_at), h.pago_metodo, h.pago_referencia ? `ref. ${h.pago_referencia}` : ""].filter(Boolean).join(" · ")}</span></>
                      )}
                    </td>
                    <td className="py-3 pl-3 pr-5">
                      <span className={`inline-flex whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${rechazada ? "bg-rose-50 text-rose-700" : "bg-emerald-50 text-emerald-700"}`}>{rechazada ? "Rechazada" : "Pagada"}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>


      {viendo ? <DetalleOrden id={viendo} editarInicial={false} onClose={() => setViendo(null)} onCambio={() => setRecarga((k) => k + 1)} /> : null}
    </div>
  );
}
