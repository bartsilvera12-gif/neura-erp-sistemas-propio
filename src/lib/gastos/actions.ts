import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";
import { ymdInicioFinMesLocal } from "@/lib/fechas/calendario";
import { getBrowserSupabaseForEmpresaData } from "@/lib/supabase/browser-data-client";

export type GastoEstado = "borrador" | "confirmado" | "anulado" | "historico" | "aprobado" | "rechazado";

/** Cabecera de Gastos y Servicios (compatibilidad con consumidores previos + campos nuevos). */
export type Gasto = {
  id: string;
  empresa_id: string;
  categoria: string;
  descripcion: string;
  monto: number;
  tipo: "fijo" | "variable";
  recurrente: boolean;
  frecuencia?: string;
  fecha: string;
  created_at: string;
  // Campos Fase 1 (opcionales para compatibilidad):
  numero?: string | null;
  estado?: GastoEstado;
  proveedor_id?: string | null;
  proveedor_nombre?: string | null;
  proveedor_ruc?: string | null;
  tipo_comprobante?: string | null;
  numero_comprobante?: string | null;
  timbrado?: string | null;
  fecha_comprobante?: string | null;
  tipo_pago?: string | null;
  subtotal?: number | null;
  monto_iva?: number | null;
  total?: number | null;
  estado_contable?: string | null;
  asiento_contable_id?: string | null;
  // Gastos 2.0 (solicitud simple):
  moneda?: string | null;
  tipo_cambio?: number | null;
  metodo_pago?: string | null;
  internacional?: boolean | null;
  monto_origen?: number | null;
  /** Costo del delivery en Gs (null = sin delivery). Ya está sumado en el total. */
  costo_envio?: number | null;
  fecha_vencimiento?: string | null;
  aprobado_at?: string | null;
  hora_aviso?: string | null;
  dia_vencimiento?: number | null;
  solicitado_por?: string | null;
  cliente_id?: string | null;
  cliente_nombre?: string | null;
  /** Datos para transferir (cuando el método de pago es Transferencia). */
  transf_banco?: string | null;
  transf_cuenta?: string | null;
  transf_titular?: string | null;
  transf_documento?: string | null;
  transf_alias?: string | null;
  /** Visto bueno del encargado: con esto el gasto espera a Directorio. */
  preaprobado_at?: string | null;
  preaprobado_por?: string | null;
  aprobado_por?: string | null;
  rechazado_por?: string | null;
  rechazado_at?: string | null;
  motivo_rechazo?: string | null;
  /** Gasto de UN mes de un gasto mensual: id del mensual del que salió. */
  gasto_origen_id?: string | null;
  /** Mes al que corresponde ('YYYY-MM'), en los gastos de un mes. */
  periodo?: string | null;
  /** Gasto mensual dado de baja (ya no se pide en los meses siguientes). */
  baja_at?: string | null;
  baja_por?: string | null;
  /** Factura adjunta: nombre del archivo, y quién y cuándo la subió. */
  factura_path?: string | null;
  factura_nombre?: string | null;
  factura_subida_at?: string | null;
  factura_subida_por?: string | null;
};

/** Alta de un gasto mensual (la "plantilla"): no es un pago; los pagos son los gastos de cada mes. */
export const esAltaMensual = (g: Pick<Gasto, "recurrente" | "gasto_origen_id">) => !!g.recurrente && !g.gasto_origen_id;
/** Mensual: el alta o el gasto de uno de sus meses. */
export const esMensual = (g: Pick<Gasto, "recurrente" | "gasto_origen_id">) => !!g.recurrente || !!g.gasto_origen_id;

const MESES_GASTO =["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
/** 'YYYY-MM' → "diciembre 2026" (o "dic 2026" en corto). */
export function nombrePeriodo(periodo?: string | null, corto = false): string {
  const m = /^(\d{4})-(\d{2})/.exec(periodo ?? "");
  if (!m) return "";
  const mes = MESES_GASTO[Number(m[2]) - 1] ?? m[2];
  return `${corto ? mes.slice(0, 3) : mes} ${m[1]}`;
}

function n(v: unknown): number {
  const x = Number(v);
  return Number.isFinite(x) ? x : 0;
}

export function mapRow(r: Record<string, unknown>): Gasto {
  return {
    id: r.id as string,
    empresa_id: r.empresa_id as string,
    categoria: (r.categoria as string) ?? "",
    descripcion: (r.descripcion as string) ?? "",
    monto: n(r.monto),
    tipo: (r.tipo as "fijo" | "variable") ?? "variable",
    recurrente: Boolean(r.recurrente),
    frecuencia: r.frecuencia as string | undefined,
    fecha: (r.fecha as string) ?? "",
    created_at: (r.created_at as string) ?? "",
    numero: (r.numero as string | null) ?? null,
    estado: (r.estado as GastoEstado) ?? undefined,
    proveedor_id: (r.proveedor_id as string | null) ?? null,
    proveedor_nombre: (r.proveedor_nombre as string | null) ?? null,
    proveedor_ruc: (r.proveedor_ruc as string | null) ?? null,
    tipo_comprobante: (r.tipo_comprobante as string | null) ?? null,
    numero_comprobante: (r.numero_comprobante as string | null) ?? null,
    timbrado: (r.timbrado as string | null) ?? null,
    fecha_comprobante: (r.fecha_comprobante as string | null) ?? null,
    tipo_pago: (r.tipo_pago as string | null) ?? null,
    subtotal: r.subtotal != null ? n(r.subtotal) : null,
    monto_iva: r.monto_iva != null ? n(r.monto_iva) : null,
    total: r.total != null ? n(r.total) : null,
    estado_contable: (r.estado_contable as string | null) ?? null,
    asiento_contable_id: (r.asiento_contable_id as string | null) ?? null,
    moneda: (r.moneda as string | null) ?? null,
    tipo_cambio: r.tipo_cambio != null ? n(r.tipo_cambio) : null,
    metodo_pago: (r.metodo_pago as string | null) ?? null,
    internacional: r.internacional != null ? Boolean(r.internacional) : null,
    monto_origen: r.monto_origen != null ? n(r.monto_origen) : null,
    costo_envio: r.costo_envio != null ? n(r.costo_envio) : null,
    fecha_vencimiento: (r.fecha_vencimiento as string | null) ?? null,
    aprobado_at: (r.aprobado_at as string | null) ?? null,
    hora_aviso: (r.hora_aviso as string | null) ?? null,
    dia_vencimiento: r.dia_vencimiento != null ? n(r.dia_vencimiento) : null,
    solicitado_por: (r.solicitado_por as string | null) ?? null,
    cliente_id: (r.cliente_id as string | null) ?? null,
    cliente_nombre: (r.cliente_nombre as string | null) ?? null,
    transf_banco: (r.transf_banco as string | null) ?? null,
    transf_cuenta: (r.transf_cuenta as string | null) ?? null,
    transf_titular: (r.transf_titular as string | null) ?? null,
    transf_documento: (r.transf_documento as string | null) ?? null,
    transf_alias: (r.transf_alias as string | null) ?? null,
    preaprobado_at: (r.preaprobado_at as string | null) ?? null,
    preaprobado_por: (r.preaprobado_por as string | null) ?? null,
    aprobado_por: (r.aprobado_por as string | null) ?? null,
    rechazado_por: (r.rechazado_por as string | null) ?? null,
    rechazado_at: (r.rechazado_at as string | null) ?? null,
    motivo_rechazo: (r.motivo_rechazo as string | null) ?? null,
    gasto_origen_id: (r.gasto_origen_id as string | null) ?? null,
    periodo: r.periodo ? String(r.periodo).slice(0, 7) : null,
    baja_at: (r.baja_at as string | null) ?? null,
    baja_por: (r.baja_por as string | null) ?? null,
    factura_path: (r.factura_path as string | null) ?? null,
    factura_nombre: (r.factura_nombre as string | null) ?? null,
    factura_subida_at: (r.factura_subida_at as string | null) ?? null,
    factura_subida_por: (r.factura_subida_por as string | null) ?? null,
  };
}

/** Lista de Gastos y Servicios (vía API server-side). Acepta ambas formas de respuesta. */
export async function getGastos(): Promise<Gasto[]> {
  const res = await fetchWithSupabaseSession("/api/gastos", { cache: "no-store" });
  if (!res.ok) {
    const t = await res.text().catch(() => "");
    throw new Error(t || `Error ${res.status}`);
  }
  const json = (await res.json()) as { success?: boolean; data?: unknown };
  if (!json.success) return [];
  const d = json.data as Record<string, unknown> | Record<string, unknown>[];
  const arr = Array.isArray(d) ? d : ((d?.gastos as Record<string, unknown>[]) ?? []);
  return arr.map(mapRow);
}

/**
 * Gastos del mes actual (Dashboard). RLS filtra por empresa. Excluye borradores y
 * anulados para no inflar totales; incluye confirmados e históricos (gastos reales).
 */
export async function getGastosMesActual(): Promise<Gasto[]> {
  const supabase = await getBrowserSupabaseForEmpresaData();
  const hoy = new Date();
  const { inicioYmd: inicioMes, finYmd: finMes } = ymdInicioFinMesLocal(hoy);

  const { data, error } = await supabase
    .from("gastos")
    .select("*")
    .gte("fecha", inicioMes)
    .lte("fecha", finMes)
    .not("estado", "in", "(borrador,anulado,rechazado)")
    .order("fecha", { ascending: false });

  if (error) throw new Error(error.message);
  // El alta de un mensual no suma: suma el pago de cada mes.
  return (data ?? []).map(mapRow).filter((g) => !esAltaMensual(g));
}
