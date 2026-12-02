"use client";

/**
 * Gestión Clientes → panel del cliente: gastos asociados a este cliente (solicitudes de
 * gasto en las que se lo eligió). Solo se ve desde ese módulo. Sin gastos, no muestra nada.
 */
import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api/fetch-with-supabase-session";
import { mapRow, type Gasto } from "@/lib/gastos/actions";
import { DetalleGasto, dia, estadoDe, gs } from "@/app/gastos/DetalleGasto";

export default function GastosDelCliente({ clienteId }: { clienteId: string }) {
  const [gastos, setGastos] = useState<Gasto[]>([]);
  const [viendo, setViendo] = useState<Gasto | null>(null);

  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const r = await apiFetch(`/api/clientes/${clienteId}/gastos`);
        const j = await r.json().catch(() => null);
        if (vivo && r.ok && j?.success) setGastos(((j.data?.gastos ?? []) as Record<string, unknown>[]).map(mapRow));
      } catch { /* la ficha sigue sin esta sección */ }
    })();
    return () => { vivo = false; };
  }, [clienteId]);

  if (gastos.length === 0) return null;
  const aprobado = gastos.filter((g) => g.estado === "aprobado").reduce((s, g) => s + (g.total ?? g.monto ?? 0), 0);

  return (
    <div className="mt-3 border-t border-slate-100 pt-3">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h3 className="text-[11px] font-semibold uppercase tracking-[0.18em] text-[#4FAEB2]">Gastos asociados</h3>
        <p className="text-xs text-slate-500">Aprobado: <b className="tabular-nums text-slate-800">{gs(aprobado)}</b></p>
      </div>
      <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl border border-slate-200 bg-white">
        {gastos.map((g) => {
          const e = estadoDe(g.estado);
          return (
            <li key={g.id}>
              <button type="button" onClick={() => setViendo(g)} className="flex w-full items-center gap-3 px-4 py-3 text-left transition hover:bg-[#4FAEB2]/[0.05]">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-800">{g.categoria || "Gasto"}</p>
                  <p className="truncate text-xs text-slate-500">{g.descripcion || "Sin descripción"} · {dia(g.created_at)}{g.recurrente ? " · Mensual" : ""}</p>
                </div>
                <span className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${e.cls}`}>{e.label}</span>
                <span className={`w-28 shrink-0 text-right text-sm font-bold tabular-nums ${g.estado === "rechazado" ? "text-slate-400 line-through" : "text-slate-900"}`}>{gs(g.total ?? g.monto ?? 0)}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {viendo && <DetalleGasto g={viendo} onClose={() => setViendo(null)} />}
    </div>
  );
}
