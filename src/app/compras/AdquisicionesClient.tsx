"use client";

/**
 * Módulo 2-en-1 "Compras + Órdenes de compra" (estilo Ferretería/Zentra), en Finanzas.
 *   · Pestaña Compras: órdenes por confirmar + facturas de proveedor registradas (impactan stock).
 *   · Pestaña Órdenes de compra: alta/gestión de OC (nacen "Pendiente"), recepción (impacta stock).
 * Desde Compras, "Revisar"/"Confirmar recepción" saltan a la OC en la otra pestaña.
 * Reutiliza el backend del 2.0 (/api/ordenes, /api/recepciones, /api/v2/compras-gastos).
 */
import { useState } from "react";
import OrdenesClient from "./ordenes/OrdenesClient";
import ComprasTab from "./ComprasTab";

type Tab = "compras" | "ordenes";

export default function AdquisicionesClient() {
  const [tab, setTab] = useState<Tab>("compras");
  const [abrir, setAbrir] = useState<{ id: string; recepcion: boolean; nonce: number } | undefined>();

  const irAOrden = (id: string, recepcion: boolean) => {
    setAbrir({ id, recepcion, nonce: Date.now() });
    setTab("ordenes");
  };

  const TABS: { k: Tab; label: string }[] = [
    { k: "compras", label: "Compras" },
    { k: "ordenes", label: "Órdenes de compra" },
  ];

  return (
    <div className="w-full min-w-0 space-y-4">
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

      {tab === "compras" ? (
        <ComprasTab
          onRevisar={(id) => irAOrden(id, false)}
          onConfirmarRecepcion={(id) => irAOrden(id, true)}
        />
      ) : (
        <OrdenesClient abrir={abrir} />
      )}
    </div>
  );
}
