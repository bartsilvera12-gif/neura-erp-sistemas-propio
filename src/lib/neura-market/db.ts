import "server-only";
import { Pool } from "pg";

/** Empresa dueña de Neura Market (los productos de Fastrax viven en su inventario). */
export const EMPRESA_NEURA = "9fd29108-4b0f-4faf-9eee-c509f6227d47";

let _pool: Pool | null = null;
export function poolNeuraMarket(): Pool {
  if (!_pool) {
    const url = process.env.SUPABASE_DB_URL?.trim();
    if (!url) throw new Error("SUPABASE_DB_URL no configurado");
    _pool = new Pool({ connectionString: url, max: 3, ssl: { rejectUnauthorized: false } });
  }
  return _pool;
}
