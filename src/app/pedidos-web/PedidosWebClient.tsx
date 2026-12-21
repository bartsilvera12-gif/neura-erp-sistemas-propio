"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "@/lib/api/fetch-with-supabase-session";

type ClienteJson = { nombre?: string; wa?: string; email?: string; apellido?: string };

interface PedidoRow {
  id: number;
  codigo: string;
  estado: string;
  total: number;
  modo: string | null;
  ciudad: string | null;
  zona: string | null;
  dir: string | null;
  obs: string | null;
  pago: string | null;
  cliente: ClienteJson | null;
  creado: string;
  vendedor_usuario_id: string | null;
  vendedor_nombre: string | null;
  items_count: number;
  unidades_total: number;
  fastrax_pedido_id: number | null;
  fastrax_estado: string | null;
  sit_fastrax: number | null;
  fastrax_error: string | null;
}

const SIT_LABEL: Record<number, string> = {
  1: "Emitido", 2: "Borrado", 3: "Pagado", 4: "Separando", 5: "Separado",
  6: "Expedido", 7: "Entregado", 8: "RMA", 9: "Devuelto",
};

function FastraxBadge({ p }: { p: PedidoRow }) {
  if (!p.fastrax_estado) {
    return <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-500">pendiente</span>;
  }
  if (p.fastrax_estado === "error") {
    return <span title={p.fastrax_error ?? ""} className="inline-flex items-center gap-1 rounded-md bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-700 ring-1 ring-red-200">error</span>;
  }
  const sitLbl = p.sit_fastrax ? SIT_LABEL[p.sit_fastrax] : null;
  const color =
    p.sit_fastrax === 7 ? "bg-emerald-50 text-emerald-700 ring-emerald-200"
    : p.sit_fastrax === 6 ? "bg-cyan-50 text-cyan-700 ring-cyan-200"
    : p.sit_fastrax === 4 || p.sit_fastrax === 5 ? "bg-purple-50 text-purple-700 ring-purple-200"
    : p.sit_fastrax === 3 ? "bg-indigo-50 text-indigo-700 ring-indigo-200"
    : "bg-blue-50 text-blue-700 ring-blue-200";
  return (
    <div className="flex flex-col items-start gap-0.5">
      <span className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium ring-1 ${color}`}>
        {sitLbl ?? "Enviado"}
      </span>
      {p.fastrax_pedido_id ? <span className="text-[10px] text-slate-400">#{p.fastrax_pedido_id}</span> : null}
    </div>
  );
}

interface PedidoItem {
  id: number;
  producto: string;
  nombre: string;
  marca: string | null;
  variante: string | null;
  precio: number;
  cantidad: number;
}

const ESTADOS: Record<string, string> = {
  "Pendiente de confirmación": "bg-amber-50 text-amber-800 ring-amber-200",
  "Confirmado":                "bg-blue-50 text-blue-700 ring-blue-200",
  "Pagado":                    "bg-indigo-50 text-indigo-700 ring-indigo-200",
  "Preparando":                "bg-purple-50 text-purple-700 ring-purple-200",
  "Despachado":                "bg-cyan-50 text-cyan-700 ring-cyan-200",
  "Entregado":                 "bg-emerald-50 text-emerald-700 ring-emerald-200",
  "Cancelado":                 "bg-red-50 text-red-700 ring-red-200",
};
const ESTADOS_LIST = Object.keys(ESTADOS);

const fmtGs = (v: number | string) =>
  "Gs. " + Math.round(Number(v) || 0).toLocaleString("es-PY");

const fmtFecha = (iso: string) => {
  const d = new Date(iso);
  return d.toLocaleDateString("es-PY", { day: "2-digit", month: "2-digit", year: "2-digit" }) +
    " " + d.toLocaleTimeString("es-PY", { hour: "2-digit", minute: "2-digit" });
};

export default function PedidosWebClient() {
  const [pedidos, setPedidos] = useState<PedidoRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [estado, setEstado] = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [q, setQ] = useState("");
  const [detalle, setDetalle] = useState<PedidoRow | null>(null);
  const [detalleItems, setDetalleItems] = useState<PedidoItem[]>([]);
  const [savingId, setSavingId] = useState<number | null>(null);
  const [vendedores, setVendedores] = useState<{ id: string; nombre: string }[]>([]);

  useEffect(() => {
    void apiFetch("/api/pedidos-web/vendedores", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { success?: boolean; data?: { vendedores: { id: string; nombre: string }[] } }) => {
        if (j.success) setVendedores(j.data?.vendedores ?? []);
      })
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams();
      if (estado) sp.set("estado", estado);
      if (desde) sp.set("desde", desde);
      if (hasta) sp.set("hasta", hasta);
      if (q.trim()) sp.set("q", q.trim());
      const res = await apiFetch(`/api/pedidos-web?${sp.toString()}`, { cache: "no-store" });
      const json = (await res.json()) as { success?: boolean; data?: { pedidos: PedidoRow[] }; error?: string };
      if (!res.ok || !json.success) {
        setError(json.error ?? "No se pudieron cargar los pedidos.");
        setPedidos([]);
      } else {
        setPedidos(json.data?.pedidos ?? []);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al cargar pedidos.");
      setPedidos([]);
    } finally {
      setLoading(false);
    }
  }, [estado, desde, hasta, q]);

  useEffect(() => { void load(); }, [load]);

  async function abrirDetalle(p: PedidoRow) {
    setDetalle(p);
    setDetalleItems([]);
    const res = await apiFetch(`/api/pedidos-web/${p.id}`);
    const json = (await res.json()) as { success?: boolean; data?: { items: PedidoItem[] } };
    if (json.success) setDetalleItems(json.data?.items ?? []);
  }

  async function cambiarEstado(pedido: PedidoRow, nuevo: string) {
    if (nuevo === pedido.estado) return;
    setSavingId(pedido.id);
    try {
      const res = await apiFetch(`/api/pedidos-web/${pedido.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ estado: nuevo }),
      });
      if (!res.ok) throw new Error("No se pudo actualizar");
      setPedidos((xs) => xs.map(x => x.id === pedido.id ? { ...x, estado: nuevo } : x));
      if (detalle?.id === pedido.id) setDetalle({ ...detalle, estado: nuevo });
    } catch (e) {
      alert(e instanceof Error ? e.message : "Error");
    } finally {
      setSavingId(null);
    }
  }

  // Vendedor que atendió el pedido: comisiona el 3% de los productos de Fastrax (ver Comisiones).
  async function cambiarVendedor(pedido: PedidoRow, vendedorId: string) {
    const vid = vendedorId || null;
    if (vid === pedido.vendedor_usuario_id) return;
    setSavingId(pedido.id);
    try {
      const res = await apiFetch(`/api/pedidos-web/${pedido.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ vendedor_usuario_id: vid }),
      });
      if (!res.ok) throw new Error("No se pudo asignar el vendedor");
      const nombre = vendedores.find((v) => v.id === vid)?.nombre ?? null;
      setPedidos((xs) => xs.map(x => x.id === pedido.id ? { ...x, vendedor_usuario_id: vid, vendedor_nombre: nombre } : x));
    } catch (e) {
      alert(e instanceof Error ? e.message : "Error");
    } finally {
      setSavingId(null);
    }
  }

  const resumen = useMemo(() => {
    const total = pedidos.reduce((s, p) => s + (Number(p.total) || 0), 0);
    const por: Record<string, number> = {};
    for (const p of pedidos) por[p.estado] = (por[p.estado] ?? 0) + 1;
    return { total, por };
  }, [pedidos]);

  return (
    <div className="mx-auto max-w-[1400px] px-4 py-6">
      <div className="mb-5 flex items-center justify-between">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">Pedidos web</h1>
          <p className="text-xs text-slate-500">Ventas desde market.neura.com.py — {pedidos.length} pedidos · {fmtGs(resumen.total)}</p>
        </div>
      </div>

      {/* Chips resumen por estado */}
      <div className="mb-4 flex flex-wrap gap-2">
        {ESTADOS_LIST.map(e => resumen.por[e] ? (
          <button
            key={e}
            onClick={() => setEstado(estado === e ? "" : e)}
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ring-1 ${ESTADOS[e]} ${estado === e ? "ring-2" : ""}`}
          >
            {e} <span className="rounded-full bg-white/70 px-1.5 py-0.5 text-[10px]">{resumen.por[e]}</span>
          </button>
        ) : null)}
      </div>

      {/* Filtros */}
      <div className="mb-4 flex flex-wrap items-end gap-3 rounded-lg border border-slate-200 bg-white p-3">
        <div className="flex flex-col">
          <label className="text-[11px] text-slate-500 mb-0.5">Buscar</label>
          <input
            type="text"
            placeholder="Código, cliente, teléfono, zona..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="w-80 rounded-md border border-slate-200 px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/40"
          />
        </div>
        <div className="flex flex-col">
          <label className="text-[11px] text-slate-500 mb-0.5">Estado</label>
          <select
            value={estado}
            onChange={(e) => setEstado(e.target.value)}
            className="rounded-md border border-slate-200 px-2.5 py-1.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/40"
          >
            <option value="">Todos</option>
            {ESTADOS_LIST.map(e => <option key={e} value={e}>{e}</option>)}
          </select>
        </div>
        <div className="flex flex-col">
          <label className="text-[11px] text-slate-500 mb-0.5">Desde</label>
          <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)}
            className="rounded-md border border-slate-200 px-2.5 py-1.5 text-sm" />
        </div>
        <div className="flex flex-col">
          <label className="text-[11px] text-slate-500 mb-0.5">Hasta</label>
          <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)}
            className="rounded-md border border-slate-200 px-2.5 py-1.5 text-sm" />
        </div>
        <button
          onClick={() => { setEstado(""); setDesde(""); setHasta(""); setQ(""); }}
          className="rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-600 hover:bg-slate-50"
        >
          Limpiar
        </button>
      </div>

      {error ? <div className="mb-3 rounded-md bg-red-50 p-3 text-sm text-red-700">{error}</div> : null}

      {/* Tabla */}
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="text-left py-2.5 px-3 font-medium">Fecha</th>
                <th className="text-left py-2.5 px-3 font-medium">Código</th>
                <th className="text-left py-2.5 px-3 font-medium">Cliente</th>
                <th className="text-left py-2.5 px-3 font-medium">Contacto</th>
                <th className="text-left py-2.5 px-3 font-medium">Entrega</th>
                <th className="text-left py-2.5 px-3 font-medium">Pago</th>
                <th className="text-right py-2.5 px-3 font-medium">Items</th>
                <th className="text-right py-2.5 px-3 font-medium">Total</th>
                <th className="text-left py-2.5 px-3 font-medium">Estado</th>
                <th className="text-left py-2.5 px-3 font-medium">Vendedor</th>
                <th className="text-left py-2.5 px-3 font-medium">Fastrax</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr><td colSpan={12} className="py-10 text-center text-slate-400">Cargando…</td></tr>
              ) : pedidos.length === 0 ? (
                <tr><td colSpan={12} className="py-10 text-center text-slate-400">No hay pedidos con esos filtros.</td></tr>
              ) : pedidos.map(p => {
                const cli = p.cliente ?? {};
                const nombre = [cli.nombre, cli.apellido].filter(Boolean).join(" ") || "—";
                const entrega = [p.ciudad, p.zona].filter(Boolean).join(" · ") || p.modo || "—";
                return (
                  <tr key={p.id} className="hover:bg-slate-50/60">
                    <td className="py-2 px-3 whitespace-nowrap text-slate-600 text-xs">{fmtFecha(p.creado)}</td>
                    <td className="py-2 px-3 font-medium text-slate-800">{p.codigo}</td>
                    <td className="py-2 px-3">{nombre}</td>
                    <td className="py-2 px-3 text-slate-600 text-xs">{cli.wa ?? "—"}</td>
                    <td className="py-2 px-3 text-slate-600 text-xs">{entrega}</td>
                    <td className="py-2 px-3 text-xs">{p.pago ?? "—"}</td>
                    <td className="py-2 px-3 text-right text-slate-600 tabular-nums">{p.items_count} ({p.unidades_total ?? 0})</td>
                    <td className="py-2 px-3 text-right font-medium tabular-nums">{fmtGs(p.total)}</td>
                    <td className="py-2 px-3">
                      <select
                        value={p.estado}
                        onChange={(e) => cambiarEstado(p, e.target.value)}
                        disabled={savingId === p.id}
                        className={`rounded-full px-2.5 py-1 text-xs font-medium ring-1 ${ESTADOS[p.estado] ?? "bg-slate-100 text-slate-700 ring-slate-200"}`}
                      >
                        {ESTADOS_LIST.map(e => <option key={e} value={e}>{e}</option>)}
                      </select>
                    </td>
                    <td className="py-2 px-3">
                      <select
                        value={p.vendedor_usuario_id ?? ""}
                        onChange={(e) => cambiarVendedor(p, e.target.value)}
                        disabled={savingId === p.id}
                        title="Vendedor que atendió el pedido (comisión 3%)"
                        className={`max-w-[160px] rounded-md border px-2 py-1 text-xs ${p.vendedor_usuario_id ? "border-slate-200 text-slate-700" : "border-amber-200 bg-amber-50 text-amber-700"}`}
                      >
                        <option value="">Sin vendedor</option>
                        {p.vendedor_usuario_id && !vendedores.some(v => v.id === p.vendedor_usuario_id) ? (
                          <option value={p.vendedor_usuario_id}>{p.vendedor_nombre ?? "Vendedor"}</option>
                        ) : null}
                        {vendedores.map(v => <option key={v.id} value={v.id}>{v.nombre}</option>)}
                      </select>
                    </td>
                    <td className="py-2 px-3">
                      <FastraxBadge p={p} />
                    </td>
                    <td className="py-2 px-3">
                      <button
                        onClick={() => abrirDetalle(p)}
                        className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-600 hover:bg-slate-50"
                      >
                        Ver
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal detalle */}
      {detalle ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setDetalle(null)}>
          <div className="w-full max-w-2xl rounded-xl bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="mb-4 flex items-start justify-between">
              <div>
                <h3 className="text-lg font-semibold text-slate-900">{detalle.codigo}</h3>
                <p className="text-xs text-slate-500">{fmtFecha(detalle.creado)}</p>
              </div>
              <button onClick={() => setDetalle(null)} className="text-slate-400 hover:text-slate-600 text-xl leading-none">×</button>
            </div>

            <div className="mb-4 grid grid-cols-2 gap-3 text-sm">
              <div>
                <div className="text-[11px] uppercase text-slate-400">Cliente</div>
                <div className="font-medium">{[detalle.cliente?.nombre, detalle.cliente?.apellido].filter(Boolean).join(" ") || "—"}</div>
                <div className="text-xs text-slate-500">{detalle.cliente?.wa ?? ""}</div>
                <div className="text-xs text-slate-500">{detalle.cliente?.email ?? ""}</div>
              </div>
              <div>
                <div className="text-[11px] uppercase text-slate-400">Entrega</div>
                <div className="text-sm">{detalle.modo ?? "—"}</div>
                <div className="text-xs text-slate-500">{[detalle.ciudad, detalle.zona].filter(Boolean).join(" · ")}</div>
                <div className="text-xs text-slate-500">{detalle.dir ?? ""}</div>
              </div>
              <div>
                <div className="text-[11px] uppercase text-slate-400">Pago</div>
                <div className="text-sm">{detalle.pago ?? "—"}</div>
              </div>
              <div>
                <div className="text-[11px] uppercase text-slate-400">Estado</div>
                <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-medium ring-1 ${ESTADOS[detalle.estado] ?? "bg-slate-100 text-slate-700 ring-slate-200"}`}>
                  {detalle.estado}
                </span>
              </div>
              {detalle.obs ? (
                <div className="col-span-2">
                  <div className="text-[11px] uppercase text-slate-400">Observaciones</div>
                  <div className="text-sm text-slate-700">{detalle.obs}</div>
                </div>
              ) : null}
            </div>

            <div className="mb-3 text-[11px] uppercase text-slate-400">Items</div>
            <div className="overflow-hidden rounded-lg border border-slate-200">
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-[11px] uppercase text-slate-500">
                  <tr>
                    <th className="text-left py-2 px-3 font-medium">Producto</th>
                    <th className="text-right py-2 px-3 font-medium w-20">Cant.</th>
                    <th className="text-right py-2 px-3 font-medium w-28">Precio</th>
                    <th className="text-right py-2 px-3 font-medium w-28">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {detalleItems.map(it => (
                    <tr key={it.id}>
                      <td className="py-2 px-3">
                        <div className="text-slate-800">{it.nombre}</div>
                        {it.marca ? <div className="text-xs text-slate-500">{it.marca}</div> : null}
                      </td>
                      <td className="py-2 px-3 text-right tabular-nums">{it.cantidad}</td>
                      <td className="py-2 px-3 text-right tabular-nums text-slate-600">{fmtGs(it.precio)}</td>
                      <td className="py-2 px-3 text-right tabular-nums font-medium">{fmtGs(it.precio * it.cantidad)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t border-slate-200 bg-slate-50">
                    <td colSpan={3} className="py-2 px-3 text-right text-slate-500 font-medium">Total</td>
                    <td className="py-2 px-3 text-right font-semibold tabular-nums">{fmtGs(detalle.total)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
