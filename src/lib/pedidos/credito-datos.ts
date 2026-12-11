// Shape del formulario de solicitud de crédito que se guarda en
// pedidos_venta.credito_datos (jsonb). Todos los campos son opcionales
// hasta que el vendedor "complete" el formulario.

export interface CreditoAdjunto {
  path: string;      // ruta en el bucket (ej: empresaId/pedidoId/iva/...)
  nombre: string;
  size_bytes: number;
  uploaded_at: string;
}

export interface CreditoReferencia {
  nombre: string;
  telefono: string;
  vinculo: string;
}

export interface CreditoDatos {
  personales?: {
    ci?: string;
    nombres?: string;
    estado_civil?: string;
    fecha_nacimiento?: string; // YYYY-MM-DD
    direccion?: string;
    barrio?: string;
    ciudad?: string;
    celular?: string;
  };
  laboral?: {
    nombre_empresa?: string;
    cargo?: string;
    direccion?: string;
    ciudad?: string;
    barrio?: string;
    telefono?: string;
    salario?: string; // texto libre (puede ser rango)
  };
  referencias_personales?: CreditoReferencia[];
  iva_pdfs?: CreditoAdjunto[]; // hasta 6
  completado_at?: string;
  completado_by?: string;
}

export const CREDITO_BUCKET = "pedidos-credito";
export const CREDITO_PDF_MAX_BYTES = 10 * 1024 * 1024; // 10 MB por PDF
export const CREDITO_PDFS_ESPERADOS = 6;

export function creditoPdfPath(empresaId: string, pedidoId: string, nombre: string): string {
  const limpio = (nombre || "archivo.pdf")
    .normalize("NFKD")
    .replace(/[^\w.-]+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 80);
  return `${empresaId}/${pedidoId}/iva/${Date.now()}-${Math.random().toString(36).slice(2, 8)}-${limpio}`;
}
