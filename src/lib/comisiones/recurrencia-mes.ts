import "server-only";

/**
 * Recurrencia NUEVA del mes por vendedor (para el gate/columna de la matriz de comisiones).
 *
 * = suma de la cuota (`suscripciones.precio`) de las SUSCRIPCIONES vigentes que ARRANCAN en el mes
 *   (por `suscripciones.fecha_inicio` = cuándo empieza a facturarse la recurrencia), cuyo cliente
 *   sea SaaS/Mixto, atribuida al VENDEDOR del cliente (`clientes.vendedor_usuario_id`).
 *
 * OJO: se cuenta por `fecha_inicio` (inicio real de la recurrencia), NO por `created_at` ni por el
 * alta del cliente. `created_at` se re-escribe en cambios de precio / backfills (un cliente que
 * paga desde julio podía figurar "creado" en diciembre y colarse). `fecha_inicio` es el dato
 * económico: los upsells/altas que arrancan este mes suman; los clientes viejos no.
 *
 * Métrica SEPARADA del revenue. Acá se usa solo como ENTRADA de la matriz (columna de recurrencia).
 */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySb = any;

const ESTADOS_SUSC_NO_VIGENTE = new Set(["cancelada", "anulada", "anulado", "cancelado"]);

function rangoMes(ym: string): { desde: string; hasta: string } {
  const [yy, mm] = ym.split("-").map((x) => parseInt(x, 10));
  const nextYm = mm === 12 ? `${yy + 1}-01` : `${yy}-${String(mm + 1).padStart(2, "0")}`;
  return { desde: `${ym}-01`, hasta: `${nextYm}-01` }; // hasta exclusivo
}

/**
 * Devuelve Map<vendedor_usuario_id, recurrencia_total_gs> del mes `ym` (YYYY-MM).
 * Los clientes sin vendedor no entran (no hay a quién atribuir la recurrencia).
 */
export async function recurrenciaPorVendedorDelMes(
  sb: AnySb,
  empresaId: string,
  ym: string
): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const { desde, hasta } = rangoMes(ym);

  // 1) Suscripciones vigentes que ARRANCAN en el mes (fecha_inicio) = la recurrencia nueva del mes.
  const { data: suscData, error: suscErr } = await sb
    .from("suscripciones")
    .select("cliente_id, precio, estado, fecha_inicio")
    .eq("empresa_id", empresaId)
    .gte("fecha_inicio", desde)
    .lt("fecha_inicio", hasta);
  if (suscErr) throw new Error(suscErr.message);

  const precioPorCliente = new Map<string, number>();
  for (const s of (suscData ?? []) as Record<string, unknown>[]) {
    if (ESTADOS_SUSC_NO_VIGENTE.has(String(s.estado ?? "").trim().toLowerCase())) continue;
    const precio = Number(s.precio) || 0;
    if (precio <= 0) continue;
    const cid = s.cliente_id ? String(s.cliente_id) : "";
    if (!cid) continue;
    precioPorCliente.set(cid, (precioPorCliente.get(cid) ?? 0) + precio);
  }
  const clienteIds = [...precioPorCliente.keys()];
  if (clienteIds.length === 0) return out;

  // 2) Clientes SaaS/Mixto de esas suscripciones → su vendedor.
  const { data: cliData, error: cliErr } = await sb
    .from("clientes")
    .select("id, tipo_servicio_cliente, vendedor_usuario_id")
    .eq("empresa_id", empresaId)
    .in("id", clienteIds)
    .in("tipo_servicio_cliente", ["saas", "mixto"]);
  if (cliErr) throw new Error(cliErr.message);

  for (const c of (cliData ?? []) as Record<string, unknown>[]) {
    const cid = String(c.id ?? "");
    const vend = typeof c.vendedor_usuario_id === "string" ? c.vendedor_usuario_id.trim() : "";
    if (!vend) continue; // sin vendedor → no se atribuye
    const monto = precioPorCliente.get(cid) ?? 0;
    if (monto <= 0) continue;
    out.set(vend, (out.get(vend) ?? 0) + monto);
  }
  return out;
}
