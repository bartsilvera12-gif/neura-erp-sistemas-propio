/** Etiquetas, colores y formatos compartidos por Pedidos, Deliverys y Repartidor. */

export type EstadoPedido = "nuevo" | "confirmado" | "pedido_proveedor" | "listo" | "entregado" | "facturado" | "cancelado";
export type EstadoEntrega = "pendiente" | "asignado" | "en_camino" | "entregado" | "no_entregado";

export const ESTADOS_PEDIDO: { key: EstadoPedido; label: string; cls: string }[] = [
  { key: "nuevo", label: "Nuevo", cls: "bg-sky-50 text-sky-700 ring-sky-200" },
  { key: "confirmado", label: "Confirmado", cls: "bg-indigo-50 text-indigo-700 ring-indigo-200" },
  { key: "pedido_proveedor", label: "Pedido al proveedor", cls: "bg-amber-50 text-amber-800 ring-amber-200" },
  { key: "listo", label: "En caja / listo para enviar", cls: "bg-teal-50 text-teal-700 ring-teal-200" },
  { key: "entregado", label: "Entregado, falta cobrar", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  { key: "facturado", label: "Entregado y cobrado", cls: "bg-slate-100 text-slate-700 ring-slate-200" },
  { key: "cancelado", label: "Cancelado", cls: "bg-rose-50 text-rose-700 ring-rose-200" },
];

export const ESTADOS_ENTREGA: Record<EstadoEntrega, { label: string; cls: string }> = {
  pendiente: { label: "Sin asignar", cls: "bg-slate-100 text-slate-700 ring-slate-200" },
  asignado: { label: "Asignado", cls: "bg-indigo-50 text-indigo-700 ring-indigo-200" },
  en_camino: { label: "En camino", cls: "bg-amber-50 text-amber-800 ring-amber-200" },
  entregado: { label: "Entregado", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  no_entregado: { label: "No entregado", cls: "bg-rose-50 text-rose-700 ring-rose-200" },
};

/** Solo del historial: no son estados del pedido. */
const EVENTOS_PAGO: { key: string; label: string; cls: string }[] = [
  { key: "pagado", label: "Pagado", cls: "bg-indigo-50 text-indigo-700 ring-indigo-200" },
  { key: "pago_anulado", label: "Pago anulado", cls: "bg-slate-100 text-slate-700 ring-slate-200" },
  { key: "borrador", label: "Borrador", cls: "bg-slate-100 text-slate-600 ring-slate-200" },
];
/** Con la modalidad, "listo" se lee como lo que es: en caja (retiro) o listo para enviar (delivery). */
export const estadoPedido = (e: string, modalidad?: string | null) => {
  const x = [...ESTADOS_PEDIDO, ...EVENTOS_PAGO].find((y) => y.key === e) ?? { key: e, label: e, cls: "bg-slate-100 text-slate-700 ring-slate-200" };
  if (e === "listo" && modalidad === "retiro") return { ...x, label: "En caja" };
  if (e === "listo" && modalidad === "delivery") return { ...x, label: "Listo para enviar" };
  return x;
};

/** Texto del botón para pasar a cada estado. */
export const ACCION_ESTADO: Record<string, string> = {
  confirmado: "Confirmar",
  listo: "Marcar listo",
  entregado: "Marcar entregado",
  facturado: "Marcar facturado",
  cancelado: "Cancelar pedido",
};

export const METODOS_PAGO = ["Efectivo", "Transferencia", "Tarjeta", "QR", "A coordinar"];

export const gs = (n: number | string | null | undefined) => `Gs. ${Math.round(Number(n) || 0).toLocaleString("es-PY")}`;

export const hoyPy = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Asuncion" });

export function sumarDias(fecha: string, n: number) {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function fechaCorta(f: string | null | undefined) {
  if (!f) return "—";
  const d = new Date(`${f.slice(0, 10)}T12:00:00Z`);
  return d.toLocaleDateString("es-PY", { weekday: "short", day: "2-digit", month: "2-digit", timeZone: "UTC" });
}

export function fechaHora(f: string | null | undefined) {
  if (!f) return "—";
  return new Date(f).toLocaleString("es-PY", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Asuncion" });
}

/** Teléfono para wa.me / tel: (solo dígitos, con 595 si es local). */
export function telIntl(t: string | null | undefined) {
  const d = String(t ?? "").replace(/\D/g, "");
  if (!d) return "";
  return d.startsWith("595") ? d : `595${d.replace(/^0+/, "")}`;
}

export const mapsUrl = (direccion: string | null, ciudad: string | null) =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([direccion, ciudad, "Paraguay"].filter(Boolean).join(", "))}`;
