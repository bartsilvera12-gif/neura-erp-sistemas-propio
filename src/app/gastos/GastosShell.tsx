"use client";

/**
 * Gastos (2-en-1, espejo de Compras):
 *   · Pestaña "Gastos": gastos aprobados (+ registros legacy).
 *   · Pestaña "Solicitudes de gasto": borradores pendientes de aprobación (bandeja).
 *     Muestra un contador de pendientes y se puede abrir directo por URL
 *     (`/gastos?tab=solicitudes`) — ahí apunta el aviso de la campanita.
 */
import { useEffect, useState } from "react";
import { getGastos } from "@/lib/gastos/actions";
import GastosServiciosClient from "./GastosServiciosClient";
import SolicitudesGastoTab from "./SolicitudesGastoTab";

type Tab = "gastos" | "solicitudes";

export default function GastosShell() {
  const [tab, setTab] = useState<Tab>("gastos");
  const [pendientes, setPendientes] = useState<number | null>(null);

  // Abrir la pestaña Solicitudes si el aviso trae ?tab=solicitudes (sin Suspense).
  useEffect(() => {
    try {
      const t = new URLSearchParams(window.location.search).get("tab");
      // Derivado de la URL: setState en efecto es el patrón correcto (evita mismatch de hidratación).
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (t === "solicitudes") setTab("solicitudes");
    } catch { /* noop */ }
  }, []);

  // Conteo de pendientes para el badge (visible también desde la pestaña Gastos).
  useEffect(() => {
    let cancel = false;
    getGastos()
      .then((g) => { if (!cancel) setPendientes(g.filter((x) => x.estado === "borrador").length); })
      .catch(() => { /* el badge es best-effort */ });
    return () => { cancel = true; };
  }, []);

  const TABS: { k: Tab; label: string }[] = [
    { k: "gastos", label: "Gastos" },
    { k: "solicitudes", label: "Solicitudes de gasto" },
  ];

  return (
    <div className="space-y-5">
      <div className="flex gap-1 border-b border-slate-200">
        {TABS.map(({ k, label }) => (
          <button key={k} onClick={() => setTab(k)}
            className={`-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
              tab === k ? "border-[#4FAEB2] text-[#3F8E91]" : "border-transparent text-slate-500 hover:text-slate-700"
            }`}>
            {label}
            {k === "solicitudes" && pendientes != null && pendientes > 0 && (
              <span className="inline-flex min-w-[1.25rem] items-center justify-center rounded-full bg-amber-500 px-1.5 py-0.5 text-[11px] font-bold leading-none text-white">
                {pendientes}
              </span>
            )}
          </button>
        ))}
      </div>

      {tab === "gastos"
        ? <GastosServiciosClient />
        : <SolicitudesGastoTab onCountChange={setPendientes} />}
    </div>
  );
}
