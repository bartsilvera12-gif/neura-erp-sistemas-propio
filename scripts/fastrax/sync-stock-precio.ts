/**
 * Sync recurrente de stock y precio.
 * Trae op 98 (saldos, precios y activos) en una sola llamada y actualiza
 * neura.productos de la empresa Neura.
 *
 * - precio_venta  = pre (o precopromo si promo=1 y > 0) + 20% de margen (src/lib/fastrax/precio.ts)
 * - costo_promedio = pre  (precio mayorista Fastrax)
 * - stock_actual  = sal
 * - publicado_web = (atv=1 AND sta OK)  (si atv=0 → despublicar, pero no tocar activo)
 *
 * No toca productos que no existan en neura.productos (necesitan sync-productos primero).
 *
 * Flags:
 *   --dry      : no escribe
 *   --confirm  : ejecuta
 *   --insert-missing  : inserta skeleton (nombre="Producto <sku>") de los SKUs que falten
 */
import { config } from "dotenv";
import pg from "pg";
import { join } from "path";
import { makeFastraxClient } from "../../src/lib/fastrax/client";
import { precioVentaFastrax } from "../../src/lib/fastrax/precio";
config({ path: join(process.cwd(), ".env.local"), quiet: true });

const EMPRESA_NEURA = "9fd29108-4b0f-4faf-9eee-c509f6227d47";

type Op98Item = {
  sku: string | number;
  pre: string | number;
  atv: string | number;
  sal: string | number;
  promo?: number;
  precopromo?: string | number;
};

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

async function main() {
  const dry = process.argv.includes("--dry");
  const confirm = process.argv.includes("--confirm");
  const insertMissing = process.argv.includes("--insert-missing");
  if (!dry && !confirm) { console.error("Pasá --dry o --confirm."); process.exit(2); }

  const fx = makeFastraxClient({
    url: process.env.FASTRAX_URL ?? "https://sisfxapi.fastrax.com.py:60253/MarketPlace/production.php",
  });

  console.log("→ Op 98 (saldos, precios y activos)...");
  const t0 = Date.now();
  const resp = await fx.call(98);
  if (!fx.ok(resp)) throw new Error("op 98 falló: " + JSON.stringify(fx.header(resp)));
  const items = resp.slice(1) as Op98Item[];
  console.log(`✓ ${items.length} ítems en ${Date.now() - t0}ms.`);

  const pool = new pg.Pool({
    connectionString: process.env.SUPABASE_DB_URL!.trim(),
    max: 3,
    ssl: { rejectUnauthorized: false },
  });

  // SKUs actuales de Neura
  const { rows: existingRows } = await pool.query(
    `SELECT sku FROM neura.productos WHERE empresa_id = $1::uuid`,
    [EMPRESA_NEURA]
  );
  const existing = new Set<string>(existingRows.map((r: { sku: string }) => r.sku));
  console.log(`  ${existing.size} SKUs en neura.productos.`);

  const toUpdate: { sku: string; precio: number; costo: number; stock: number; publicado: boolean }[] = [];
  const toInsert: { sku: string; precio: number; costo: number; stock: number; publicado: boolean }[] = [];
  let skippedNoPrice = 0;

  for (const it of items) {
    const sku = String(it.sku);
    const costo = num(it.pre) ?? 0;
    const prm = num(it.precopromo) ?? 0;
    const precio = precioVentaFastrax(Number(it.promo) === 1 && prm > 0 ? prm : costo);
    const stock = num(it.sal) ?? 0;
    const activoFx = String(it.atv) === "1";
    if (costo <= 0) { skippedNoPrice++; continue; }
    // Regla: solo publicamos en el Market lo que tiene stock > 0 (y está activo en Fastrax).
    // Si entra stock a un producto que estaba despublicado, el sync lo re-publica solo.
    // Si se agota, lo despublicamos en la próxima corrida.
    const row = { sku, precio, costo, stock, publicado: activoFx && stock > 0 };
    if (existing.has(sku)) toUpdate.push(row);
    else toInsert.push(row);
  }

  console.log(`  update=${toUpdate.length}  insert=${toInsert.length}  sin_precio=${skippedNoPrice}`);

  if (dry) {
    console.log("\n[DRY] Muestra update:", toUpdate.slice(0, 3));
    console.log("[DRY] Muestra insert:", toInsert.slice(0, 3));
    await pool.end();
    return;
  }

  await pool.query("BEGIN");
  try {
    // UPDATE masivo — usando unnest para 1 statement con todos los rows
    if (toUpdate.length > 0) {
      const skus = toUpdate.map(r => r.sku);
      const precios = toUpdate.map(r => r.precio);
      const costos = toUpdate.map(r => r.costo);
      const stocks = toUpdate.map(r => r.stock);
      const publicados = toUpdate.map(r => r.publicado);
      await pool.query(
        `UPDATE neura.productos AS p
            SET precio_venta  = u.precio,
                costo_promedio = u.costo,
                stock_actual  = u.stock,
                publicado_web = (u.publicado AND p.activo),
                updated_at    = now()
           FROM (
             SELECT UNNEST($1::text[])     AS sku,
                    UNNEST($2::numeric[])  AS precio,
                    UNNEST($3::numeric[])  AS costo,
                    UNNEST($4::numeric[])  AS stock,
                    UNNEST($5::boolean[])  AS publicado
           ) AS u
          WHERE p.empresa_id = $6::uuid AND p.sku = u.sku`,
        [skus, precios, costos, stocks, publicados, EMPRESA_NEURA]
      );
    }

    let inserted = 0;
    if (insertMissing && toInsert.length > 0) {
      for (const r of toInsert) {
        await pool.query(
          `INSERT INTO neura.productos (
             empresa_id, sku, nombre, costo_promedio, precio_venta, stock_actual,
             activo, publicado_web, destacado, unidad_medida, metodo_valuacion, galeria, apto_delivery_rapido
           ) VALUES ($1::uuid, $2, $3, $4, $5, $6, true, $7, false, 'UN', 'CPP', '[]'::jsonb, false)
           ON CONFLICT (empresa_id, sku) DO NOTHING`,
          [EMPRESA_NEURA, r.sku, `Producto ${r.sku}`, r.costo, r.precio, r.stock, r.publicado]
        );
        inserted++;
      }
    }

    // Cleanup: cualquier producto Fastrax (sku en op 98) que tenga publicado_web=true
    // pero stock_actual=0 → despublicar. Cubre los casos donde op 98 no devolvió el SKU
    // en una corrida (sin_precio, etc.) o quedó un estado viejo.
    const allSkus = items.map(i => String(i.sku));
    const cleanupRes = await pool.query(
      `UPDATE neura.productos
          SET publicado_web = false, updated_at = now()
        WHERE empresa_id = $1::uuid
          AND publicado_web
          AND (stock_actual = 0 OR stock_actual IS NULL)
          AND sku = ANY($2::text[])
        RETURNING sku`,
      [EMPRESA_NEURA, allSkus]
    );

    await pool.query("COMMIT");
    console.log(`\n✓ Sync stock/precio OK:`);
    console.log(`   actualizados : ${toUpdate.length}`);
    console.log(`   insertados   : ${inserted}${insertMissing ? "" : " (--insert-missing no activo)"}`);
    console.log(`   sin_precio   : ${skippedNoPrice}`);
    console.log(`   despublicados por stock=0: ${cleanupRes.rowCount}`);
  } catch (e) {
    await pool.query("ROLLBACK");
    throw e;
  } finally {
    await pool.end();
  }
}

main().catch(e => { console.error(e); process.exit(1); });
