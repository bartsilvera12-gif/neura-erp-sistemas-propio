"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api/fetch-with-supabase-session";

type EstadoRow =
  | "borrador"
  | "confirmado"
  | "analizando_credito"
  | "credito_rechazado"
  | "facturado"
  | "anulado";

interface PedidoRow {
  id: string;
  numero: string;
  cliente_id: string;
  cliente_nombre: string | null;
  fecha: string;
  fecha_estimada: string | null;
  estado: EstadoRow;
  condicion_venta: "contado" | "credito";
  moneda: string;
  total_estimado: number | string;
}

const ESTADOS: Record<EstadoRow, { label: string; cls: string }> = {
  borrador:            { label: "Borrador",            cls: "bg-slate-100 text-slate-700" },
  confirmado:          { label: "Confirmado",          cls: "bg-blue-50 text-blue-700" },
  analizando_credito:  { label: "Analizando crédito",  cls: "bg-amber-50 text-amber-700" },
  credito_rechazado:   { label: "Crédito rechazado",   cls: "bg-rose-50 text-rose-700" },
  facturado:           { label: "Facturado",           cls: "bg-emerald-50 text-emerald-700" },
  anulado:             { label: "Anulado",             cls: "bg-red-50 text-red-700" },
};

const fmtMoney = (v: number | string, moneda: string) => {
  const n = Number(v) || 0;
  const s = Math.round(n).toLocaleString("es-PY");
  return `${moneda === "USD" ? "US$ " : "₲ "}${s}`;
};

export default function PedidosClient() {
  const [pedidos, setPedidos] = useState<PedidoRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [estado, setEstado] = useState<string>("");
  const [desde, setDesde] = useState<string>("");
  const [hasta, setHasta] = useState<string>("");
  const [q, setQ] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const sp = new URLSearchParams();
      if (estado) sp.set("estado", estado);
      if (desde) sp.set("desde", desde);
      if (hasta) sp.set("hasta", hasta);
      const res = await apiFetch(`/api/pedidos?${sp.toString()}`, { cache: "no-store" });
      const json = (await res.json()) as {
        success?: boolean;
        data?: { pedidos?: PedidoRow[] };
        error?: string;
      };
      if (!res.ok || !json.success) {
        setError(json.error ?? "No se pudieron cargar los pedidos.");
        setPedidos([]);
        return;
      }
      setPedidos(json.data?.pedidos ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error al cargar pedidos.");
      setPedidos([]);
    } finally {
      setLoading(false);
    }
  }, [estado, desde, hasta]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const qn = q.trim().toLowerCase();
    if (!qn) return pedidos;
    return pedidos.filter((p) => {
      const name = (p.cliente_nombre ?? "").toLowerCase();
      return name.includes(qn) || String(p.numero ?? "").toLowerCase().includes(qn);
    });
  }, [pedidos, q]);

  return (
    <div className="p-4 sm:p-6 max-w-7xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-5">
        <div>
          <h1 className="text-2xl font-semibold text-slate-800">Pedidos de venta</h1>
          <p className="text-sm text-slate-500">Solicitudes de productos (contado o crédito).</p>
        </div>
        <Link
          href="/pedidos/nuevo"
          className="rounded-lg bg-[#4FAEB2] text-white px-4 py-2 text-sm font-medium hover:bg-[#3f9699]"
        >
          + Nuevo pedido
        </Link>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 mb-4">
        <input
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm sm:col-span-2"
          placeholder="Buscar por cliente o N°"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
          value={estado}
          onChange={(e) => setEstado(e.target.value)}
        >
          <option value="">Todos los estados</option>
          <option value="borrador">Borrador</option>
          <option value="analizando_credito">Analizando crédito</option>
          <option value="confirmado">Confirmado</option>
          <option value="credito_rechazado">Crédito rechazado</option>
          <option value="facturado">Facturado</option>
          <option value="anulado">Anulado</option>
        </select>
        <input
          type="date"
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
          value={desde}
          onChange={(e) => setDesde(e.target.value)}
        />
        <input
          type="date"
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm"
          value={hasta}
          onChange={(e) => setHasta(e.target.value)}
        />
      </div>

      {error ? (
        <div className="rounded-lg border border-red-200 bg-red-50 text-red-700 p-3 text-sm mb-3">
          {error}
        </div>
      ) : null}

      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-slate-600">
            <tr>
              <th className="text-left px-3 py-2">N°</th>
              <th className="text-left px-3 py-2">Fecha</th>
              <th className="text-left px-3 py-2">Cliente</th>
              <th className="text-left px-3 py-2">Pago</th>
              <th className="text-right px-3 py-2">Total</th>
              <th className="text-left px-3 py-2">Estado</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-slate-400">
                  Cargando…
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-3 py-8 text-center text-slate-400">
                  Sin pedidos.
                </td>
              </tr>
            ) : (
              filtered.map((p) => {
                const es = ESTADOS[p.estado];
                return (
                  <tr key={p.id} className="border-t border-slate-100 hover:bg-slate-50">
                    <td className="px-3 py-2 font-mono">{p.numero ?? "—"}</td>
                    <td className="px-3 py-2">{p.fecha}</td>
                    <td className="px-3 py-2">{p.cliente_nombre ?? "—"}</td>
                    <td className="px-3 py-2">
                      <span
                        className={
                          p.condicion_venta === "credito"
                            ? "rounded px-2 py-0.5 text-xs bg-amber-50 text-amber-700"
                            : "rounded px-2 py-0.5 text-xs bg-slate-100 text-slate-600"
                        }
                      >
                        {p.condicion_venta === "credito" ? "Crédito" : "Contado"}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">{fmtMoney(p.total_estimado, p.moneda)}</td>
                    <td className="px-3 py-2">
                      <span className={`rounded px-2 py-0.5 text-xs ${es?.cls ?? ""}`}>
                        {es?.label ?? p.estado}
                      </span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <Link
                        href={`/pedidos/${p.id}`}
                        className="text-[#4FAEB2] hover:underline"
                      >
                        Abrir
                      </Link>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
