/**
 * Exporta a Excel los productos de Neura que no tienen foto de portada
 * (Fastrax no les entrega imagen). Incluye SKU, nombre, marca, categoría,
 * precio y stock — para enviar al proveedor.
 */
import { config } from "dotenv";
import pg from "pg";
import * as XLSX from "xlsx";
import { join } from "path";
config({ path: ".env.local", quiet: true });

const EMPRESA_NEURA = "9fd29108-4b0f-4faf-9eee-c509f6227d47";

async function main() {
  const outPath = process.argv[2] ?? "productos-sin-imagen.xlsx";

  const pool = new pg.Pool({ connectionString: process.env.SUPABASE_DB_URL!.trim(), ssl: { rejectUnauthorized: false } });

  const { rows } = await pool.query(`
    SELECT p.sku                              AS "SKU Fastrax",
           p.nombre                           AS "Nombre",
           COALESCE(p.marca, '')              AS "Marca",
           COALESCE(pr.nombre, c.nombre, '')  AS "Categoría padre",
           COALESCE(c.nombre, '')             AS "Categoría",
           p.precio_venta::numeric(14,0)      AS "Precio Gs",
           p.stock_actual::int                AS "Stock"
      FROM neura.productos p
      LEFT JOIN neura.categorias_productos c  ON c.id  = p.categoria_principal_id
      LEFT JOIN neura.categorias_productos pr ON pr.id = c.parent_id
     WHERE p.empresa_id = $1::uuid
       AND p.activo = true
       AND p.publicado_web = true
       AND (p.foto_portada_path IS NULL OR p.foto_portada_path = '')
     ORDER BY COALESCE(pr.nombre, c.nombre), p.marca, p.nombre`, [EMPRESA_NEURA]);

  await pool.end();
  console.log(`Productos sin imagen: ${rows.length}`);

  const ws = XLSX.utils.json_to_sheet(rows);
  // Anchos de columna aproximados
  ws["!cols"] = [
    { wch: 14 }, // SKU
    { wch: 60 }, // Nombre
    { wch: 18 }, // Marca
    { wch: 22 }, // Cat padre
    { wch: 28 }, // Cat
    { wch: 14 }, // Precio
    { wch: 8 },  // Stock
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Sin imagen");
  XLSX.writeFile(wb, outPath);
  console.log(`✓ Escrito: ${outPath}`);
}

main().catch(e => { console.error(e); process.exit(1); });
