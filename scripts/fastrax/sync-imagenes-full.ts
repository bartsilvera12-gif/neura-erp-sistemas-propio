/**
 * Sync completo de imágenes Fastrax → Supabase Storage.
 *   - Si el producto no tiene portada, intenta img=1.
 *   - Para cada producto, trae img=2, 3, 4, ... hasta que Fastrax devuelva vacío
 *     (máx IMG_MAX = 10 por seguridad).
 *   - Portada: path = {empresa_id}/{producto_id}/principal.{ext}  → foto_portada_path + imagen_path
 *   - Extras : path = {empresa_id}/{producto_id}/g{N}.{ext}       → galeria jsonb [{path, url, orden}]
 *
 * Flags:
 *   --dry        : no sube ni escribe
 *   --confirm    : ejecuta
 *   --limit=N    : procesa solo los primeros N productos (para test)
 *   --concurrency=N : requests en paralelo (default 8)
 *   --skip-portada : no re-intenta portadas; solo baja galería
 *   --only-portada : solo baja portadas faltantes; no toca galería
 *   --img-max=N  : máximo de imágenes a probar por producto (default 10)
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
    skipPortada: a.includes("--skip-portada"),
    onlyPortada: a.includes("--only-portada"),
    sinGaleria: a.includes("--sin-galeria"),
    limit: Number((a.find(x => x.startsWith("--limit=")) ?? "--limit=0").split("=")[1]) || 0,
    concurrency: Number((a.find(x => x.startsWith("--concurrency=")) ?? "--concurrency=8").split("=")[1]) || 8,
    imgMax: Number((a.find(x => x.startsWith("--img-max=")) ?? "--img-max=10").split("=")[1]) || 10,
  };
}

function detectMime(bytes: Uint8Array): { mime: string; ext: string } {
  if (bytes.length < 4) return { mime: "application/octet-stream", ext: "bin" };
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return { mime: "image/jpeg", ext: "jpg" };
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return { mime: "image/png", ext: "png" };
  if (bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) return { mime: "image/webp", ext: "webp" };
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

type Producto = { id: string; sku: string; foto_portada_path: string | null; galeria: unknown };

async function main() {
  const { dry, confirm, skipPortada, onlyPortada, sinGaleria, limit, concurrency, imgMax } = parseArgs();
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

  console.log("→ Leyendo productos activos...");
  const filtroSinGal = sinGaleria ? "AND jsonb_array_length(COALESCE(galeria,'[]'::jsonb)) = 0" : "";
  const { rows } = await pg_pool.query<Producto>(
    `SELECT id, sku, foto_portada_path, galeria
       FROM neura.productos
      WHERE empresa_id = $1::uuid AND activo = true AND publicado_web = true
      ${filtroSinGal}
      ORDER BY sku`,
    [EMPRESA_NEURA]
  );
  const list = (limit > 0 ? rows.slice(0, limit) : rows);
  console.log(`  ${list.length} productos.`);

  if (dry) {
    console.log("[DRY] primeros 3:", list.slice(0, 3));
    await pg_pool.end();
    return;
  }

  // Obtener storage URL pública base para armar los links (bucket público)
  const publicBase = `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/${BUCKET}`;

  let portadasAdded = 0, galeriaAdded = 0, sinImagenes = 0, failed = 0;
  const started = Date.now();

  await pool(list, concurrency, async (p, idx) => {
    try {
      let currentPortada = p.foto_portada_path;
      const galeriaExistente = (Array.isArray(p.galeria) ? p.galeria : []) as Array<{ path: string; url: string; orden: number }>;
      const newGaleria: Array<{ path: string; url: string; orden: number }> = [];

      // 1) Portada (img=1)
      if (!currentPortada && !skipPortada) {
        const bytes = await fx.imageBinary(p.sku, 1);
        if (bytes && bytes.byteLength >= 500) {
          const { mime, ext } = detectMime(bytes);
          const path = `${EMPRESA_NEURA}/${p.id}/principal.${ext}`;
          const { error } = await sb.storage.from(BUCKET).upload(path, bytes, { contentType: mime, upsert: true });
          if (!error) {
            currentPortada = path;
            await pg_pool.query(
              `UPDATE neura.productos SET imagen_path = $1, foto_portada_path = $1, updated_at = now() WHERE id = $2::uuid`,
              [path, p.id]
            );
            portadasAdded++;
          } else {
            console.warn(`  ! portada SKU ${p.sku}: ${error.message}`);
          }
        }
      }

      // 2) Galería (img=2..imgMax) — solo si no estamos en modo onlyPortada
      if (!onlyPortada) {
        for (let n = 2; n <= imgMax; n++) {
          const bytes = await fx.imageBinary(p.sku, n);
          if (!bytes || bytes.byteLength < 500) break; // primera vacía → no hay más
          const { mime, ext } = detectMime(bytes);
          const path = `${EMPRESA_NEURA}/${p.id}/g${n}.${ext}`;
          const { error } = await sb.storage.from(BUCKET).upload(path, bytes, { contentType: mime, upsert: true });
          if (error) { console.warn(`  ! gal SKU ${p.sku} n=${n}: ${error.message}`); break; }
          newGaleria.push({ path, url: `${publicBase}/${path}`, orden: n });
        }

        if (newGaleria.length > 0) {
          // Reemplaza la galería completa con lo que acabamos de armar
          await pg_pool.query(
            `UPDATE neura.productos SET galeria = $1::jsonb, updated_at = now() WHERE id = $2::uuid`,
            [JSON.stringify(newGaleria), p.id]
          );
          galeriaAdded += newGaleria.length;
        }
      }

      if (!currentPortada && newGaleria.length === 0) sinImagenes++;
    } catch (e) {
      failed++;
      console.warn(`  ! SKU ${p.sku}:`, (e as Error).message);
    }

    if ((idx + 1) % 100 === 0) {
      const sec = Math.round((Date.now() - started) / 1000);
      const rate = (idx + 1) / Math.max(1, sec);
      const eta = Math.round((list.length - idx - 1) / rate);
      console.log(`  ${idx + 1}/${list.length} · portadas=${portadasAdded} galeria=${galeriaAdded} · ${rate.toFixed(1)} prod/s · ETA ~${Math.round(eta / 60)}m`);
    }
  });

  await pg_pool.end();
  console.log(`\n✓ Fin. portadas_agregadas=${portadasAdded} imagenes_galeria=${galeriaAdded} sin_imagenes=${sinImagenes} failed=${failed}`);
}

main().catch(e => { console.error(e); process.exit(1); });
