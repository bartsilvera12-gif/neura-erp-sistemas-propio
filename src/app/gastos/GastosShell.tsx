"use client";

/**
 * Gastos (/gastos) = bandeja de solicitudes de gasto por aprobar. Ya no tiene pestañas:
 * la lista de todos los gastos (aprobados, rechazados, pendientes) vive en Reportes → Gastos.
 */
import SolicitudesGastoTab from "./SolicitudesGastoTab";

export default function GastosShell() {
  return <SolicitudesGastoTab />;
}
