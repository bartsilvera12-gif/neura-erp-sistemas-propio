/**
 * Categorías del catálogo web (Neura Market) sobre `neura.categorias_web`.
 * El sitio las lee de la vista `neura_market.nm_categorias`; los productos guardan el código
 * (slug) en `productos.categoria_web` / `subcategoria_web`, por eso el código no se cambia.
 */
import type { Pool } from "pg";
import { ErrorV2, enTransaccion, esUuid } from "@/lib/erp2/server";

export interface CategoriaWebRow {
  id: string;
  padre_id: string | null;
  slug: string;
  nombre: string;
  foto_url: string | null;
  foto_path: string | null;
  foto_pos: string;
  orden: number;
  visible: boolean;
  en_inicio: boolean;
  productos: number;
}

export function slugCategoria(t: string): string {
  return String(t).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
}

const POS_OK = /^\d{1,3}% \d{1,3}%$/;

/** Todas (categorías y subcategorías), con cuántos productos usan cada una. */
export async function listarCategoriasWeb(pool: Pool, empresaId: string): Promise<CategoriaWebRow[]> {
  const { rows } = await pool.query(
    `SELECT c.id, c.padre_id, c.slug, c.nombre, c.foto_url, c.foto_path, c.foto_pos, c.orden, c.visible, c.en_inicio,
            (SELECT count(*)::int FROM neura.productos p
              WHERE p.empresa_id = c.empresa_id
                AND CASE WHEN c.padre_id IS NULL THEN p.categoria_web = c.slug
                         ELSE p.subcategoria_web = c.slug AND p.categoria_web = pa.slug END
            ) AS productos
       FROM neura.categorias_web c
       LEFT JOIN neura.categorias_web pa ON pa.id = c.padre_id
      WHERE c.empresa_id = $1::uuid
      ORDER BY c.orden, c.nombre`,
    [empresaId]
  );
  return rows;
}

async function una(pool: Pool, empresaId: string, id: string) {
  if (!esUuid(id)) throw new ErrorV2("Categoría no encontrada", 404);
  const { rows } = await pool.query(
    `SELECT id, padre_id, slug, foto_path FROM neura.categorias_web WHERE id = $1::uuid AND empresa_id = $2::uuid`,
    [id, empresaId]
  );
  if (!rows[0]) throw new ErrorV2("Categoría no encontrada", 404);
  return rows[0] as { id: string; padre_id: string | null; slug: string; foto_path: string | null };
}

export async function crearCategoriaWeb(pool: Pool, empresaId: string, b: Record<string, unknown>) {
  const nombre = String(b.nombre ?? "").trim().slice(0, 80);
  if (!nombre) throw new ErrorV2("Poné el nombre");
  const padreId = b.padre_id ? String(b.padre_id) : null;
  if (padreId) {
    const p = await una(pool, empresaId, padreId);
    if (p.padre_id) throw new ErrorV2("Las subcategorías no llevan otras adentro");
  }
  const slug = slugCategoria(nombre);
  if (!slug) throw new ErrorV2("El nombre tiene que tener letras o números");
  const { rows: orden } = await pool.query(
    `SELECT COALESCE(max(orden), 0) + 1 AS n FROM neura.categorias_web WHERE empresa_id = $1::uuid AND padre_id IS NOT DISTINCT FROM $2::uuid`,
    [empresaId, padreId]
  );
  try {
    const { rows } = await pool.query(
      `INSERT INTO neura.categorias_web (empresa_id, padre_id, slug, nombre, orden) VALUES ($1::uuid, $2::uuid, $3, $4, $5) RETURNING id`,
      [empresaId, padreId, slug, nombre, orden[0].n]
    );
    return { id: rows[0].id as string, slug };
  } catch (e) {
    if ((e as { code?: string }).code === "23505") {
      throw new ErrorV2(`Ya existe una ${padreId ? "subcategoría" : "categoría"} con ese nombre`);
    }
    throw e;
  }
}

export async function editarCategoriaWeb(pool: Pool, empresaId: string, id: string, b: Record<string, unknown>) {
  await una(pool, empresaId, id);
  const sets: string[] = [];
  const vals: unknown[] = [id, empresaId];
  const set = (col: string, v: unknown) => { vals.push(v); sets.push(`${col} = $${vals.length}`); };
  if (b.nombre !== undefined) {
    const n = String(b.nombre ?? "").trim().slice(0, 80);
    if (!n) throw new ErrorV2("Poné el nombre");
    set("nombre", n);
  }
  if (b.visible !== undefined) set("visible", b.visible === true);
  if (b.en_inicio !== undefined) set("en_inicio", b.en_inicio === true);
  if (b.foto_pos !== undefined) {
    const p = String(b.foto_pos ?? "");
    if (!POS_OK.test(p)) throw new ErrorV2("Posición de la foto inválida");
    set("foto_pos", p);
  }
  if (!sets.length) return { ok: true };
  await pool.query(`UPDATE neura.categorias_web SET ${sets.join(", ")}, updated_at = now() WHERE id = $1::uuid AND empresa_id = $2::uuid`, vals);
  return { ok: true };
}

/** Mueve una categoría (o subcategoría) un lugar arriba o abajo entre sus hermanas. */
export async function moverCategoriaWeb(pool: Pool, empresaId: string, id: string, dir: "arriba" | "abajo") {
  const c = await una(pool, empresaId, id);
  await enTransaccion(pool, async (cx) => {
    const { rows } = await cx.query(
      `SELECT id FROM neura.categorias_web WHERE empresa_id = $1::uuid AND padre_id IS NOT DISTINCT FROM $2::uuid ORDER BY orden, nombre FOR UPDATE`,
      [empresaId, c.padre_id]
    );
    const ids = rows.map((r) => r.id as string);
    const i = ids.indexOf(id);
    const j = dir === "arriba" ? i - 1 : i + 1;
    if (i < 0 || j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    for (let k = 0; k < ids.length; k++) {
      await cx.query(`UPDATE neura.categorias_web SET orden = $2, updated_at = now() WHERE id = $1::uuid`, [ids[k], k + 1]);
    }
  });
  return { ok: true };
}

/**
 * Borra solo si ningún producto la usa (una categoría cuenta también los productos de sus
 * subcategorías, que son parte de ella). Las subcategorías se van con la categoría.
 */
export async function borrarCategoriaWeb(pool: Pool, empresaId: string, id: string) {
  const c = await una(pool, empresaId, id);
  const usada = (await listarCategoriasWeb(pool, empresaId)).find((x) => x.id === id)?.productos ?? 0;
  if (usada > 0) {
    throw new ErrorV2(`La usan ${usada} producto(s): cambiales la categoría u ocultala en vez de borrarla`);
  }
  const { rows: fotos } = await pool.query(
    `SELECT foto_path FROM neura.categorias_web WHERE (id = $1::uuid OR padre_id = $1::uuid) AND foto_path IS NOT NULL`,
    [id]
  );
  await pool.query(`DELETE FROM neura.categorias_web WHERE id = $1::uuid AND empresa_id = $2::uuid`, [id, empresaId]);
  return { ok: true, fotos: [c.foto_path, ...fotos.map((f) => f.foto_path as string)].filter(Boolean) as string[] };
}

export async function fijarFotoCategoriaWeb(pool: Pool, empresaId: string, id: string, foto: { url: string | null; path: string | null }) {
  const c = await una(pool, empresaId, id);
  await pool.query(
    `UPDATE neura.categorias_web SET foto_url = $3, foto_path = $4, updated_at = now() WHERE id = $1::uuid AND empresa_id = $2::uuid`,
    [id, empresaId, foto.url, foto.path]
  );
  return { anterior: c.foto_path };
}
