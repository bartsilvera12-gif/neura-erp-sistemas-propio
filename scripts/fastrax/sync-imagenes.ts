/**
 * Sync de imágenes de portada Fastrax → Supabase Storage.
 * Bucket: productos-imagenes. Path: {empresa_id}/{producto_id}/principal.jpg
 * Trae imagen #1 (op 94) de cada producto activo de Neura y actualiza
 * neura.productos con imagen_path, imagen_url, foto_portada_path, foto_portada_url.
 *
 * Flags:
 *   --dry        : no sube ni escribe
 *   --confirm    : ejecuta
 *   --limit=N    : solo los primeros N productos (para probar)
 *   --concurrency=N : requests en paralelo (default 10)
 *   --resume     : salta productos que ya tienen foto_portada_path
 */
import { config } from "dotenv";
import pg from "pg";
import { createClient } from "@supabase/supabase-js";
import { join } from "path";
import { makeFastraxClient } from "../../src/lib/fastrax/client";
config({ path: join(process.cwd(), ".env.local"), quiet: true });

const EMPRESA_NEURA = "9fd29108-4b0f-4faf-9eee-c509f6227d47";
const BUCKET = "productos-imagenes";

function parseArgs() {
  const a = process.argv.slice(2);
  return {
    dry: a.includes("--dry"),
    confirm: a.includes("--confirm"),
    resume: a.includes("--resume"),
    limit: Number((a.find(x => x.startsWith("--limit=")) ?? "--limit=0").split("=")[1]) || 0,
    concurrency: Number((a.find(x => x.startsWith("--concurrency=")) ?? "--concurrency=10").split("=")[1]) || 10,
  };
}

function detectMime(bytes: Uint8Array): { mime: string; ext: string } {
  if (bytes.length < 4) return { mime: "application/octet-stream", ext: "bin" };
  const b0 = bytes[0], b1 = bytes[1], b2 = bytes[2], b3 = bytes[3];
  if (b0 === 0xff && b1 === 0xd8) return { mime: "image/jpeg", ext: "jpg" };
  if (b0 === 0x89 && b1 === 0x50 && b2 === 0x4e && b3 === 0x47) return { mime: "image/png", ext: "png" };
  if (b0 === 0x52 && b1 === 0x49 && b2 === 0x46 && b3 === 0x46) return { mime: "image/webp", ext: "webp" };
  return { mime: "image/jpeg", ext: "jpg" };
}

async function pool<T>(items: T[], n: number, worker: (t: T, idx: number) => Promise<void>) {
  let i = 0;
  const workers = Array.from({ length: n }, async () => {
    while (true) {
      const idx = i++;
      if (idx >= items.length) return;
      try { await worker(items[idx], idx); } catch (e) { console.warn(`  ! idx=${idx}:`, (e as Error).message); }
    }
  });
  await Promise.all(workers);
}

async function main() {
  const { dry, confirm, resume, limit, concurrency } = parseArgs();
  if (!dry && !confirm) { console.error("Pasá --dry o --confirm."); process.exit(2); }

  const fx = makeFastraxClient({
    url: process.env.FASTRAX_URL ?? "https://sisfxapi.fastrax.com.py:60253/MarketPlace/production.php",
  });

  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, {
    auth: { persistSession: false },
  });

  const pg_pool = new pg.Pool({
    connectionString: process.env.SUPABASE_DB_URL!.trim(),
    max: 4,
    ssl: { rejectUnauthorized: false },
  });

  console.log("→ Leyendo productos activos de Neura...");
  const sql = resume
    ? `SELECT id, sku FROM neura.productos
        WHERE empresa_id = $1::uuid AND activo = true AND publicado_web = true
          AND (foto_portada_path IS NULL OR foto_portada_path = '')
        ORDER BY sku`
    : `SELECT id, sku FROM neura.productos
        WHERE empresa_id = $1::uuid AND activo = true AND publicado_web = true
        ORDER BY sku`;
  const { rows: productos } = await pg_pool.query(sql, [EMPRESA_NEURA]);
  const list = limit > 0 ? productos.slice(0, limit) : productos;
  console.log(`  ${list.length} productos a procesar (resume=${resume}, limit=${limit || "sin"}).`);

  if (dry) {
    console.log("[DRY] primeros 3:", list.slice(0, 3));
    await pg_pool.end();
    return;
  }

  let uploaded = 0, skippedEmpty = 0, failed = 0;
  const started = Date.now();

  await pool(list, concurrency, async (p, idx) => {
    const bytes = await fx.imageBinary(p.sku, 1);
    if (!bytes || bytes.byteLength < 500) { skippedEmpty++; return; }
    const { mime, ext } = detectMime(bytes);
    const path = `${EMPRESA_NEURA}/${p.id}/principal.${ext}`;

    const { error: upErr } = await sb.storage.from(BUCKET).upload(path, bytes, {
      contentType: mime,
      upsert: true,
    });
    if (upErr) { failed++; console.warn(`  ! upload SKU ${p.sku}: ${upErr.message}`); return; }

    await pg_pool.query(
      `UPDATE neura.productos
          SET imagen_path = $1, foto_portada_path = $1, updated_at = now()
        WHERE id = $2::uuid`,
      [path, p.id]
    );
    uploaded++;

    if (uploaded % 50 === 0) {
      const sec = Math.round((Date.now() - started) / 1000);
      const rate = uploaded / Math.max(1, sec);
      const eta = Math.round((list.length - idx - 1) / rate);
      console.log(`  ${uploaded} subidas · ${idx + 1}/${list.length} · ${rate.toFixed(1)}/s · ETA ~${Math.round(eta / 60)}m`);
    }
  });

  await pg_pool.end();
  console.log(`\n✓ Fin. uploaded=${uploaded} skipped_empty=${skippedEmpty} failed=${failed}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
