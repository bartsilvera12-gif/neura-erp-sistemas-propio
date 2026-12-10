import { ctxV2, fallo, ok } from "@/lib/erp2/server";
import { pedirProveedor } from "@/lib/pedidos/server/pedidos-pg";

export const runtime = "nodejs";
type P = { params: Promise<{ id: string }> };

/** POST /api/v2/pedidos/[id]/pedir-proveedor — orden de compra borrador a Fastrax con los ítems FTX-. */
export async function POST(request: Request, { params }: P) {
  try {
    const c = await ctxV2(request, "ventas");
    const { id } = await params;
    return ok(await pedirProveedor(c.pool, { empresaId: c.empresaId, usuarioId: c.usuarioId, nombre: c.nombre }, id));
  } catch (err) {
    return fallo(err, "POST /pedidos/[id]/pedir-proveedor");
  }
}
