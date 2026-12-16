/**
 * Sync de categorías: borra las 93 de la empresa Neura y trae las 217 de Fastrax (op 91).
 * Dos pasadas:
 *   1) INSERT sin parent_id, guardando mapa fastrax_sku → uuid_nuevo
 *   2) UPDATE parent_id usando el mapa
 *
 * La FK productos.categoria_principal_id → categorias_productos es ON DELETE SET NULL,
 * así que no explota al borrar. El script de productos la vuelve a setear después.
 *
 * Flags:
 *   --dry      : muestra plan sin tocar BD
 *   --confirm  : requerido para ejecutar cambios
 */
import { config } from "dotenv";
import pg from "pg";
import { join } from "path";
import { makeFastraxClient } from "../../src/lib/fastrax/client";
config({ path: join(process.cwd(), ".env.local"), quiet: true });

const EMPRESA_NEURA = "9fd29108-4b0f-4faf-9eee-c509f6227d47";

type FastraxCat = { sku: string; nom: string; no2?: string; ord: number; par: string; met: string };

function slug(nombre: string) {
  return nombre
    .normalize("NFD").replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80) || "categoria";
}

async function main() {
  const dry = process.argv.includes("--dry");
  const confirm = process.argv.includes("--confirm");
  if (!dry && !confirm) {
    console.error("Pasá --dry (plan) o --confirm (ejecutar). Nada se tocó.");
    process.exit(2);
  }

  const fx = makeFastraxClient({
    url: process.env.FASTRAX_URL ?? "https://sisfxapi.fastrax.com.py:60253/MarketPlace/production.php",
  });

  console.log("→ Pidiendo categorías a Fastrax (op 91)...");
  const resp = await fx.categories();
  if (!fx.ok(resp)) {
    throw new Error(`Fastrax error: ${JSON.stringify(fx.header(resp))}`);
  }
  const cats = resp.slice(1) as FastraxCat[];
  console.log(`✓ ${cats.length} categorías recibidas.`);

  const pool = new pg.Pool({
    connectionString: process.env.SUPABASE_DB_URL!.trim(),
    max: 2,
    ssl: { rejectUnauthorized: false },
  });

  try {
    const { rows: before } = await pool.query(
      `SELECT count(*)::int AS n FROM neura.categorias_productos WHERE empresa_id = $1`,
      [EMPRESA_NEURA]
    );
    console.log(`Estado inicial: ${before[0].n} categorías de Neura en BD.`);

    if (dry) {
      console.log("\n[DRY] Plan:");
      console.log(`  DELETE ${before[0].n} categorías de Neura.`);
      console.log(`  INSERT ${cats.length} desde Fastrax.`);
      console.log(`  UPDATE parent_id para las que tienen par != 0.`);
      const topLevel = cats.filter(c => c.par === "0").length;
      console.log(`  (top-level: ${topLevel}, con padre: ${cats.length - topLevel})`);
      return;
    }

    await pool.query("BEGIN");

    // 1) Borrar categorías existentes de Neura
    const del = await pool.query(
      `DELETE FROM neura.categorias_productos WHERE empresa_id = $1`,
      [EMPRESA_NEURA]
    );
    console.log(`✓ Borradas ${del.rowCount} categorías.`);

    // 2) Insertar todas sin parent_id (primera pasada)
    const map = new Map<string, string>(); // fastrax_sku → uuid_nuevo
    const usedSlugs = new Set<string>();
    const usedNombres = new Set<string>(); // lower(trim) — matchea el unique index
    for (const c of cats) {
      let nombre = String(c.nom).trim().slice(0, 120);
      // Unique index (empresa_id, lower(trim(nombre))) — desambiguar duplicados con el SKU Fastrax
      const key = nombre.toLowerCase();
      if (usedNombres.has(key)) {
        nombre = `${nombre} (fx-${c.sku})`;
      }
      usedNombres.add(nombre.toLowerCase());
      let s = slug(nombre);
      let n = 1;
      while (usedSlugs.has(s)) s = `${slug(nombre)}-${++n}`;
      usedSlugs.add(s);
      const codigo = `fx:${c.sku}`;
      const esTop = c.par === "0";
      const ins = await pool.query(
        `INSERT INTO neura.categorias_productos
           (empresa_id, nombre, codigo, parent_id, activo, slug_web, orden_web, en_web, en_inicio, foto_pos)
         VALUES ($1::uuid, $2, $3, NULL, true, $4, $5, true, $6, 'center center')
         RETURNING id`,
        [EMPRESA_NEURA, nombre, codigo, s, Number(c.ord) || 0, esTop]
      );
      map.set(c.sku, ins.rows[0].id);
    }
    console.log(`✓ Insertadas ${map.size} categorías (sin parent_id).`);

    // 3) Resolver parent_id (segunda pasada)
    let parentsSet = 0, parentsMissing = 0;
    for (const c of cats) {
      if (c.par === "0") continue;
      const parentUuid = map.get(c.par);
      const myUuid = map.get(c.sku);
      if (!parentUuid || !myUuid) { parentsMissing++; continue; }
      await pool.query(
        `UPDATE neura.categorias_productos SET parent_id = $1::uuid WHERE id = $2::uuid`,
        [parentUuid, myUuid]
      );
      parentsSet++;
    }
    console.log(`✓ parent_id seteado en ${parentsSet} filas. Padres huérfanos: ${parentsMissing}.`);

    await pool.query("COMMIT");
    console.log("\n✓ Sync de categorías OK.");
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
