/**
 * Asigna a cada categoría (padres e hijos) la foto de un producto representativo:
 * el primer producto activo+publicado con foto_portada_path, de esa categoría o
 * de alguna sub-categoría suya. Set imagen_web_url en categorias_productos.
 *
 * Flags: --dry | --confirm   (--only-vacias: solo las que no tienen foto)
 */
import { config } from "dotenv";
import pg from "pg";
config({ path: ".env.local", quiet: true });

const EMPRESA_NEURA = "9fd29108-4b0f-4faf-9eee-c509f6227d47";
const PUB_BASE = "https://api.neura.com.py/storage/v1/object/public/productos-imagenes";

async function main() {
  const dry = process.argv.includes("--dry");
  const confirm = process.argv.includes("--confirm");
  const onlyVacias = process.argv.includes("--only-vacias");
  if (!dry && !confirm) { console.error("Pasá --dry o --confirm"); process.exit(2); }

  const pool = new pg.Pool({ connectionString: process.env.SUPABASE_DB_URL!.trim(), ssl: { rejectUnauthorized: false } });

  // Para cada categoría, buscar la primera foto de un producto suyo o de sus hijos (recursivo).
  const q = `
    WITH RECURSIVE tree AS (
      SELECT id, id AS root_id FROM neura.categorias_productos
       WHERE empresa_id = $1 AND COALESCE(activo, true)
      UNION ALL
      SELECT c.id, t.root_id
        FROM neura.categorias_productos c
        JOIN tree t ON c.parent_id = t.id
       WHERE c.empresa_id = $1
    ),
    foto_por_cat AS (
      SELECT DISTINCT ON (t.root_id)
             t.root_id AS cat_id,
             p.foto_portada_path AS path
        FROM tree t
        JOIN neura.productos p
          ON p.categoria_principal_id = t.id
         AND p.empresa_id = $1
         AND p.activo = true
         AND p.publicado_web = true
         AND p.foto_portada_path IS NOT NULL
         AND p.foto_portada_path <> ''
       ORDER BY t.root_id, p.stock_actual DESC, p.sku
    )
    SELECT c.id, c.nombre, c.imagen_web_url, f.path
      FROM neura.categorias_productos c
      LEFT JOIN foto_por_cat f ON f.cat_id = c.id
     WHERE c.empresa_id = $1 AND COALESCE(c.activo, true)
       ${onlyVacias ? "AND (c.imagen_web_url IS NULL OR c.imagen_web_url = '')" : ""}
     ORDER BY c.parent_id NULLS FIRST, c.nombre`;
  const { rows } = await pool.query(q, [EMPRESA_NEURA]);

  const toUpdate = rows.filter((r: { path: string | null }) => r.path);
  const sinFoto = rows.length - toUpdate.length;
  console.log(`Categorías: ${rows.length} evaluadas · ${toUpdate.length} con foto disponible · ${sinFoto} sin productos con foto.`);

  if (dry) {
    console.log("\n[DRY] Muestra 10:");
    for (const r of toUpdate.slice(0, 10)) console.log(`  ${r.nombre.padEnd(30)} → ${r.path}`);
    await pool.end();
    return;
  }

  const ids = toUpdate.map((r: { id: string }) => r.id);
  const urls = toUpdate.map((r: { path: string }) => `${PUB_BASE}/${r.path}`);
  const paths = toUpdate.map((r: { path: string }) => r.path);
  await pool.query(
    `UPDATE neura.categorias_productos AS c
        SET imagen_web_url = u.url, imagen_path = u.path, updated_at = now()
       FROM (
         SELECT UNNEST($1::uuid[]) AS id, UNNEST($2::text[]) AS url, UNNEST($3::text[]) AS path
       ) AS u
      WHERE c.id = u.id AND c.empresa_id = $4::uuid`,
    [ids, urls, paths, EMPRESA_NEURA]
  );
  console.log(`✓ ${toUpdate.length} categorías con foto seteada.`);
  await pool.end();
}

main().catch(e => { console.error(e); process.exit(1); });
