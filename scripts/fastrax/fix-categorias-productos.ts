/**
 * Reasigna categoria_principal_id de los productos Neura usando `caw` (categoría web
 * de Fastrax), en vez de `cat` (categoría de sistema) que viene mal categorizada en origen.
 *
 * - Trae op 2 (detalle) en lotes.
 * - caw = "padre,sub" o solo "padre". Tomamos el ÚLTIMO valor = categoría más específica.
 * - Resuelve a UUID via categorias_productos.codigo = 'fx:<caw>'.
 * - UPDATE neura.productos.categoria_principal_id.
 *
 * Flags:
 *   --dry     : solo reporte
 *   --confirm : aplica
 */
import { config } from "dotenv";
import pg from "pg";
import { join } from "path";
import { makeFastraxClient } from "../../src/lib/fastrax/client";
config({ path: join(process.cwd(), ".env.local"), quiet: true });

const EMPRESA_NEURA = "9fd29108-4b0f-4faf-9eee-c509f6227d47";

async function main() {
  const dry = process.argv.includes("--dry");
  const confirm = process.argv.includes("--confirm");
  if (!dry && !confirm) { console.error("Pasá --dry o --confirm"); process.exit(2); }

  const fx = makeFastraxClient({ url: process.env.FASTRAX_URL! });
  const pool = new pg.Pool({ connectionString: process.env.SUPABASE_DB_URL!.trim(), max: 3, ssl: { rejectUnauthorized: false } });

  // Mapa categoría Fastrax (fx:<sku>) → uuid
  const { rows: catRows } = await pool.query(
    `SELECT id, codigo FROM neura.categorias_productos WHERE empresa_id = $1 AND codigo LIKE 'fx:%'`,
    [EMPRESA_NEURA]
  );
  const catMap = new Map<string, string>();
  for (const r of catRows) catMap.set(String(r.codigo).slice(3), r.id);
  console.log(`✓ ${catMap.size} categorías mapeadas.`);

  // Lista de SKUs activos
  const { rows: prodRows } = await pool.query(
    `SELECT id, sku FROM neura.productos WHERE empresa_id = $1 AND activo AND publicado_web ORDER BY sku`,
    [EMPRESA_NEURA]
  );
  console.log(`✓ ${prodRows.length} productos activos.`);

  const skusAll = prodRows.map((r: { sku: string }) => r.sku);
  const BATCH = 100;

  // Detalles → caw por SKU
  const detalles = new Map<string, string>(); // sku → caw raw
  console.log("→ Trayendo op 2 en lotes de 100...");
  for (let i = 0; i < skusAll.length; i += BATCH) {
    const batch = skusAll.slice(i, i + BATCH);
    const resp = await fx.productDetails(batch.join(","));
    if (!fx.ok(resp)) { console.warn(`  lote ${i} falló`); continue; }
    for (const d of resp.slice(1) as Array<{ sku: string | number; caw?: string }>) {
      detalles.set(String(d.sku), String(d.caw ?? ""));
    }
    if ((i / BATCH) % 5 === 0) console.log(`  ${Math.min(i + BATCH, skusAll.length)}/${skusAll.length}`);
  }
  console.log(`✓ ${detalles.size} detalles recibidos.`);

  // Armar updates
  const updates: { id: string; sku: string; catUuid: string; cawRaw: string; cawId: string }[] = [];
  let sinCaw = 0, cawNoMapeado = 0;
  for (const p of prodRows) {
    const caw = detalles.get(p.sku);
    if (!caw) { sinCaw++; continue; }
    // Último valor = más específico
    const parts = caw.split(",").map(s => s.trim()).filter(Boolean);
    if (parts.length === 0) { sinCaw++; continue; }
    const cawId = parts[parts.length - 1];
    const uuid = catMap.get(cawId);
    if (!uuid) { cawNoMapeado++; continue; }
    updates.push({ id: p.id, sku: p.sku, catUuid: uuid, cawRaw: caw, cawId });
  }

  console.log(`\nResumen: ${updates.length} productos a actualizar · ${sinCaw} sin caw · ${cawNoMapeado} caw no mapeado.`);

  if (dry) {
    console.log("[DRY] Muestra 3:");
    for (const u of updates.slice(0, 3)) console.log(u);
    await pool.end();
    return;
  }

  // UPDATE masivo con UNNEST
  const ids = updates.map(u => u.id);
  const uuids = updates.map(u => u.catUuid);
  await pool.query(
    `UPDATE neura.productos AS p
        SET categoria_principal_id = u.uuid::uuid,
            updated_at = now()
       FROM (
         SELECT UNNEST($1::uuid[]) AS id, UNNEST($2::uuid[]) AS uuid
       ) AS u
      WHERE p.id = u.id AND p.empresa_id = $3::uuid`,
    [ids, uuids, EMPRESA_NEURA]
  );

  console.log(`✓ ${updates.length} productos re-categorizados.`);
  await pool.end();
}

main().catch(e => { console.error(e); process.exit(1); });
