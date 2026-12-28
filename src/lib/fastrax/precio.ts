/**
 * Precio de venta de los productos de Fastrax (Neura Market y ERP).
 *
 * Fastrax nos pasa su precio mayorista en Gs; eso es nuestro costo. Encima va
 * el margen de Neura, medido sobre el precio de venta como lo muestra el ERP
 * ((precio - costo) / precio): 20% => precio = costo / 0,8. La comisión del vendedor que concreta la venta (3%) sale
 * de ese margen, no se suma al precio.
 */
export const MARGEN_FASTRAX = 0.2;
export const COMISION_VENDEDOR_FASTRAX = 0.03;

/** Precio con 20% de margen sobre la venta, redondeado hacia arriba a la centena. */
export function precioVentaFastrax(costoGs: number): number {
  if (!Number.isFinite(costoGs) || costoGs <= 0) return 0;
  return Math.ceil(costoGs / (1 - MARGEN_FASTRAX) / 100) * 100;
}
