"use client";

/**
 * Finanzas › Compras — módulo 2-en-1 (Compras + Órdenes de compra) estilo Ferretería/Zentra.
 * Reemplaza la lista unificada anterior; el flujo directo OC → recepción (stock) → factura
 * reutiliza el backend del 2.0 (/api/ordenes, /api/recepciones, /api/v2/compras-gastos).
 */
import AdquisicionesClient from "./AdquisicionesClient";

export default function Page() {
  return <AdquisicionesClient />;
}
