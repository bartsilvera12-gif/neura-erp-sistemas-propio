export type EstadoPedido =
  | "borrador"
  | "confirmado"
  | "analizando_credito"
  | "credito_rechazado"
  | "facturado"
  | "anulado";
export type CondicionVenta = "contado" | "credito";

export interface PedidoItem {
  id?: string;
  producto_id: string | null;
  descripcion: string;
  cantidad: number;
  precio_unitario: number;
  descuento: number;
  subtotal: number;
  orden: number;
}

export interface Pedido {
  id: string;
  empresa_id: string;
  numero: string;
  cliente_id: string;
  cliente_nombre: string | null;
  fecha: string;
  fecha_estimada: string | null;
  condicion_venta: CondicionVenta;
  plazo_dias: number | null;
  cantidad_cuotas: number | null;
  credito_datos: Record<string, unknown> | null;
  entidad_financiera_id: string | null;
  entidad_financiera_nombre: string | null;
  moneda: string;
  tipo_cambio: number | string;
  subtotal: number | string;
  descuento: number | string;
  total_estimado: number | string;
  vendedor_usuario_id: string | null;
  observaciones: string | null;
  estado: EstadoPedido;
  motivo_cierre: string | null;
  motivo_anulacion: string | null;
  factura_id: string | null;
  created_by: string | null;
  usuario_nombre: string | null;
  created_at: string;
  updated_at: string;
  items?: PedidoItem[];
}

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function esUuid(v: unknown): v is string {
  return typeof v === "string" && UUID_RE.test(v.trim());
}

/**
 * Recalcula totales server-side. No confiar en el cliente.
 * subtotal línea = cantidad * precio_unitario - descuento (mínimo 0).
 * total pedido = suma de subtotales de líneas - descuento cabecera.
 */
export function recalcularTotales(
  items: Pick<PedidoItem, "cantidad" | "precio_unitario" | "descuento">[],
  descuentoCabecera: number
): { subtotal: number; total: number; itemsSubtotales: number[] } {
  const itemsSubtotales: number[] = [];
  let subtotal = 0;
  for (const it of items) {
    const cant = Number(it.cantidad) || 0;
    const precio = Number(it.precio_unitario) || 0;
    const desc = Math.max(0, Number(it.descuento) || 0);
    const linea = Math.max(0, cant * precio - desc);
    const redondeado = Math.round(linea * 100) / 100;
    itemsSubtotales.push(redondeado);
    subtotal += redondeado;
  }
  const descCab = Math.max(0, Number(descuentoCabecera) || 0);
  const total = Math.max(0, Math.round((subtotal - descCab) * 100) / 100);
  return {
    subtotal: Math.round(subtotal * 100) / 100,
    total,
    itemsSubtotales,
  };
}
