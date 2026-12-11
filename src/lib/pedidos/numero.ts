/**
 * El módulo comercial muestra "PV-000001" pero en algunos tenants (p. ej. neura,
 * que ya usaba pedidos_venta para delivery) la columna `numero` es INTEGER NOT NULL
 * con UNIQUE(empresa, numero). Para convivir guardamos el contador entero en
 * `numero` y el display "PV-xxx" en `numero_pv`. El UI del comercial siempre lee
 * `numero`, así que normalizamos la respuesta antes de salir.
 */
export function pedidoConNumeroDisplay<T extends Record<string, unknown>>(row: T): T {
  const npv = typeof row.numero_pv === "string" && row.numero_pv ? row.numero_pv : null;
  return npv ? { ...row, numero: npv } : row;
}
