"use client";

/**
 * Pop-up de recordatorio de vencimiento de gastos mensuales.
 * Aparece una vez por día (al primer login del día) a los destinatarios de
 * vencimientos (Guillermo / Juliana) cuando hay gastos que vencen hoy (o vencidos
 * recientes y aún activos). El endpoint ya filtra por usuario; para el resto llega
 * vacío y el pop-up no se muestra.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { apiFetch } from "@/lib/api/fetch-with-supabase-session";
import { CapaModal, ALTO_MAX_MODAL } from "@/erp2/components/CapaModal";

type GastoVenc = { id: string; categoria: string | null; descripcion: string | null; total: number | string | null; fecha_vencimiento: string | null; estado: string };

const LS_KEY = "neura.gastoVencPopup";
const gs = (v: unknown) => `₲ ${Math.round(Number(v) || 0).toLocaleString("es-PY")}`;
function hoyPY(): string {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Asuncion" }).format(new Date()); }
  catch { return new Date().toISOString().slice(0, 10); }
}
function etiquetaVenc(fecha: string | null, hoy: string): { txt: string; clase: string } {
  const f = (fecha ?? "").slice(0, 10);
  if (!f) return { txt: "—", clase: "text-slate-400" };
  if (f === hoy) return { txt: "Vence hoy", clase: "text-amber-600" };
  if (f < hoy) return { txt: `Vencido (${f})`, clase: "text-rose-600" };
  return { txt: `Vence ${f}`, clase: "text-slate-500" };
}

export default function GastoVencimientoPopup() {
  const [gastos, setGastos] = useState<GastoVenc[]>([]);
  const [abierto, setAbierto] = useState(false);

  useEffect(() => {
    const hoy = hoyPY();
    try { if (localStorage.getItem(LS_KEY) === hoy) return; } catch {}
    let cancel = false;
    (async () => {
      try {
        const r = await apiFetch("/api/gastos/vencen-hoy", { cache: "no-store" });
        const j = await r.json().catch(() => ({}));
        const lista = (j?.data?.gastos ?? []) as GastoVenc[];
        if (!cancel && lista.length > 0) { setGastos(lista); setAbierto(true); }
      } catch {}
    })();
    return () => { cancel = true; };
  }, []);

  function cerrar() {
    try { localStorage.setItem(LS_KEY, hoyPY()); } catch {}
    setAbierto(false);
  }

  if (!abierto || gastos.length === 0) return null;
  const hoy = hoyPY();
  const total = gastos.reduce((s, g) => s + (Number(g.total) || 0), 0);

  return (
    <CapaModal onClose={cerrar} z="z-[130]">
      <div className={`flex w-full max-w-md flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-black/5 ${ALTO_MAX_MODAL}`}>
        <div className="relative flex items-center gap-3 border-b border-slate-100 bg-gradient-to-r from-amber-50 to-white px-5 py-4 shrink-0">
          <span className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-amber-400 to-amber-500" />
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-600">
            <svg className="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round"><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></svg>
          </div>
          <div>
            <h2 className="text-base font-bold tracking-tight text-slate-900">Gastos por vencer</h2>
            <p className="text-xs text-slate-500">{gastos.length === 1 ? "Hay 1 gasto mensual que requiere atención." : `Hay ${gastos.length} gastos mensuales que requieren atención.`}</p>
          </div>
        </div>

        <div className="min-h-0 flex-1 space-y-2 overflow-y-auto bg-slate-50/50 p-4">
          {gastos.map((g) => {
            const e = etiquetaVenc(g.fecha_vencimiento, hoy);
            return (
              <div key={g.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 shadow-sm">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-800">{g.categoria || "Gasto"}</p>
                  <p className="truncate text-xs text-slate-500">{g.descripcion || "—"}</p>
                  <p className={`mt-0.5 text-[11px] font-semibold ${e.clase}`}>{e.txt}</p>
                </div>
                <div className="shrink-0 text-right text-sm font-bold tabular-nums text-slate-800">{gs(g.total)}</div>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2 border-t border-slate-100 bg-white p-4 shrink-0">
          <span className="text-xs text-slate-500">Total: <b className="tabular-nums text-slate-800">{gs(total)}</b></span>
          <div className="flex gap-2">
            <button onClick={cerrar} className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50">Entendido</button>
            <Link href="/gastos" onClick={cerrar} className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-br from-[#4FAEB2] to-[#3F8E91] px-4 py-2.5 text-sm font-semibold text-white shadow-md shadow-[#4FAEB2]/25 transition hover:brightness-105">Ver gastos</Link>
          </div>
        </div>
      </div>
    </CapaModal>
  );
}
