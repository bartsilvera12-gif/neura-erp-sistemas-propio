/**
 * Envía a Fastrax (op 12) los pedidos del Market que todavía no fueron enviados.
 *
 * Reglas:
 *   - Idempotente: usa `nm_pedidos.codigo` como `ped` (si ya existe, Fastrax devuelve 70 y lo tratamos como OK).
 *   - Mapea nm_pedido_items.producto (uuid) → neura.productos.sku (SKU Fastrax).
 *   - Si algún item no mapea a un SKU Fastrax válido, marca el pedido como "error" y no envía.
 *   - Reintenta hasta MAX_INTENTOS; después queda en estado "error" para revisión manual.
 *   - No envía pedidos en estados "Cancelado" o "Entregado".
 *   - No factura automáticamente: deja el pedido en estado "Emitido" en Fastrax.
 *     La facturación (op 15) la decidís manualmente cuando el cliente confirme/pague.
 *
 * Variables:
 *   --dry        no toca Fastrax ni la DB.
 *   --confirm    corre (default si no es --dry).
 *   --limit=N    procesa a lo sumo N pedidos en esta corrida.
 */
import pg from "pg";
import { config } from "dotenv";
import { makeFastraxClient } from "../../src/lib/fastrax/client";
config({ path: ".env.local", quiet: true });

const EMPRESA_NEURA = "9fd29108-4b0f-4faf-9eee-c509f6227d47";
const MAX_INTENTOS = 5;

const dry = process.argv.includes("--dry");
const limitArg = process.argv.find((a) => a.startsWith("--limit="));
const LIMIT = limitArg ? Number(limitArg.split("=")[1]) : 20;

// Map de método de pago del Market → pgt Fastrax (1=tarjeta, 2=boleta, 3=otros)
function mapPago(pago: string | null): string {
  const p = (pago ?? "").toLowerCase();
  if (p.includes("tarjeta") || p.includes("card")) return "1";
  if (p.includes("transfer") || p.includes("deposit") || p.includes("boleta")) return "2";
  return "3";
}

interface PedidoRow {
  pedido_id: number;
  codigo: string;
  pago: string | null;
  intentos: number;
}
interface ItemRow {
  nm_pedido_id: number;
  cantidad: number;
  producto: string; // uuid de neura.productos
}

async function main() {
  const pool = new pg.Pool({
    connectionString: process.env.SUPABASE_DB_URL!.trim(),
    max: 3,
    ssl: { rejectUnauthorized: false },
  });
  const fx = makeFastraxClient({ url: process.env.FASTRAX_URL! });

  // Pedidos a procesar: los que (a) no tienen fila en nm_pedidos_fastrax, o
  // (b) están en "pendiente"/"error" con intentos < MAX_INTENTOS.
  // No tocamos pedidos en estados ya cerrados del Market.
  const { rows: pedidos } = await pool.query<PedidoRow>(
    `SELECT p.id AS pedido_id, p.codigo, p.pago,
            coalesce(f.intentos, 0) AS intentos
       FROM neura_market.nm_pedidos p
       LEFT JOIN neura_market.nm_pedidos_fastrax f ON f.nm_pedido_id = p.id
      WHERE p.estado NOT IN ('Cancelado', 'Entregado')
        AND (f.id IS NULL OR (f.estado IN ('pendiente','error') AND f.intentos < $1))
      ORDER BY p.creado ASC
      LIMIT $2`,
    [MAX_INTENTOS, LIMIT]
  );

  console.log(`Pedidos a procesar: ${pedidos.length}`);
  if (pedidos.length === 0) {
    await pool.end();
    return;
  }

  // Traer todos los items de esos pedidos en una sola query
  const pedidoIds = pedidos.map((p) => p.pedido_id);
  const { rows: items } = await pool.query<ItemRow>(
    `SELECT pedido AS nm_pedido_id, cantidad, producto
       FROM neura_market.nm_pedido_items
      WHERE pedido = ANY($1::bigint[])
      ORDER BY pedido, id`,
    [pedidoIds]
  );

  // Resolver uuid → sku Fastrax (de neura.productos)
  const uuids = Array.from(new Set(items.map((i) => i.producto)));
  const { rows: skuMap } = await pool.query<{ id: string; sku: string }>(
    `SELECT id::text AS id, sku FROM neura.productos
      WHERE empresa_id = $1::uuid AND id::text = ANY($2::text[])`,
    [EMPRESA_NEURA, uuids]
  );
  const uuidToSku = new Map(skuMap.map((r) => [r.id, r.sku]));

  let ok = 0, err = 0;

  for (const p of pedidos) {
    const myItems = items.filter((it) => it.nm_pedido_id === p.pedido_id);
    if (myItems.length === 0) {
      await marcarError(pool, p.pedido_id, p.intentos, "El pedido no tiene items");
      err++;
      continue;
    }

    // Mapear items a SKUs Fastrax
    const skus: string[] = [];
    const qtds: string[] = [];
    let itemFaltante: string | null = null;
    for (const it of myItems) {
      const sku = uuidToSku.get(it.producto);
      if (!sku) { itemFaltante = it.producto; break; }
      skus.push(sku);
      qtds.push(String(it.cantidad));
    }
    if (itemFaltante) {
      await marcarError(pool, p.pedido_id, p.intentos, `Producto ${itemFaltante} no mapea a un SKU Fastrax`);
      err++;
      continue;
    }

    const payload = {
      ped: p.codigo,
      sku: skus.join(","),
      gra: skus.map(() => "").join(","),
      qtd: qtds.join(","),
      pgt: mapPago(p.pago),
    };
    console.log(`[${p.codigo}] op 12 →`, { sku: payload.sku, qtd: payload.qtd, pgt: payload.pgt });

    if (dry) { ok++; continue; }

    let resp;
    try {
      resp = await fx.call(12, payload);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await marcarError(pool, p.pedido_id, p.intentos, `fetch error: ${msg}`, null);
      err++;
      continue;
    }
    const header = resp[0] as Record<string, unknown>;
    const estatus = Number(header.estatus);
    const body = resp[1] as Record<string, unknown> | undefined;

    if (estatus === 0 || estatus === 70) {
      // 0 = creado · 70 = ya existe (idempotencia)
      const pdc = Number(body?.ped) || null;
      await pool.query(
        `INSERT INTO neura_market.nm_pedidos_fastrax
            (nm_pedido_id, fastrax_pedido_id, estado, intentos, ultima_respuesta, enviado_at, actualizado)
         VALUES ($1, $2, 'enviado', coalesce((SELECT intentos FROM neura_market.nm_pedidos_fastrax WHERE nm_pedido_id=$1),0)+1, $3, now(), now())
         ON CONFLICT (nm_pedido_id) DO UPDATE SET
            fastrax_pedido_id = COALESCE(EXCLUDED.fastrax_pedido_id, neura_market.nm_pedidos_fastrax.fastrax_pedido_id),
            estado = 'enviado',
            intentos = neura_market.nm_pedidos_fastrax.intentos + 1,
            ultima_respuesta = $3,
            enviado_at = COALESCE(neura_market.nm_pedidos_fastrax.enviado_at, now()),
            actualizado = now()`,
        [p.pedido_id, pdc, JSON.stringify(resp)]
      );
      console.log(`  ✓ ${estatus === 0 ? "creado" : "ya existia"} · pdc=${pdc}`);
      ok++;
    } else {
      await marcarError(pool, p.pedido_id, p.intentos,
        `Fastrax estatus=${estatus} ${header.cestatus ?? ""}`, resp);
      err++;
    }
  }

  await pool.end();
  console.log(`\n✓ send-pedidos-fastrax: procesados=${pedidos.length} ok=${ok} errores=${err}`);
}

async function marcarError(pool: pg.Pool, pedidoId: number, intentosPrev: number, mensaje: string, respuesta: unknown = null) {
  await pool.query(
    `INSERT INTO neura_market.nm_pedidos_fastrax
        (nm_pedido_id, estado, intentos, ultimo_error, ultima_respuesta, actualizado)
       VALUES ($1, 'error', $2, $3, $4, now())
       ON CONFLICT (nm_pedido_id) DO UPDATE SET
          estado = 'error',
          intentos = neura_market.nm_pedidos_fastrax.intentos + 1,
          ultimo_error = $3,
          ultima_respuesta = $4,
          actualizado = now()`,
    [pedidoId, intentosPrev + 1, mensaje, respuesta ? JSON.stringify(respuesta) : null]
  );
  console.warn(`  ✗ error: ${mensaje}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
