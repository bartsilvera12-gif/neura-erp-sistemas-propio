"use client";

/**
 * Finanzas › Compras — módulo 2-en-1 (Compras + Órdenes de compra) estilo Ferretería/Zentra,
 * sobre el stack erp2 (/api/v2). "Recibir" = compra desde la orden (recepción + factura + stock).
 */
import AdquisicionesShell from "@/erp2/paginas/compras/adquisiciones";
import { ProveedorErp2 } from "@/erp2/lib/sesion/ProveedorErp2";

export default function Page() {
  return (
    <ProveedorErp2>
      <AdquisicionesShell tabInicial="compras" />
    </ProveedorErp2>
  );
}
