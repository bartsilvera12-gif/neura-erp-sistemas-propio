/**
 * Oculta del Market (en_web=false, en_inicio=false) las categorías que NO tienen
 * ningún producto activo+publicado, ni directo ni en sus descendientes.
 * Flags: --dry | --confirm
 */
import { config } from "dotenv";
import pg from "pg";
config({ path: ".env.local", quiet: true });

const EMPRESA_NEURA = "9fd29108-4b0f-4faf-9eee-c509f6227d47";

async function main() {
  const dry = process.argv.includes("--dry");
  const confirm = process.argv.includes("--confirm");
  if (!dry && !confirm) { console.error("Pasá --dry o --confirm"); process.exit(2); }

  const pool = new pg.Pool({ connectionString: process.env.SUPABASE_DB_URL!.trim(), ssl: { rejectUnauthorized: false } });

  // Query: para cada categoría, cuenta productos activos considerando todos los descendientes.
  const { rows } = await pool.query(`
    WITH RECURSIVE desc_cte AS (
      SELECT id, id AS root_id FROM neura.categorias_productos
       WHERE empresa_id = $1
      UNION ALL
      SELECT c.id, d.root_id
        FROM neura.categorias_productos c
        JOIN desc_cte d ON c.parent_id = d.id
       WHERE c.empresa_id = $1
    ),
    conteos AS (
      SELECT d.root_id AS cat_id, count(p.id)::int AS n
        FROM desc_cte d
        LEFT JOIN neura.productos p
          ON p.categoria_principal_id = d.id
         AND p.empresa_id = $1
         AND p.activo = true
         AND p.publicado_web = true
       GROUP BY d.root_id
    )
    SELECT c.id, c.nombre, c.parent_id, c.en_web, c.en_inicio, co.n
      FROM neura.categorias_productos c
      JOIN conteos co ON co.cat_id = c.id
     WHERE c.empresa_id = $1
       AND (c.en_web = true OR c.en_inicio = true)
       AND co.n = 0
     ORDER BY c.parent_id NULLS FIRST, c.nombre`, [EMPRESA_NEURA]);

  console.log(`Categorías a ocultar: ${rows.length}`);
  for (const r of rows.slice(0, 20)) {
    console.log(`  ${r.nombre.padEnd(35)} parent=${r.parent_id ? "sí" : "(top)"} productos=${r.n}`);
  }
  if (rows.length > 20) console.log(`  ... y ${rows.length - 20} más`);

  if (dry) { await pool.end(); return; }

  const ids = rows.map((r: { id: string }) => r.id);
  const res = await pool.query(
    `UPDATE neura.categorias_productos
        SET en_web = false, en_inicio = false, updated_at = now()
      WHERE id = ANY($1::uuid[]) AND empresa_id = $2::uuid`,
    [ids, EMPRESA_NEURA]
  );
  console.log(`✓ Ocultadas ${res.rowCount} categorías.`);
  await pool.end();
}

main().catch(e => { console.error(e); process.exit(1); });
