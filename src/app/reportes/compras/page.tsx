"use client";

/**
 * Reporte de Compras (facturas de proveedor registradas). Movido desde el módulo
 * Compras a Reportes: lista completa con filtros, buscador y paginación.
 * Usa el backend erp2 (/api/compras-gastos), que ya soporta desde/hasta, proveedor,
 * tipo de pago, estado, búsqueda (control, proveedor, comprobante, producto) y totales.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/erp2/lib/api/client-fetch";
import { ProveedorErp2 } from "@/erp2/lib/sesion/ProveedorErp2";
import { DetalleCompra } from "@/erp2/modules/compras/DetalleCompra";
import { getProveedores } from "@/lib/proveedores/storage";
import type { Proveedor } from "@/lib/proveedores/types";
import { FechaSelect } from "@/components/ui/FechaSelect";

type Fila = {
  id: string; numero: string | null; estado: string; fecha: string;
  proveedor_nombre: string | null; comprobante: string | null; tipo_comprobante: string | null;
  tipo_pago: "contado" | "credito"; oc_numero: string | null; total: number; moneda: string; productos: number;
};
type Respuesta = { rows: Fila[]; total: number; total_monto: number; total_mercaderia: number; total_gastos: number; total_iva: number };

const POR_PAGINA = 50;
const gs = (n: number) => `₲ ${Math.round(Number(n) || 0).toLocaleString("es-PY")}`;
const monto = (n: number, moneda: string) =>
  moneda === "USD" ? `US$ ${Number(n).toLocaleString("es-PY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}` : gs(n);
const fechaCorta = (s?: string | null) => (s ? new Date(s).toLocaleDateString("es-PY", { timeZone: "America/Asuncion" }) : "—");

export default function ReporteComprasPage() {
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [proveedor, setProveedor] = useState("");
  const [tipoPago, setTipoPago] = useState("");
  const [estado, setEstado] = useState("");
  const [q, setQ] = useState("");
  const [qAplicada, setQAplicada] = useState("");
  const [pagina, setPagina] = useState(1);
  const [proveedores, setProveedores] = useState<Proveedor[]>([]);

  const [data, setData] = useState<Respuesta | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verId, setVerId] = useState<string | null>(null);

  const qs = useMemo(() => {
    const p = new URLSearchParams();
    if (desde) p.set("desde", desde);
    if (hasta) p.set("hasta", hasta);
    if (proveedor) p.set("proveedor", proveedor);
    if (tipoPago) p.set("tipo_pago", tipoPago);
    if (estado) p.set("estado", estado);
    if (qAplicada) p.set("q", qAplicada);
    p.set("por_pagina", String(POR_PAGINA));
    p.set("pagina", String(pagina));
    return p.toString();
  }, [desde, hasta, proveedor, tipoPago, estado, qAplicada, pagina]);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      setData(await apiFetch<Respuesta>(`/api/compras-gastos?${qs}`));
    } catch (e) { setError(e instanceof Error ? e.message : "Error de red"); setData(null); }
    finally { setLoading(false); }
  }, [qs]);

  useEffect(() => { getProveedores().then((p) => setProveedores(p.filter((x) => x.estado === "activo"))).catch(() => {}); }, []);
  useEffect(() => { load(); }, [load]);

  // Buscar/filtrar vuelve a la página 1.
  function aplicar() { setQAplicada(q.trim()); setPagina(1); }
  function limpiar() { setDesde(""); setHasta(""); setProveedor(""); setTipoPago(""); setEstado(""); setQ(""); setQAplicada(""); setPagina(1); }

  const rows = data?.rows ?? [];
  const totalDocs = data?.total ?? 0;
  const paginas = Math.max(1, Math.ceil(totalDocs / POR_PAGINA));

  return (
    <ProveedorErp2>
    <div className="w-full min-w-0 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <nav className="mb-1 text-xs text-slate-500">
            <Link href="/reportes" className="hover:text-[#4FAEB2]">Reportes</Link> / <span className="font-semibold text-slate-700">Compras</span>
          </nav>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Compras</h1>
          <p className="mt-1 text-sm text-slate-500">Facturas de proveedor registradas (impactan stock). Filtrá o buscá (por control, proveedor, comprobante o producto). Tocá una fila para ver el detalle completo.</p>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Kpi label="Compras" valor={String(totalDocs)} />
        <Kpi label="Total" valor={gs(data?.total_monto ?? 0)} />
        <Kpi label="Mercadería" valor={gs(data?.total_mercaderia ?? 0)} />
        <Kpi label="IVA" valor={gs(data?.total_iva ?? 0)} />
      </div>

      {/* Filtros + buscador */}
      <div className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="relative">
          <svg className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></svg>
          <input value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") aplicar(); }}
            placeholder="Buscar por N° de control, proveedor, comprobante o producto…"
            className="w-full rounded-xl border border-[#4FAEB2]/25 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-800 shadow-sm transition placeholder:text-slate-400 hover:border-[#4FAEB2]/50 focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/25" />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
          <label className="text-xs font-semibold text-slate-500">Desde
            <FechaSelect value={desde} onChange={(e) => { setDesde(e.target.value); setPagina(1); }} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm" /></label>
          <label className="text-xs font-semibold text-slate-500">Hasta
            <FechaSelect value={hasta} onChange={(e) => { setHasta(e.target.value); setPagina(1); }} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm" /></label>
          <label className="text-xs font-semibold text-slate-500">Proveedor
            <select value={proveedor} onChange={(e) => { setProveedor(e.target.value); setPagina(1); }} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm">
              <option value="">Todos</option>
              {proveedores.map((p) => <option key={p.id} value={String(p.id)}>{p.nombre}</option>)}
            </select></label>
          <label className="text-xs font-semibold text-slate-500">Pago
            <select value={tipoPago} onChange={(e) => { setTipoPago(e.target.value); setPagina(1); }} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm">
              <option value="">Todos</option>
              <option value="contado">Contado</option>
              <option value="credito">Crédito</option>
            </select></label>
          <label className="text-xs font-semibold text-slate-500">Estado
            <select value={estado} onChange={(e) => { setEstado(e.target.value); setPagina(1); }} className="mt-1 w-full rounded-lg border border-slate-200 px-2 py-1.5 text-sm">
              <option value="">Todos</option>
              <option value="vigente">Registradas</option>
              <option value="anulado">Anuladas</option>
            </select></label>
          <div className="flex items-end gap-1.5">
            <button onClick={aplicar} className="flex-1 rounded-lg bg-[#4FAEB2] px-3 py-2 text-sm font-semibold text-white hover:bg-[#3F8E91]">Buscar</button>
            <button onClick={limpiar} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-500 hover:bg-slate-50">Limpiar</button>
          </div>
        </div>
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}

      {/* Tabla */}
      <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white shadow-sm">
        <table className="w-full min-w-[920px] text-left text-sm">
          <thead className="border-b bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
            <tr>
              <th className="px-3 py-2.5 pl-5">Control</th>
              <th className="px-3 py-2.5">Proveedor</th>
              <th className="px-3 py-2.5">Comprobante</th>
              <th className="px-3 py-2.5 text-center">Ítems</th>
              <th className="px-3 py-2.5 text-right">Total</th>
              <th className="px-3 py-2.5">Pago</th>
              <th className="px-3 py-2.5">OC</th>
              <th className="px-3 py-2.5">Fecha</th>
              <th className="px-3 py-2.5 pr-5">Estado</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={9} className="px-5 py-10 text-center text-sm text-slate-400">Cargando…</td></tr>
            ) : rows.length === 0 ? (
              <tr><td colSpan={9} className="px-5 py-10 text-center text-sm text-slate-400">No hay compras que coincidan.</td></tr>
            ) : rows.map((c) => (
              <tr key={c.id} onClick={() => setVerId(c.id)} title="Ver detalle de la compra"
                className={`cursor-pointer border-b border-slate-50 last:border-0 hover:bg-[#4FAEB2]/[0.06] ${c.estado === "anulado" ? "opacity-60" : ""}`}>
                <td className="whitespace-nowrap py-3 pl-5 font-mono text-xs font-semibold text-slate-800">{c.numero ?? "—"}</td>
                <td className="px-3 py-3 font-semibold text-slate-800">{c.proveedor_nombre ?? "—"}</td>
                <td className="px-3 py-3 text-xs text-slate-500">{[c.tipo_comprobante, c.comprobante].filter(Boolean).join(" ") || "—"}</td>
                <td className="px-3 py-3 text-center tabular-nums text-slate-600">{c.productos ?? "—"}</td>
                <td className="whitespace-nowrap px-3 py-3 text-right font-bold tabular-nums text-slate-900">{monto(c.total, c.moneda)}</td>
                <td className="px-3 py-3 text-xs text-slate-600">{c.tipo_pago === "credito" ? "Crédito" : "Contado"}</td>
                <td className="px-3 py-3 font-mono text-xs text-slate-500">{c.oc_numero ?? "—"}</td>
                <td className="whitespace-nowrap px-3 py-3 text-xs text-slate-600">{fechaCorta(c.fecha)}</td>
                <td className="py-3 pr-5">
                  <span className={`inline-flex rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${c.estado === "anulado" ? "bg-rose-50 text-rose-600" : "bg-emerald-50 text-emerald-700"}`}>
                    {c.estado === "anulado" ? "Anulada" : "Registrada"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Paginación */}
      {totalDocs > POR_PAGINA && (
        <div className="flex items-center justify-between gap-3 text-sm">
          <span className="text-slate-500">{totalDocs} compras · página {pagina} de {paginas}</span>
          <div className="flex gap-2">
            <button disabled={pagina <= 1 || loading} onClick={() => setPagina((p) => Math.max(1, p - 1))}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-40">Anterior</button>
            <button disabled={pagina >= paginas || loading} onClick={() => setPagina((p) => Math.min(paginas, p + 1))}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-600 transition hover:bg-slate-50 disabled:opacity-40">Siguiente</button>
          </div>
        </div>
      )}
    </div>
    {verId && <DetalleCompra id={verId} onClose={() => setVerId(null)} onAnulada={() => { setVerId(null); load(); }} />}
    </ProveedorErp2>
  );
}

function Kpi({ label, valor }: { label: string; valor: string }) {
  return (
    <div className="rounded-xl border border-slate-100 bg-slate-50 px-4 py-3">
      <p className="text-xs text-slate-400">{label}</p>
      <p className="text-lg font-bold tabular-nums text-slate-800">{valor}</p>
    </div>
  );
}
