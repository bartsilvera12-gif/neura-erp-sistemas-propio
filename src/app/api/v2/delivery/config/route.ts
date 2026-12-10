import { ctxV2, ErrorV2, fallo, ok } from "@/lib/erp2/server";
import { configDelivery, guardarConfig, listarRepartidores, listarZonas, usuariosEmpresa } from "@/lib/delivery/server/delivery-pg";

export const runtime = "nodejs";

/** GET /api/v2/delivery/config — regla, zonas, repartidores y usuarios para elegir. */
export async function GET(request: Request) {
  try {
    const c = await ctxV2(request, "ventas");
    const [config, zonas, repartidores, usuarios] = await Promise.all([
      configDelivery(c.pool, c.empresaId), listarZonas(c.pool, c.empresaId), listarRepartidores(c.pool, c.empresaId),
      c.esAdmin ? usuariosEmpresa(c.empresaId) : Promise.resolve([]),
    ]);
    return ok({ config, zonas, repartidores, usuarios, puede_editar: c.esAdmin });
  } catch (err) {
    return fallo(err, "GET /delivery/config");
  }
}

/** PUT /api/v2/delivery/config — { regla_activa, hora_corte, dias_habiles, sabado_solo_chicos, sabado_hasta } (solo admin). */
export async function PUT(request: Request) {
  try {
    const c = await ctxV2(request, "ventas");
    if (!c.esAdmin) throw new ErrorV2("Solo un administrador puede cambiar la configuración de delivery.", 403);
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    return ok(await guardarConfig(c.pool, c.empresaId, b));
  } catch (err) {
    return fallo(err, "PUT /delivery/config");
  }
}
