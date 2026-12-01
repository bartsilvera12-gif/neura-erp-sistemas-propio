"use client";

/**
 * Pestaña "Compras" del módulo 2-en-1 (estilo Ferretería/Zentra):
 *   · Arriba: órdenes de compra POR CONFIRMAR (pendientes de recibir) → "Revisar" / "Confirmar recepción".
 *   · Abajo: facturas de proveedor registradas (impactan stock) desde /api/v2/compras-gastos.
 * Reutiliza el backend existente del 2.0; no toca la base.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "@/lib/api/fetch-with-supabase-session";

const fmt = (v: number | string) => Math.round(Number(v) || 0).toLocaleString("es-PY");
const nn = (v: number | string | undefined | null) => Number(v) || 0;
const fecha = (s: string | null | undefined) => (s ?? "").slice(0, 10);

type OrdenLite = {
  id: string; numero: string; proveedor_nombre: string | null; estado: string;
  fecha: string; total_estimado: string | number;
  cant_solicitada?: number; cant_recibida?: number; cant_pendiente?: number;
};
type CompraFila = {
  id: string; numero: string | null; proveedor_nombre: string | null; fecha: string;
  comprobante: string | null; tipo_comprobante: string | null; oc_numero: string | null;
  total: number; estado: string; tipo?: string;
};

const ESTADO_OC: Record<string, { label: string; cls: string }> = {
  aprobada: { label: "Pendiente", cls: "bg-amber-50 text-amber-700" },
  parcialmente_recibida: { label: "Recibida parcial", cls: "bg-blue-50 text-blue-700" },
};

export default function ComprasTab({ onRevisar, onConfirmarRecepcion }: {
  onRevisar: (id: string) => void;
  onConfirmarRecepcion: (id: string) => void;
}) {
  const [ordenes, setOrdenes] = useState<OrdenLite[]>([]);
  const [compras, setCompras] = useState<CompraFila[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cargar = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const [ro, rc] = await Promise.all([
        apiFetch("/api/ordenes"),
        apiFetch("/api/v2/compras-gastos?por_pagina=25"),
      ]);
      const jo = await ro.json().catch(() => ({}));
      if (ro.ok && jo?.success) setOrdenes((jo.data?.ordenes ?? []) as OrdenLite[]);
      else setError(jo?.error ?? `Error ${ro.status}`);
      const jc = await rc.json().catch(() => ({}));
      if (rc.ok && jc?.ok) setCompras((jc.data?.rows ?? []) as CompraFila[]);
    } catch (e) { setError(e instanceof Error ? e.message : "Error de red"); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  const porConfirmar = useMemo(
    () => ordenes.filter((o) => ["aprobada", "parcialmente_recibida"].includes(o.estado) && nn(o.cant_pendiente) > 0),
    [ordenes]
  );

  return (
    <div className="w-full min-w-0 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <nav className="mb-1 text-xs text-slate-500">
            <span className="font-semibold text-slate-700">Compras</span>
          </nav>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Compras</h1>
          <p className="mt-1 text-sm text-slate-500">Facturas de proveedor registradas (impactan stock).</p>
        </div>
        <button onClick={cargar} className="rounded-xl border border-slate-200 px-4 py-2.5 text-sm font-semibold text-slate-600 hover:bg-slate-50">
          Actualizar
        </button>
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

      {/* Órdenes de compra por confirmar (pendientes de recibir) */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="flex items-center gap-3 border-b border-slate-100 px-4 py-3">
          <span className="grid h-7 min-w-7 place-items-center rounded-full bg-[#4FAEB2] px-2 text-xs font-bold text-white">{porConfirmar.length}</span>
          <div>
            <h2 className="text-sm font-semibold text-slate-800">Órdenes de compra por confirmar</h2>
            <p className="text-xs text-slate-500">Pedidos al proveedor pendientes de recibir. Revisá cada uno y confirmá lo que llegó.</p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-sm">
            <thead className="border-b bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2.5 text-left">N° OC</th>
                <th className="px-3 py-2.5 text-left">Fecha</th>
                <th className="px-3 py-2.5 text-left">Proveedor</th>
                <th className="px-3 py-2.5 text-right">Pendiente</th>
                <th className="px-3 py-2.5 text-right">Total estimado</th>
                <th className="px-3 py-2.5 text-left">Estado</th>
                <th className="px-3 py-2.5" />
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="px-3 py-8 text-center text-slate-400">Cargando…</td></tr>
              ) : porConfirmar.length === 0 ? (
                <tr><td colSpan={7} className="px-3 py-8 text-center text-slate-400">No hay órdenes pendientes de recibir.</td></tr>
              ) : porConfirmar.map((o) => {
                const e = ESTADO_OC[o.estado] ?? { label: o.estado, cls: "bg-slate-100 text-slate-600" };
                return (
                  <tr key={o.id} className="border-b last:border-0 hover:bg-slate-50/60">
                    <td className="px-3 py-2 font-mono text-xs font-semibold text-slate-800">{o.numero}</td>
                    <td className="px-3 py-2">{fecha(o.fecha)}</td>
                    <td className="px-3 py-2">{o.proveedor_nombre ?? "—"}</td>
                    <td className="px-3 py-2 text-right tabular-nums font-medium text-amber-700">{fmt(o.cant_pendiente ?? 0)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmt(o.total_estimado)}</td>
                    <td className="px-3 py-2"><span className={`rounded px-2 py-0.5 text-xs font-medium ${e.cls}`}>{e.label}</span></td>
                    <td className="px-3 py-2 text-right whitespace-nowrap">
                      <button onClick={() => onRevisar(o.id)} className="text-xs font-semibold text-[#3F8E91] hover:underline">Revisar</button>
                      <button onClick={() => onConfirmarRecepcion(o.id)}
                        className="ml-3 rounded-lg bg-[#4FAEB2] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#3F8E91]">
                        Confirmar recepción
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Facturas de proveedor registradas */}
      <section className="rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-100 px-4 py-3">
          <h2 className="text-sm font-semibold text-slate-800">Facturas de proveedor registradas</h2>
          <p className="text-xs text-slate-500">Compras que impactan stock (últimas 25).</p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[880px] text-sm">
            <thead className="border-b bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2.5 text-left">N°</th>
                <th className="px-3 py-2.5 text-left">Fecha</th>
                <th className="px-3 py-2.5 text-left">Proveedor</th>
                <th className="px-3 py-2.5 text-left">Comprobante</th>
                <th className="px-3 py-2.5 text-left">OC</th>
                <th className="px-3 py-2.5 text-right">Total</th>
                <th className="px-3 py-2.5 text-left">Estado</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="px-3 py-8 text-center text-slate-400">Cargando…</td></tr>
              ) : compras.length === 0 ? (
                <tr><td colSpan={7} className="px-3 py-8 text-center text-slate-400">Todavía no hay compras registradas.</td></tr>
              ) : compras.map((c) => (
                <tr key={c.id} className="border-b last:border-0 hover:bg-slate-50/60">
                  <td className="px-3 py-2 font-mono text-xs font-semibold text-slate-800">{c.numero ?? "—"}</td>
                  <td className="px-3 py-2">{fecha(c.fecha)}</td>
                  <td className="px-3 py-2">{c.proveedor_nombre ?? "—"}</td>
                  <td className="px-3 py-2">{c.comprobante ? `${c.tipo_comprobante ?? "Factura"} ${c.comprobante}` : "—"}</td>
                  <td className="px-3 py-2 font-mono text-xs text-slate-600">{c.oc_numero ?? "—"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmt(c.total)}</td>
                  <td className="px-3 py-2">
                    <span className={`rounded px-2 py-0.5 text-xs font-medium ${c.estado === "anulado" ? "bg-red-50 text-red-700" : "bg-emerald-50 text-emerald-700"}`}>
                      {c.estado === "anulado" ? "Anulada" : "Registrada"}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
