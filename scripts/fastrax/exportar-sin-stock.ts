/**
 * Exporta a Excel los productos activos+publicados de Neura que tienen stock 0.
 */
import { config } from "dotenv";
import pg from "pg";
import * as XLSX from "xlsx";
config({ path: ".env.local", quiet: true });

const EMPRESA_NEURA = "9fd29108-4b0f-4faf-9eee-c509f6227d47";

async function main() {
  const outPath = process.argv[2] ?? "productos-sin-stock.xlsx";

  const pool = new pg.Pool({ connectionString: process.env.SUPABASE_DB_URL!.trim(), ssl: { rejectUnauthorized: false } });

  const { rows } = await pool.query(`
    SELECT p.sku                              AS "SKU Fastrax",
           p.nombre                           AS "Nombre",
           COALESCE(p.marca, '')              AS "Marca",
           COALESCE(pr.nombre, c.nombre, '')  AS "Categoría padre",
           COALESCE(c.nombre, '')             AS "Categoría",
           p.precio_venta::numeric(14,0)      AS "Precio Gs",
           COALESCE(p.stock_actual, 0)::int   AS "Stock"
      FROM neura.productos p
      LEFT JOIN neura.categorias_productos c  ON c.id  = p.categoria_principal_id
      LEFT JOIN neura.categorias_productos pr ON pr.id = c.parent_id
     WHERE p.empresa_id = $1::uuid
       AND p.activo = true
       AND p.publicado_web = true
       AND (p.stock_actual IS NULL OR p.stock_actual = 0)
     ORDER BY COALESCE(pr.nombre, c.nombre), p.marca, p.nombre`, [EMPRESA_NEURA]);

  await pool.end();
  console.log(`Productos sin stock: ${rows.length}`);

  const ws = XLSX.utils.json_to_sheet(rows);
  ws["!cols"] = [
    { wch: 14 }, { wch: 60 }, { wch: 18 }, { wch: 22 }, { wch: 28 }, { wch: 14 }, { wch: 8 },
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Sin stock");
  XLSX.writeFile(wb, outPath);
  console.log(`✓ Escrito: ${outPath}`);
}

main().catch(e => { console.error(e); process.exit(1); });
