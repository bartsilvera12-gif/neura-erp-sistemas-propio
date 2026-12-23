import { apiFetch } from "@/lib/api/fetch-with-supabase-session";

export type IvaTipo = "exenta" | "5" | "10";
export type GastoEstado = "borrador" | "confirmado" | "anulado" | "historico" | "aprobado" | "rechazado";

export interface GastoItemForm {
  descripcion: string;
  cuenta_contable_id: string | null;
  subtotal: number;
  iva_tipo: IvaTipo;
}

export interface GastoHeaderForm {
  proveedor_id: string | null;
  descripcion: string | null;
  tipo_comprobante: string | null;
  numero_comprobante: string | null;
  timbrado: string | null;
  fecha_comprobante: string | null;
  fecha_contable: string | null;
  tipo_pago: "contado" | "credito" | null;
  plazo_dias: number | null;
  fecha_vencimiento: string | null;
  moneda: string | null;
  cuenta_contrapartida_id: string | null;
  items: GastoItemForm[];
}

export interface GastoItemDetalle {
  id: string;
  descripcion: string;
  cuenta_contable_id: string | null;
  cuenta_codigo: string | null;
  cuenta_denominacion: string | null;
  subtotal: number;
  iva_tipo: IvaTipo;
  monto_iva: number;
  total_linea: number;
}

export interface GastoDetalle {
  header: Record<string, unknown> & {
    id: string; estado: GastoEstado; numero: string | null;
    proveedor_id: string | null; proveedor_nombre: string | null; proveedor_ruc: string | null;
    tipo_comprobante: string | null; numero_comprobante: string | null; timbrado: string | null;
    fecha_comprobante: string | null; fecha_contable: string | null; tipo_pago: string | null;
    plazo_dias: number | null; fecha_vencimiento: string | null; moneda: string | null;
    subtotal: number | null; monto_iva: number | null; total: number | null;
    categoria: string | null; descripcion: string | null; monto: number | null;
    motivo_anulacion: string | null;
  };
  items: GastoItemDetalle[];
}

type Result<T> = { ok: true; data: T } | { ok: false; error: string; status: number };

async function call<T>(url: string, init?: RequestInit): Promise<Result<T>> {
  try {
    const r = await apiFetch(url, init);
    const j = await r.json().catch(() => ({}));
    if (!r.ok || !j?.success) return { ok: false, error: j?.error ?? `Error ${r.status}`, status: r.status };
    return { ok: true, data: j.data as T };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : "Error de red", status: 0 };
  }
}

const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

type GastoResult = { gasto: Record<string, unknown> };

export const getGastoDetalle = (id: string) => call<GastoDetalle>(`/api/gastos/${id}`);

/** Crea y confirma en un solo paso (con idempotencia anti doble-clic). */
export const confirmarNuevo = (h: GastoHeaderForm, idempotencyKey: string) =>
  call<GastoResult>(`/api/gastos`, jsonInit("POST", { ...h, idempotency_key: idempotencyKey }));

/** Guarda una SOLICITUD de gasto (borrador, sin confirmar ni número). */
export const guardarSolicitud = (h: GastoHeaderForm) =>
  call<GastoResult>(`/api/gastos`, jsonInit("POST", { ...h, borrador: true }));

/** Guarda + confirma un documento existente (borrador o histórico → confirmado) = Aprobar la solicitud. */
export const confirmarExistente = (id: string, h: GastoHeaderForm) =>
  call<GastoResult>(`/api/gastos/${id}/confirmar`, jsonInit("POST", h));

export const eliminarBorrador = (id: string) => call<{ deleted: boolean }>(`/api/gastos/${id}`, { method: "DELETE" });
export const anularGasto = (id: string, motivo: string) => call<GastoResult>(`/api/gastos/${id}/anular`, jsonInit("POST", { motivo }));

// ── Gastos 2.0 — Solicitud de gasto SIMPLE (solicitud → aprobación) ──────────

export interface SolicitudGastoForm {
  tipo_gasto: string | null;
  descripcion: string | null;
  recurrencia: "unico" | "mensual";
  metodo_pago: string | null;
  moneda: "PYG" | "USD";
  tipo_cambio: number | null;
  internacional: boolean;
  monto_origen: number;
  /** Delivery: si el gasto tiene envío, y su costo en Gs (se suma al total). */
  delivery: boolean;
  costo_envio: number;
  fecha_vencimiento: string | null;
  /** Día del mes (1-31) en que vence un gasto mensual. */
  dia_vencimiento: number | null;
  hora_aviso: string | null;
  /** Cliente asociado (opcional): el gasto queda en el historial de ese cliente. */
  cliente_id: string | null;
  cliente_nombre: string | null;
  /** Proveedor al que se le paga (opcional). */
  proveedor_id: string | null;
  proveedor_nombre: string | null;
  /** Datos para transferir (opcionales; solo con método Transferencia). */
  transf_banco: string | null;
  transf_cuenta: string | null;
  transf_titular: string | null;
  transf_documento: string | null;
  transf_alias: string | null;
}

/** Crea una solicitud de gasto simple (borrador) y avisa a Guillermo. */
export const crearSolicitudGasto = (h: SolicitudGastoForm) =>
  call<GastoResult>(`/api/gastos/solicitud`, jsonInit("POST", h));

/** Edita una solicitud de gasto en borrador. */
export const actualizarSolicitudGasto = (id: string, h: SolicitudGastoForm) =>
  call<GastoResult>(`/api/gastos/solicitud/${id}`, jsonInit("PATCH", h));

/** Aprueba una solicitud de gasto (borrador → aprobado, sin asiento). */
export const aprobarSolicitudGasto = (id: string) =>
  call<GastoResult>(`/api/gastos/solicitud/${id}/aprobar`, jsonInit("POST", {}));

/** Rechaza una solicitud de gasto (borrador → rechazado). El motivo es obligatorio. */
export const rechazarSolicitudGasto = (id: string, motivo: string) =>
  call<GastoResult>(`/api/gastos/solicitud/${id}/rechazar`, jsonInit("POST", { motivo }));

/** ¿El usuario actual puede aprobar/rechazar solicitudes de gasto? (Guillermo o administradores). */
export const getPermisosGasto = () => call<{ puede_aprobar: boolean; es_directorio?: boolean; usuario_id: string }>(`/api/gastos/solicitud/permisos`);

/** Gasto con visto bueno que espera la decisión de Directorio. */
export interface GastoDirectorio {
  id: string; categoria: string | null; descripcion: string | null; total: number | string | null;
  solicitado_por: string | null; preaprobado_por: string | null; cliente_nombre: string | null;
  proveedor_nombre?: string | null;
}
export const getGastosDirectorio = () =>
  call<{ es_directorio: boolean; gastos: GastoDirectorio[] }>(`/api/gastos/directorio`, { cache: "no-store" });
/** Decisión final de Directorio. El motivo es obligatorio al rechazar. */
export const resolverGastoDirectorio = (id: string, accion: "aprobar" | "rechazar", motivo = "") =>
  call<GastoResult>(`/api/gastos/directorio/${id}`, jsonInit("POST", { accion, motivo }));

/** Historial de un gasto mensual: la solicitud original y el gasto de cada mes. */
export const getHistorialGasto = (id: string) =>
  call<{ origen_id: string; gastos: Record<string, unknown>[] }>(`/api/gastos/${id}/historial`, { cache: "no-store" });
/** Sube la factura (foto o PDF) de un gasto, o reemplaza la que tenía. */
export const subirFacturaGasto = (id: string, file: File) => {
  const fd = new FormData();
  fd.append("file", file);
  return call<GastoResult>(`/api/gastos/${id}/factura`, { method: "POST", body: fd });
};
/** Link temporal para ver la factura de un gasto. */
export const getFacturaGastoUrl = (id: string) =>
  call<{ url: string; nombre: string | null; mime: string | null }>(`/api/gastos/${id}/factura`, { cache: "no-store" });
/** Da de baja un gasto mensual (no se vuelve a pedir) o lo reactiva. */
export const bajaGastoMensual = (id: string, reactivar = false) =>
  call<GastoResult>(`/api/gastos/${id}/baja`, jsonInit("POST", { reactivar }));

export interface ClienteGastoOpcion { id: string; nombre: string; ruc: string | null }
/** Buscador de clientes para asociar a un gasto. */
export const buscarClientesGasto = (q: string) =>
  call<{ clientes: ClienteGastoOpcion[] }>(`/api/gastos/clientes?q=${encodeURIComponent(q)}`);

export interface ProveedorGastoOpcion { id: string; nombre: string; ruc: string | null }
/** Buscador de proveedores para una solicitud de gasto. */
export const buscarProveedoresGasto = (q: string) =>
  call<{ proveedores: ProveedorGastoOpcion[] }>(`/api/gastos/proveedores?q=${encodeURIComponent(q)}`);
/** Alta rápida de proveedor desde la solicitud (si ya existe con ese nombre o RUC, devuelve ese). */
export const crearProveedorGasto = (nombre: string, ruc: string | null) =>
  call<{ proveedor: ProveedorGastoOpcion }>(`/api/gastos/proveedores`, jsonInit("POST", { nombre, ruc }));

export interface CotizacionMercado { venta: number; fuente: string; fecha: string; stale?: boolean }
/** Cotización USD→Gs de mercado (≈ Google). */
export const getCotizacionMercado = () => call<CotizacionMercado>(`/api/cotizacion-mercado`);
