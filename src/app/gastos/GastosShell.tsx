"use client";

/**
 * Gastos (2-en-1, espejo de Compras):
 *   · Pestaña "Gastos": gastos registrados (confirmados/anulados/históricos). La pantalla de
 *     Gastos y Servicios de siempre, sin los borradores (esos son solicitudes).
 *   · Pestaña "Solicitudes de gasto": borradores pendientes de aprobación (Nueva solicitud,
 *     Revisar → Aprobar/Rechazar).
 */
import { useState } from "react";
import GastosServiciosClient from "./GastosServiciosClient";
import SolicitudesGastoTab from "./SolicitudesGastoTab";

type Tab = "gastos" | "solicitudes";

export default function GastosShell() {
  const [tab, setTab] = useState<Tab>("gastos");
  const TABS: { k: Tab; label: string }[] = [
    { k: "gastos", label: "Gastos" },
    { k: "solicitudes", label: "Solicitudes de gasto" },
  ];

  return (
    <div className="space-y-5">
      <div className="flex gap-1 border-b border-slate-200">
        {TABS.map(({ k, label }) => (
          <button key={k} onClick={() => setTab(k)}
            className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-semibold transition ${
              tab === k ? "border-[#4FAEB2] text-[#3F8E91]" : "border-transparent text-slate-500 hover:text-slate-700"
            }`}>
            {label}
          </button>
        ))}
      </div>

      {tab === "gastos" ? <GastosServiciosClient ocultarBorradores /> : <SolicitudesGastoTab />}
    </div>
  );
}
