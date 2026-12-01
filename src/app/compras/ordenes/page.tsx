"use client";

/** Finanzas › Compras — 2-en-1 (pestaña Órdenes de compra activa). Mismo shell que /compras. */
import AdquisicionesShell from "@/erp2/paginas/compras/adquisiciones";
import { ProveedorErp2 } from "@/erp2/lib/sesion/ProveedorErp2";

export default function Page() {
  return (
    <ProveedorErp2>
      <AdquisicionesShell tabInicial="ordenes" />
    </ProveedorErp2>
  );
}
