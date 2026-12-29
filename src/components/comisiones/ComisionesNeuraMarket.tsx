"use client";

import { useEffect, useState } from "react";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";
import type { NeuraMarketComisionesPayload } from "@/app/api/comisiones/neura-market/route";

const fmtGs = (n: number) => "Gs. " + Math.round(n || 0).toLocaleString("es-PY");
const fmtFecha = (iso: string) =>
  new Date(iso).toLocaleDateString("es-PY", { day: "2-digit", month: "2-digit", timeZone: "America/Asuncion" });

/**
 * Comisión del 3%: ventas cobradas en caja (todos los productos) y pedidos de Neura Market (productos de Fastrax).
 * Admin ve a todos; el vendedor, solo lo suyo (lo resuelve la API).
 */
export default function ComisionesNeuraMarket({ mes }: { mes: string }) {
  const [data, setData] = useState<NeuraMarketComisionesPayload | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [abierto, setAbierto] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    setError(null);
    const qs = mes ? `?mes=${encodeURIComponent(mes)}` : "";
    const cargar = () => fetchWithSupabaseSession(`/api/comisiones/neura-market${qs}`, { cache: "no-store" })
      .then(async (res) => {
        const j = (await res.json().catch(() => null)) as
          | { success?: boolean; data?: NeuraMarketComisionesPayload; error?: string }
          | null;
        if (!vivo) return;
        if (!res.ok || !j?.success || !j.data) setError(j?.error ?? "No se pudo cargar.");
        else {
          setError(null);
          setData(j.data);
        }
      })
      .catch(() => vivo && setError("No se pudo cargar."));
    void cargar();
    // Al volver a la pestaña trae las ventas que se cerraron mientras tanto.
    window.addEventListener("focus", cargar);
    return () => {
      vivo = false;
      window.removeEventListener("focus", cargar);
    };
  }, [mes]);

  if (data && !data.disponible) return null;
  const pct = Math.round((data?.porcentaje ?? 0.03) * 1000) / 10;

  return (
    <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[#4FAEB2]">Neura Market</p>
          <h2 className="mt-0.5 text-base font-semibold text-slate-900">Comisión por ventas</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            {pct}% del total de productos (sin envío). Cada venta entra sola cuando se cobra en caja; los
            pedidos web, cuando se cierran o el cliente paga. Sale del margen; no se suma al precio.
          </p>
        </div>
        {data ? (
          <div className="text-right">
            <div className="text-[11px] uppercase tracking-wide text-slate-400">Comisión pendiente</div>
            <div className="text-lg font-semibold tabular-nums text-slate-900">{fmtGs(data.total_comision)}</div>
            <div className="text-[11px] text-slate-500 tabular-nums">sobre {fmtGs(data.total_base)}</div>
          </div>
        ) : null}
      </div>

      {error ? <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{error}</p> : null}
      {!data && !error ? <p className="mt-4 text-xs text-slate-400">Cargando…</p> : null}
      {data && data.por_vendedor.length === 0 ? (
        <p className="mt-4 rounded-lg bg-slate-50 px-3 py-3 text-xs text-slate-500">
          No hay ventas cerradas ni pagadas de Neura Market en este mes.
        </p>
      ) : null}

      {data && data.por_vendedor.length > 0 ? (
        <div className="mt-4 overflow-hidden rounded-xl border border-slate-200">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-3 py-2 text-left font-medium">Vendedor</th>
                <th className="px-3 py-2 text-right font-medium">Ventas</th>
                <th className="px-3 py-2 text-right font-medium">Base</th>
                <th className="px-3 py-2 text-right font-medium">Comisión</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.por_vendedor.map((v) => {
                const key = v.vendedor_id ?? "_sin";
                const sin = v.vendedor_id == null;
                return (
                  <FilaVendedor
                    key={key}
                    v={v}
                    sin={sin}
                    abierto={abierto === key}
                    onToggle={() => setAbierto(abierto === key ? null : key)}
                  />
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </section>
  );
}

function FilaVendedor({
  v,
  sin,
  abierto,
  onToggle,
}: {
  v: NeuraMarketComisionesPayload["por_vendedor"][number];
  sin: boolean;
  abierto: boolean;
  onToggle: () => void;
}) {
  return (
    <>
      <tr className="cursor-pointer hover:bg-slate-50/70" onClick={onToggle}>
        <td className="px-3 py-2">
          <span className={sin ? "text-amber-700" : "font-medium text-slate-800"}>{v.vendedor_nombre}</span>
          {sin ? (
            <span className="ml-2 text-[11px] text-amber-600">asignalo en Pedidos web para que comisione</span>
          ) : null}
        </td>
        <td className="px-3 py-2 text-right tabular-nums text-slate-600">{v.ventas.length}</td>
        <td className="px-3 py-2 text-right tabular-nums text-slate-600">{fmtGs(v.base)}</td>
        <td className="px-3 py-2 text-right font-semibold tabular-nums">{sin ? "—" : fmtGs(v.comision)}</td>
      </tr>
      {abierto
        ? v.ventas.map((s) => (
            <tr key={`${s.origen}-${s.ref_id}`} className="bg-slate-50/60 text-xs text-slate-600">
              <td className="py-1.5 pl-8 pr-3">
                {fmtFecha(s.fecha)} · {s.origen === "web" ? "Pedido web" : s.origen === "caja" ? "Venta en caja" : "Pedido de venta"} {s.codigo}
                {s.cliente ? ` · ${s.cliente}` : ""}
              </td>
              <td />
              <td className="px-3 py-1.5 text-right tabular-nums">{fmtGs(s.base)}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{sin ? "—" : fmtGs(s.comision)}</td>
            </tr>
          ))
        : null}
    </>
  );
}
