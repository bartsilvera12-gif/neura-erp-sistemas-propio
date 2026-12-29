"use client";

/** /ventas/presupuestos/nuevo — el mismo formulario del pedido, en modo presupuesto (?editar=<id> para corregir uno). */
import { FormularioVenta } from "@/erp2/paginas/ventas/pedido-nuevo";

export default function PresupuestoNuevo() {
  return <FormularioVenta modo="presupuesto" />;
}
