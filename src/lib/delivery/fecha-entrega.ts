/**
 * Regla de fecha de entrega (la misma que `neura.delivery_fecha_sugerida` en SQL).
 *
 * - Retiro → sin fecha.
 * - Delivery con la regla activa, todos los ítems aptos para delivery rápido y con stock,
 *   antes de la hora de corte y en un día hábil → hoy.
 * - Si no → próximo día hábil (es una sugerencia: se puede editar).
 * - Sábados (si `sabado_solo_chicos`): solo salen pedidos donde todos los productos son chicos
 *   (= apto delivery rápido) y solo hasta `sabado_hasta` (mediodía). Si no, el sábado se saltea.
 *
 * Todo se calcula en la zona horaria de la config (America/Asuncion por defecto).
 */
export interface ConfigDelivery {
  regla_activa: boolean;
  /** "HH:MM" o "HH:MM:SS". */
  hora_corte: string;
  /** ISO: 1 = lunes … 7 = domingo. */
  dias_habiles: number[];
  zona_horaria: string;
  /** Sábados solo pedidos con todos los productos chicos. */
  sabado_solo_chicos: boolean;
  /** "HH:MM": hasta qué hora se entrega el sábado. */
  sabado_hasta: string;
}

export const CONFIG_DELIVERY_DEFAULT: ConfigDelivery = {
  regla_activa: false,
  hora_corte: "13:00",
  dias_habiles: [1, 2, 3, 4, 5, 6],
  zona_horaria: "America/Asuncion",
  sabado_solo_chicos: true,
  sabado_hasta: "12:00",
};

export interface ItemFecha {
  cantidad: number;
  apto_delivery_rapido: boolean;
  stock_actual: number;
}

/** Fecha (YYYY-MM-DD) y hora (HH:MM) de `ahora` en la zona horaria indicada. */
export function ahoraEnZona(zona: string, ahora: Date = new Date()): { fecha: string; hora: string } {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: zona,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(ahora);
  const v = (t: string) => partes.find((p) => p.type === t)?.value ?? "00";
  return { fecha: `${v("year")}-${v("month")}-${v("day")}`, hora: `${v("hour")}:${v("minute")}` };
}

/** Día ISO (1 = lunes … 7 = domingo) de una fecha YYYY-MM-DD. */
function diaIso(fecha: string): number {
  const d = new Date(`${fecha}T12:00:00Z`).getUTCDay();
  return d === 0 ? 7 : d;
}

function sumarDias(fecha: string, n: number): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Próximo día hábil estrictamente después de `fecha`. `saltarSabado`: el sábado no cuenta. */
export function proximoHabil(fecha: string, dias: number[], saltarSabado = false): string {
  let d = fecha;
  for (let i = 0; i < 14; i++) {
    d = sumarDias(d, 1);
    if (saltarSabado && diaIso(d) === 6) continue;
    if (dias.length === 0 || dias.includes(diaIso(d))) return d;
  }
  return d;
}

export function fechaEntregaSugerida(
  modalidad: "retiro" | "delivery",
  items: ItemFecha[],
  config: ConfigDelivery = CONFIG_DELIVERY_DEFAULT,
  ahora: Date = new Date()
): string | null {
  if (modalidad !== "delivery") return null;
  const { fecha, hora } = ahoraEnZona(config.zona_horaria || "America/Asuncion", ahora);
  const todoChico = items.length > 0 && items.every((i) => i.apto_delivery_rapido);
  const todoRapido = todoChico && items.every((i) => Number(i.stock_actual) >= Number(i.cantidad));
  const reglaSabado = config.sabado_solo_chicos !== false;
  const saltarSabado = reglaSabado && !todoChico;
  let corte = (config.hora_corte || "13:00").slice(0, 5);
  if (diaIso(fecha) === 6 && reglaSabado) {
    const hasta = (config.sabado_hasta || "12:00").slice(0, 5);
    if (hasta < corte) corte = hasta;
  }
  if (config.regla_activa && todoRapido && hora < corte && config.dias_habiles.includes(diaIso(fecha)) && !(saltarSabado && diaIso(fecha) === 6)) {
    return fecha;
  }
  return proximoHabil(fecha, config.dias_habiles, saltarSabado);
}
