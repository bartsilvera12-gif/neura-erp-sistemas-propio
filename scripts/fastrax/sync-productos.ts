/**
 * Sync de productos Fastrax → neura.productos (empresa Neura).
 * UPSERT por SKU: nombre, precio, costo, stock, marca, descripción, dimensiones,
 * categoría (resuelta via categorias_productos.codigo='fx:<sku>'), publicado_web=true.
 * Los productos existentes que NO vengan en Fastrax se marcan activo=false, publicado_web=false
 * (soft-delete, conserva historial).
 *
 * Flags:
 *   --dry      : no escribe nada; muestra resumen
 *   --confirm  : ejecuta cambios
 *   --limit=N  : sólo procesa las primeras N páginas de op 4 (debug)
 *   --page-size=N : tam de op 4 (default 200)
 *   --detail-batch=N : SKUs por llamada op 2 (default 100)
 */
import { config } from "dotenv";
import pg from "pg";
import { join } from "path";
import { makeFastraxClient, type FastraxResponse } from "../../src/lib/fastrax/client";
import { precioVentaFastrax } from "../../src/lib/fastrax/precio";
config({ path: join(process.cwd(), ".env.local"), quiet: true });

const EMPRESA_NEURA = "9fd29108-4b0f-4faf-9eee-c509f6227d47";

type Op4Product = { sku: string | number; sta: number; sal: string | number };
type Op2Detail = {
  sku: string | number;
  sta: number;
  sal?: string | number;
  blo?: number;
  nom?: string;
  img?: number;
  pre?: string | number;   // precio venta
  prm?: string | number;   // precio promocional
  des?: string;            // descripción larga
  bre?: string;            // descripción breve
  ufa?: string;            // url fabricante
  uvi?: string;            // url video
  car?: string;            // características
  alt?: string | number;
  lgr?: string | number;
  pfd?: string | number;
  pes?: string | number;
  cat?: string | number;   // id categoría Fastrax
  caw?: string;            // categoría web
  mar?: string | number;   // id marca Fastrax
};

function parseArgs() {
  const args = process.argv.slice(2);
  return {
    dry: args.includes("--dry"),
    confirm: args.includes("--confirm"),
    limit: Number((args.find(a => a.startsWith("--limit=")) ?? "--limit=0").split("=")[1]) || 0,
    pageSize: Number((args.find(a => a.startsWith("--page-size=")) ?? "--page-size=200").split("=")[1]) || 200,
    detailBatch: Number((args.find(a => a.startsWith("--detail-batch=")) ?? "--detail-batch=100").split("=")[1]) || 100,
  };
}

function num(v: unknown): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

// Fastrax devuelve nom/des/bre con urlencode (+ para espacio, %XX para resto).
function decode(v: unknown): string {
  if (v === null || v === undefined) return "";
  const raw = String(v);
  try {
    return decodeURIComponent(raw.replace(/\+/g, " "));
  } catch {
    return raw;
  }
}

async function main() {
  const { dry, confirm, limit, pageSize, detailBatch } = parseArgs();
  if (!dry && !confirm) {
    console.error("Pasá --dry o --confirm.");
    process.exit(2);
  }

  const fx = makeFastraxClient({
    url: process.env.FASTRAX_URL ?? "https://sisfxapi.fastrax.com.py:60253/MarketPlace/production.php",
  });

  // Marcas (op 92) → mapa id→nombre
  console.log("→ Trayendo marcas (op 92)...");
  const brResp = await fx.brands();
  if (!fx.ok(brResp)) throw new Error("op 92 falló: " + JSON.stringify(fx.header(brResp)));
  const marcaMap = new Map<string, string>();
  for (const b of brResp.slice(1) as Array<{ sku: string; nom: string }>) {
    marcaMap.set(String(b.sku), String(b.nom).trim());
  }
  console.log(`  ${marcaMap.size} marcas.`);

  const pool = new pg.Pool({
    connectionString: process.env.SUPABASE_DB_URL!.trim(),
    max: 3,
    ssl: { rejectUnauthorized: false },
  });

  // Mapa categoría Fastrax (código 'fx:<sku>') → uuid en categorias_productos
  console.log("→ Leyendo mapa de categorías de la BD...");
  const { rows: catRows } = await pool.query(
    `SELECT id, codigo FROM neura.categorias_productos WHERE empresa_id = $1 AND codigo LIKE 'fx:%'`,
    [EMPRESA_NEURA]
  );
  const catMap = new Map<string, string>(); // fxSku → uuid
  for (const r of catRows) catMap.set(String(r.codigo).slice(3), r.id);
  console.log(`  ${catMap.size} categorías mapeadas.`);

  // Página 1 para saber cuántas páginas hay
  console.log(`→ Trayendo productos (op 4, tam=${pageSize})...`);
  const firstPage = await fx.productsPaged({ tam: pageSize, pag: 1, blo: "N" });
  if (!fx.ok(firstPage)) throw new Error("op 4 falló: " + JSON.stringify(fx.header(firstPage)));
  const pageInfo = firstPage[1] as { pgs: number; pag: string | number };
  const totalPages = Number(pageInfo.pgs);
  console.log(`  ${totalPages} páginas totales.`);

  const maxPages = limit > 0 ? Math.min(limit, totalPages) : totalPages;
  const allSkus: string[] = [];
  const addFromPage = (resp: FastraxResponse) => {
    const rows = resp.slice(2) as Op4Product[];
    for (const r of rows) if (r.sku !== undefined && r.sku !== null) allSkus.push(String(r.sku));
  };
  addFromPage(firstPage);

  for (let p = 2; p <= maxPages; p++) {
    const r = await fx.productsPaged({ tam: pageSize, pag: p, blo: "N" });
    if (!fx.ok(r)) {
      console.warn(`  ! página ${p} falló: ${JSON.stringify(fx.header(r))}`);
      continue;
    }
    addFromPage(r);
    if (p % 5 === 0 || p === maxPages) console.log(`  página ${p}/${maxPages} — total SKUs: ${allSkus.length}`);
  }
  console.log(`✓ ${allSkus.length} SKUs recolectados.`);

  // Op 2: detalles en lotes
  console.log(`→ Trayendo detalles (op 2) en lotes de ${detailBatch}...`);
  const details = new Map<string, Op2Detail>();
  for (let i = 0; i < allSkus.length; i += detailBatch) {
    const batch = allSkus.slice(i, i + detailBatch);
    const resp = await fx.productDetails(batch.join(","));
    if (!fx.ok(resp)) {
      console.warn(`  ! lote ${i} falló: ${JSON.stringify(fx.header(resp))}`);
      continue;
    }
    for (const d of resp.slice(1) as Op2Detail[]) {
      if (d.sku !== undefined && d.sku !== null) details.set(String(d.sku), d);
    }
    if ((i / detailBatch) % 5 === 0) console.log(`  ${Math.min(i + detailBatch, allSkus.length)}/${allSkus.length}`);
  }
  console.log(`✓ ${details.size} detalles recibidos.`);

  if (dry) {
    const sample = Array.from(details.values()).slice(0, 2);
    console.log("\n[DRY] Muestra de 2 detalles:");
    for (const d of sample) console.log(JSON.stringify(d, null, 2));
    console.log(`\nResumen: upsert ~${details.size} productos. Marcas: ${marcaMap.size}. Cats: ${catMap.size}.`);
    await pool.end();
    return;
  }

  // Upsert por SKU
  console.log("→ UPSERT en neura.productos...");
  let ins = 0, upd = 0, skipped = 0;
  const seenSkus = new Set<string>();

  await pool.query("BEGIN");
  try {
    for (const [sku, d] of details) {
      if (d.sta === 9) { skipped++; continue; } // no existe en Fastrax
      seenSkus.add(sku);
      const nombre = decode(d.nom).trim().slice(0, 300) || `Producto ${sku}`;
      // pre: precio mayorista Fastrax en Gs → va a costo_promedio. precio_venta = pre (o prm) + 20% de margen.
      const costoGs = num(d.pre) ?? 0;
      const precioGs = precioVentaFastrax(num(d.prm) && num(d.prm)! > 0 ? num(d.prm)! : costoGs);
      const stock = num(d.sal) ?? 0;
      const marca = d.mar !== undefined ? marcaMap.get(String(d.mar)) ?? null : null;
      // IMPORTANTE: usamos `caw` (categoría WEB de Fastrax), NO `cat` (categoría de
      // sistema). El campo `cat` viene mal categorizado en origen (ej: impresoras en
      // "Amoladora"). `caw` es "padre,sub" — tomamos el ÚLTIMO = más específica.
      const cawRaw = String((d as unknown as { caw?: string }).caw ?? "");
      const cawParts = cawRaw.split(",").map(s => s.trim()).filter(Boolean);
      const cawId = cawParts[cawParts.length - 1];
      const categoriaUuid = cawId ? catMap.get(cawId) ?? null : null;
      const desDecoded = decode(d.des);
      const breDecoded = decode(d.bre);
      const descripcionWeb = (desDecoded || breDecoded).slice(0, 20000) || null;

      const result = await pool.query(
        `INSERT INTO neura.productos (
            empresa_id, sku, nombre, costo_promedio, precio_venta, stock_actual,
            activo, publicado_web, destacado, marca, categoria_principal_id,
            descripcion_web, unidad_medida, metodo_valuacion, galeria, apto_delivery_rapido
         ) VALUES (
            $1::uuid, $2, $3, $4, $5, $6,
            true, true, false, $7, $8::uuid,
            $9, 'UN', 'CPP', '[]'::jsonb, false
         )
         ON CONFLICT (empresa_id, sku) DO UPDATE SET
            nombre                 = EXCLUDED.nombre,
            costo_promedio         = EXCLUDED.costo_promedio,
            precio_venta           = EXCLUDED.precio_venta,
            stock_actual           = EXCLUDED.stock_actual,
            activo                 = true,
            publicado_web          = true,
            marca                  = EXCLUDED.marca,
            categoria_principal_id = EXCLUDED.categoria_principal_id,
            descripcion_web        = EXCLUDED.descripcion_web,
            updated_at             = now()
         RETURNING (xmax = 0) AS inserted`,
        [EMPRESA_NEURA, sku, nombre, costoGs, precioGs, stock, marca, categoriaUuid, descripcionWeb]
      );
      if (result.rows[0]?.inserted) ins++; else upd++;
    }

    // Soft-delete: productos existentes que ya no están en Fastrax
    const { rowCount: softDeleted } = await pool.query(
      `UPDATE neura.productos
          SET activo = false, publicado_web = false, updated_at = now()
        WHERE empresa_id = $1::uuid
          AND sku <> ALL($2::text[])
          AND (activo = true OR publicado_web = true)`,
      [EMPRESA_NEURA, Array.from(seenSkus)]
    );

    await pool.query("COMMIT");
    console.log(`\n✓ Sync productos OK:`);
    console.log(`   insertados     : ${ins}`);
    console.log(`   actualizados   : ${upd}`);
    console.log(`   omitidos (sta=9): ${skipped}`);
    console.log(`   soft-deleted   : ${softDeleted}`);
  } catch (e) {
    await pool.query("ROLLBACK");
    throw e;
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error("Error:", e);
  process.exit(1);
});
