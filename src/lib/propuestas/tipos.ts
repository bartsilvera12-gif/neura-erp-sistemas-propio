/** Una pieza del catálogo: un servicio que se puede sumar a una propuesta. */
export type Pieza = {
  id: string;
  seccion: string;
  titulo: string;
  descripcion: string;
  sort_order: number;
};

/** Una pieza ya puesta en una propuesta: copia del texto, así editar el catálogo no cambia propuestas viejas. */
export type PiezaEnPropuesta = { pieza_id: string | null; titulo: string; descripcion: string };

/** Un producto del inventario (hardware) puesto en una propuesta: nombre y precio copiados al sumarlo. */
export type ProductoEnPropuesta = {
  producto_id: string | null;
  nombre: string;
  sku: string;
  cantidad: number;
  precio_unitario: number;
};

/** Producto del inventario tal como lo devuelve el buscador de Propuestas. */
export type ProductoInventarioPropuesta = {
  id: string;
  nombre: string;
  sku: string | null;
  precio_venta: number | null;
  stock_actual: number | null;
  unidad_medida: string | null;
  foto_portada_url: string | null;
};

export type Propuesta = {
  id: string;
  numero: number;
  cliente_id: string | null;
  cliente_nombre: string;
  titulo: string;
  bajada: string;
  piezas: PiezaEnPropuesta[];
  /** Hardware del inventario: va en su propia sección de la hoja, con su total. */
  productos: ProductoEnPropuesta[];
  inversion_total: number | null;
  cuota_mensual: number | null;
  condiciones: string;
  /** Clientes bandera que se muestran en el pie de la propuesta. */
  clientes_bandera: string[];
  created_at: string;
  updated_at: string;
};

export const CONDICIONES_POR_DEFECTO =
  "Alcance técnico, plazos y condiciones de pago: sujetos a acuerdo entre las partes.\nCostos y consumos de plataformas externas no incluidos, salvo acuerdo expreso.";
