/**
 * Matriz de comisiones 2D (Revenue × Recurrencia → %). Modelo "sin sueldo base":
 *   Comisión = Revenue × % de la celda,  donde la celda sale de cruzar el tramo de
 *   REVENUE (fila) con el tramo de RECURRENCIA (columna).
 *
 * Reglas:
 *  - GATE: se cobra solo si revenue >= revenue_min Y recurrencia >= recurrencia_min; si no, 0.
 *  - Bracketing por PISO: cae en el tramo más alto cuyo "desde" no supera el valor.
 *    Por encima del máximo se usa el último tramo (lo resuelve el floor, sin fila extra).
 *  - Si no hay celda para el cruce (estructura incompleta) → 0.
 *
 * Función PURA: no toca DB. El preview le pasa las celdas y el config ya leídos.
 */

export type MatrizCelda = { revenue_desde: number; recurrencia_desde: number; porcentaje: number };
export type MatrizConfig = { activo: boolean; revenue_min: number; recurrencia_min: number };

export type MatrizResultado = {
  /** true si pasó el gate y se encontró celda. */
  aplica: boolean;
  /** Piso de revenue del tramo en el que cayó (null si no aplica). */
  revenue_tramo: number | null;
  /** Piso de recurrencia del tramo en el que cayó (null si no aplica). */
  recurrencia_tramo: number | null;
  /** % de la celda (0 si no aplica). */
  porcentaje: number;
  /** Comisión = revenue × %/100 (0 si no aplica). */
  comision: number;
};

const SIN_COMISION: MatrizResultado = {
  aplica: false,
  revenue_tramo: null,
  recurrencia_tramo: null,
  porcentaje: 0,
  comision: 0,
};

/** Piso alcanzado: el mayor `desde` que no supera `valor`. null si ninguno. */
function pisoAlcanzado(valor: number, desdes: number[]): number | null {
  let piso: number | null = null;
  for (const d of desdes) {
    if (d <= valor && (piso === null || d > piso)) piso = d;
  }
  return piso;
}

/**
 * Resuelve la comisión de un asesor por la matriz. `revenue` y `recurrencia` son los
 * totales del asesor en el período.
 */
export function comisionPorMatriz(
  revenue: number,
  recurrencia: number,
  celdas: MatrizCelda[],
  config: MatrizConfig
): MatrizResultado {
  const rev = Number(revenue) || 0;
  const rec = Number(recurrencia) || 0;

  // Gate: ambas condiciones. Debajo de cualquiera de los dos pisos → no cobra.
  if (rev < config.revenue_min || rec < config.recurrencia_min) return SIN_COMISION;
  if (!Array.isArray(celdas) || celdas.length === 0) return SIN_COMISION;

  const revTramo = pisoAlcanzado(rev, [...new Set(celdas.map((c) => c.revenue_desde))]);
  const recTramo = pisoAlcanzado(rec, [...new Set(celdas.map((c) => c.recurrencia_desde))]);
  if (revTramo === null || recTramo === null) return SIN_COMISION;

  const celda = celdas.find((c) => c.revenue_desde === revTramo && c.recurrencia_desde === recTramo);
  if (!celda) return SIN_COMISION;

  const pct = Number(celda.porcentaje) || 0;
  return {
    aplica: true,
    revenue_tramo: revTramo,
    recurrencia_tramo: recTramo,
    porcentaje: pct,
    comision: Math.round(((rev * pct) / 100) * 100) / 100,
  };
}
