/**
 * Slugify para la URL pública del producto en Neura Market.
 *
 * - Minúsculas, sin acentos, sólo [a-z0-9-], sin guiones al borde.
 * - Trunca a 80 chars para no desbordar índices ni URLs.
 * - Si el nombre queda vacío tras normalizar, cae a un id corto aleatorio.
 *
 * La UNIQUE(empresa_id, slug) de la DB es la que decide si hay colisión; esta
 * función sólo normaliza. Un slug vacío/null debe guardarse como NULL y no
 * entra al índice (partial).
 */
export function slugifyNombre(nombre: string): string {
  const base = (nombre ?? "")
    .toString()
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return base || "p-" + Math.random().toString(36).slice(2, 8);
}

/** Normaliza un slug que llega por formulario. Devuelve null si queda vacío. */
export function normalizeSlugInput(v: unknown): string | null {
  if (v == null) return null;
  const s = slugifyNombre(String(v));
  return s || null;
}
