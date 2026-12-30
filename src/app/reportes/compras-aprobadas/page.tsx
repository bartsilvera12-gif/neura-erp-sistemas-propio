"use client";

/** Reportes › Compras aprobadas y pagadas (registro de lo ya resuelto en Compras). */
import RegistroCompras from "@/erp2/paginas/compras/registro";
import { ProveedorErp2 } from "@/erp2/lib/sesion/ProveedorErp2";

export default function Page() {
  return (
    <ProveedorErp2>
      <RegistroCompras />
    </ProveedorErp2>
  );
}
