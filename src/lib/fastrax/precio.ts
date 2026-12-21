/**
 * Precio de venta de los productos de Fastrax (Neura Market y ERP).
 *
 * Fastrax nos pasa su precio mayorista en Gs; eso es nuestro costo. Encima va
 * el margen de Neura. La comisión del vendedor que concreta la venta (3%) sale
 * de ese margen, no se suma al precio.
 */
export const MARGEN_FASTRAX = 0.2;
export const COMISION_VENDEDOR_FASTRAX = 0.03;

/** Costo Fastrax (Gs) + 20%, redondeado hacia arriba a la centena. */
export function precioVentaFastrax(costoGs: number): number {
  if (!Number.isFinite(costoGs) || costoGs <= 0) return 0;
  return Math.ceil((costoGs * (1 + MARGEN_FASTRAX)) / 100) * 100;
}
