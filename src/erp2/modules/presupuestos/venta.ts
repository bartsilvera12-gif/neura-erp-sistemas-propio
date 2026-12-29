/** Presupuestos de venta (Ventas → Presupuestos): estados, tipos y textos compartidos por la lista y la ficha. */
import { clienteConfig } from "@/erp2/cliente.config";
import { fechaCorta, gs } from "@/erp2/modules/pedidos/comun";

export type EstadoPresu = "pendiente" | "aceptado" | "rechazado" | "vencido" | "convertido";

export const ESTADOS_PRESU: { key: EstadoPresu; label: string; plural: string; cls: string }[] = [
  { key: "pendiente", label: "Pendiente", plural: "Pendientes", cls: "bg-sky-50 text-sky-700 ring-sky-200" },
  { key: "aceptado", label: "Aceptado", plural: "Aceptados", cls: "bg-emerald-50 text-emerald-700 ring-emerald-200" },
  { key: "convertido", label: "Convertido", plural: "Convertidos", cls: "bg-slate-100 text-slate-700 ring-slate-200" },
  { key: "vencido", label: "Vencido", plural: "Vencidos", cls: "bg-amber-50 text-amber-800 ring-amber-200" },
  { key: "rechazado", label: "Rechazado", plural: "Rechazados", cls: "bg-rose-50 text-rose-700 ring-rose-200" },
];
export const estadoPresu = (e: string) => ESTADOS_PRESU.find((x) => x.key === e) ?? { key: e, label: e, plural: e, cls: "bg-slate-100 text-slate-700 ring-slate-200" };

export type ItemPresu = {
  id: string; producto_id: string | null; producto_nombre: string; sku: string | null; cantidad: number; precio_unitario: number; subtotal: number;
  precio_venta: number; stock_actual: number; apto_delivery_rapido: boolean; especificaciones: string | null; foto: string | null;
};
export type PresupuestoVenta = {
  id: string; numero: number; estado: EstadoPresu; estado_guardado: string; cliente_id: string | null; cliente_nombre: string;
  cliente_telefono: string | null; cliente_email: string | null; cliente_documento: string | null; valido_hasta: string; dias_para_vencer: number;
  subtotal: number; total: number; condiciones: string | null; notas_internas: string | null; vendedor_nombre: string | null;
  usuario_nombre: string | null; enviado_at: string | null; rechazo_motivo: string | null; created_at: string;
  items: ItemPresu[];
  eventos: { id: string; detalle: string; usuario_nombre: string | null; created_at: string }[];
  pedido: { id: string; numero: number; estado: string } | null;
  venta: { id: string; numero_control: string; estado: string } | null;
  comision: { vendedor_nombre: string; monto: number; base: number } | null;
};

/** "Vence en 3 días" · "Vence hoy" · "Venció hace 2 días". */
export function textoValidez(dias: number) {
  if (dias > 1) return `Vence en ${dias} días`;
  if (dias === 1) return "Vence mañana";
  if (dias === 0) return "Vence hoy";
  return dias === -1 ? "Venció ayer" : `Venció hace ${-dias} días`;
}

const dia = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}/${ymd.slice(0, 4)}`;

/** Mensaje para mandarle al cliente por WhatsApp (el PDF se adjunta aparte). */
export function mensajeWhatsapp(p: PresupuestoVenta) {
  const vendedor = p.vendedor_nombre ?? p.usuario_nombre;
  return [
    `Estimado/a ${p.cliente_nombre}:`,
    "",
    `${vendedor ? `Le saluda ${vendedor} de ${clienteConfig.nombre}. ` : ""}Le comparto el presupuesto N° ${p.numero}:`,
    "",
    ...p.items.map((i) => `• ${i.cantidad} × ${i.producto_nombre} — ${gs(i.subtotal)}`),
    "",
    `*Total: ${gs(p.total)}* (IVA incluido)`,
    `Válido hasta el ${dia(p.valido_hasta)}.`,
    ...(p.condiciones?.trim() ? ["", p.condiciones.trim()] : []),
    "",
    "Quedo a su disposición para cualquier consulta.",
  ].join("\n");
}

export { fechaCorta, gs };
