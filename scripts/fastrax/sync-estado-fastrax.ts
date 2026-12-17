/**
 * Sincroniza el estado de los pedidos ya enviados a Fastrax.
 * Llama op 13 por cada pedido con fastrax_pedido_id != null que todavía no
 * esté entregado o devuelto, y actualiza:
 *   - nm_pedidos_fastrax.sit_fastrax (1..9)
 *   - nm_pedidos_fastrax.estado si cambió (facturado / enviado)
 *   - nm_pedidos.estado (el que ve el cliente en el Market) según el mapeo:
 *       sit 1 (Emitido)    → "Recibido"           (sin cambios si ya estaba)
 *       sit 3 (Pagado)     → "Pagado"
 *       sit 4 (Separando)  → "Preparando"
 *       sit 5 (Separado)   → "Listo para despacho"
 *       sit 6 (Expedido)   → "En camino a nuestro depósito"
 *       sit 7 (Entregado)  → "Recibido en depósito"
 *       sit 2 (Borrado)    → "Cancelado"
 *       sit 8/9 (RMA/Dev)  → mantener
 *
 * Variables:
 *   --dry       no actualiza la DB ni llama a Fastrax si sólo listás.
 *   --confirm   corre (default).
 *   --limit=N   procesa a lo sumo N pedidos.
 */
import pg from "pg";
import { config } from "dotenv";
import { makeFastraxClient } from "../../src/lib/fastrax/client";
config({ path: ".env.local", quiet: true });

const dry = process.argv.includes("--dry");
const limitArg = process.argv.find((a) => a.startsWith("--limit="));
const LIMIT = limitArg ? Number(limitArg.split("=")[1]) : 50;

// sit Fastrax → estado nm_pedidos
const SIT_TO_ESTADO: Record<number, string | null> = {
  1: null,                              // "Emitido" en Fastrax == recién creado, no tocamos el estado del Market
  2: "Cancelado",
  3: "Pagado",
  4: "Preparando",
  5: "Listo para despacho",
  6: "En camino a nuestro depósito",
  7: "Recibido en depósito",
  8: null, // RMA - no tocamos
  9: null, // Devuelto - requiere decisión manual
};

interface Row {
  nm_pedido_id: number;
  codigo: string;
  fastrax_pedido_id: number;
  sit_anterior: number | null;
}

async function main() {
  const pool = new pg.Pool({
    connectionString: process.env.SUPABASE_DB_URL!.trim(),
    max: 3,
    ssl: { rejectUnauthorized: false },
  });
  const fx = makeFastraxClient({ url: process.env.FASTRAX_URL! });

  const { rows } = await pool.query<Row>(
    `SELECT f.nm_pedido_id, p.codigo, f.fastrax_pedido_id, f.sit_fastrax AS sit_anterior
       FROM neura_market.nm_pedidos_fastrax f
       JOIN neura_market.nm_pedidos p ON p.id = f.nm_pedido_id
      WHERE f.fastrax_pedido_id IS NOT NULL
        AND f.estado IN ('enviado','facturado')
        AND (f.sit_fastrax IS NULL OR f.sit_fastrax NOT IN (7, 2))  -- 7=entregado, 2=borrado → terminal
      ORDER BY f.actualizado ASC
      LIMIT $1`,
    [LIMIT]
  );

  console.log(`Pedidos a consultar: ${rows.length}`);
  if (rows.length === 0) { await pool.end(); return; }

  let cambios = 0, errores = 0;

  for (const r of rows) {
    if (dry) {
      console.log(`[dry] ${r.codigo} (pdc=${r.fastrax_pedido_id})`);
      continue;
    }

    let resp;
    try {
      resp = await fx.call(13, { ped: r.codigo });
    } catch (e) {
      console.warn(`✗ ${r.codigo}: ${e instanceof Error ? e.message : e}`);
      errores++;
      continue;
    }
    const header = resp[0] as Record<string, unknown>;
    const estatus = Number(header.estatus);
    if (estatus !== 0) {
      console.warn(`✗ ${r.codigo}: Fastrax estatus=${estatus} ${header.cestatus ?? ""}`);
      errores++;
      continue;
    }
    const cab = resp[1] as Record<string, unknown> | undefined;
    const sit = Number(cab?.sit);
    if (!sit) { continue; }

    const nuevoEstadoMarket = SIT_TO_ESTADO[sit];
    const sitCambio = sit !== r.sit_anterior;

    if (!sitCambio) continue;

    await pool.query(
      `UPDATE neura_market.nm_pedidos_fastrax
          SET sit_fastrax = $2, ultima_respuesta = $3, actualizado = now()
        WHERE nm_pedido_id = $1`,
      [r.nm_pedido_id, sit, JSON.stringify(resp)]
    );

    if (nuevoEstadoMarket) {
      await pool.query(
        `UPDATE neura_market.nm_pedidos SET estado = $2 WHERE id = $1 AND estado <> 'Cancelado'`,
        [r.nm_pedido_id, nuevoEstadoMarket]
      );
    }
    console.log(`${r.codigo}: sit ${r.sit_anterior ?? "-"} → ${sit}${nuevoEstadoMarket ? ` · estado "${nuevoEstadoMarket}"` : ""}`);
    cambios++;
  }

  await pool.end();
  console.log(`\n✓ sync-estado-fastrax: pedidos=${rows.length} cambios=${cambios} errores=${errores}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
