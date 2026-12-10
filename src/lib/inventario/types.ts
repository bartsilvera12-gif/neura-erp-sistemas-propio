export type MetodoValuacion = "CPP" | "FIFO" | "LIFO";
export type TipoMovimiento = "ENTRADA" | "SALIDA" | "AJUSTE";
export type OrigenMovimiento =
  | "compra"
  | "venta"
  | "ajuste_manual"
  | "inventario_inicial"
  | "recepcion"
  | "ajuste"
  | "perdida"
  | "anulacion_ajuste"
  | "traslado_salida"
  | "traslado_entrada"
  | "anulacion_traslado";

export interface GaleriaFoto {
  path: string;
  url: string;
  orden: number;
}

export interface Producto {
  id: string;
  nombre: string;
  sku: string;
  costo_promedio: number;
  precio_venta: number;
  stock_actual: number;
  stock_minimo: number;
  unidad_medida: string;
  metodo_valuacion: MetodoValuacion;
  codigo_barras?: string | null;
  codigo_barras_interno?: boolean;
  imagen_path?: string | null;
  imagen_url?: string | null;
  categoria_principal_id?: string | null;
  ubicacion_principal_id?: string | null;
  proveedor_principal_id?: string | null;

  // ── Publicación en Neura Market ─────────────────────────────────────────
  /** Visible en el catálogo público del Market. */
  publicado_web?: boolean;
  /** Aparece en la sección de destacados. Requiere publicado_web = true. */
  destacado?: boolean;
  /** Marca del fabricante (campo libre). Se muestra como filtro en el Market. */
  marca?: string | null;
  /** Slug de categoría web (ver `categorias-web.ts`). */
  categoria_web?: string | null;
  /** Slug de subcategoría web. */
  subcategoria_web?: string | null;
  /** Descripción larga para el detalle del producto en el Market. */
  descripcion_web?: string | null;
  /** URL slug único por empresa. NULL si todavía no se publicó. */
  slug?: string | null;
  /** Path de la foto de portada en Supabase Storage. */
  foto_portada_path?: string | null;
  /** URL firmada / pública de la foto de portada. */
  foto_portada_url?: string | null;
  /** Fotos adicionales que arman la galería del detalle. */
  galeria?: GaleriaFoto[];
  /** Producto pequeño: entra en la regla de delivery en el día. */
  apto_delivery_rapido?: boolean;
}

export interface MovimientoInventario {
  id: string;
  producto_id: string;
  producto_nombre: string;
  producto_sku: string;
  tipo: TipoMovimiento;
  cantidad: number;
  costo_unitario: number;
  origen: OrigenMovimiento;
  fecha: string;       // ISO string
  referencia?: string; // ej: "COMP-000001"
  created_by?: string | null;
  usuario_nombre?: string | null;
  /** Depósito donde pasó (vacío en movimientos anteriores al stock por depósito). */
  ubicacion_id?: string | null;
  ubicacion_nombre?: string | null;
  /** En un traslado, el otro depósito. */
  contraparte_nombre?: string | null;
  documento_tipo?: string | null;
  documento_id?: string | null;
  documento_numero?: string | null;
  /** Cuánto quedó en el depósito después del movimiento. */
  saldo_deposito?: number | null;
}
