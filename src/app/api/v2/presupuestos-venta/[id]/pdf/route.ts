import { ctxV2, fallo } from "@/lib/erp2/server";
import { buildPresupuestoPdf } from "@/lib/presupuestos/presupuesto-pdf";
import { emisorPresupuesto, unPresupuesto } from "@/lib/presupuestos/server/presupuestos-pg";

export const runtime = "nodejs";
type P = { params: Promise<{ id: string }> };

/** GET /api/v2/presupuestos-venta/[id]/pdf — el presupuesto en PDF, para mandarle al cliente. */
export async function GET(request: Request, { params }: P) {
  try {
    const c = await ctxV2(request, "ventas");
    const { id } = await params;
    const [p, emisor] = await Promise.all([unPresupuesto(c.pool, c.empresaId, id), emisorPresupuesto(c.pool, c.empresaId)]);
    const pdf = await buildPresupuestoPdf({
      numero: p.numero,
      fecha: new Date(p.created_at).toISOString(),
      valido_hasta: p.valido_hasta,
      emisor,
      cliente: { nombre: p.cliente_nombre, documento: p.cliente_documento, telefono: p.cliente_telefono, email: p.cliente_email },
      vendedor: p.vendedor_nombre ?? p.usuario_nombre ?? null,
      items: (p.items as { producto_nombre: string; sku: string | null; cantidad: number; precio_unitario: number; subtotal: number }[]).map((i) => ({
        nombre: i.producto_nombre, sku: i.sku, cantidad: i.cantidad, precio_unitario: i.precio_unitario, subtotal: i.subtotal,
      })),
      total: p.total,
      condiciones: p.condiciones,
    });
    return new Response(new Uint8Array(pdf), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="Presupuesto-${String(p.numero).padStart(4, "0")}.pdf"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (err) {
    return fallo(err, "GET /presupuestos-venta/[id]/pdf");
  }
}
