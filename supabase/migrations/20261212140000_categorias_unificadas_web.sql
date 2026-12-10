-- Una sola lista de categorías: las de Inventario → Categorías (neura.categorias_productos) son
-- también las de Neura Market. Reemplaza a neura.categorias_web (20261212120000) y a los campos
-- sueltos productos.categoria_web / subcategoria_web: la categoría web de un producto sale de su
-- categoria_principal_id (si es subcategoría, la web la muestra dentro de su madre).

-- 1) Datos de la web en la categoría del inventario.
ALTER TABLE neura.categorias_productos
  ADD COLUMN IF NOT EXISTS slug_web  text,
  ADD COLUMN IF NOT EXISTS foto_pos  text    NOT NULL DEFAULT '50% 50%',
  ADD COLUMN IF NOT EXISTS orden_web int     NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS en_web    boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS en_inicio boolean NOT NULL DEFAULT false;
-- imagen_web_url / imagen_path (ya existían) son la foto de portada en la web.

-- 2) slug_web: código fijo para las URLs del sitio. Se pone solo al crear (desde el nombre) y
--    no cambia al renombrar. Único entre hermanas.
CREATE OR REPLACE FUNCTION neura.categoria_slug_web() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE base text; s text; n int := 1;
BEGIN
  IF NEW.slug_web IS NOT NULL AND NEW.slug_web <> '' THEN RETURN NEW; END IF;
  base := lower(translate(coalesce(NEW.nombre, ''), 'ÁÉÍÓÚÜÑáéíóúüñ', 'AEIOUUNaeiouun'));
  base := trim(both '-' from regexp_replace(base, '[^a-z0-9]+', '-', 'g'));
  IF base = '' THEN base := 'categoria'; END IF;
  base := left(base, 60);
  s := base;
  WHILE EXISTS (
    SELECT 1 FROM neura.categorias_productos x
     WHERE x.empresa_id IS NOT DISTINCT FROM NEW.empresa_id
       AND x.parent_id IS NOT DISTINCT FROM NEW.parent_id
       AND x.slug_web = s AND x.id <> NEW.id
  ) LOOP
    n := n + 1; s := base || '-' || n;
  END LOOP;
  NEW.slug_web := s;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_categoria_slug_web ON neura.categorias_productos;
CREATE TRIGGER trg_categoria_slug_web BEFORE INSERT OR UPDATE OF slug_web ON neura.categorias_productos
  FOR EACH ROW EXECUTE FUNCTION neura.categoria_slug_web();

-- 3) Pasar las categorías web (mismos ids: las fotos subidas siguen apuntando bien).
--    Una subcategoría con el mismo nombre que su madre (Tablets › Tablets) no se crea:
--    el nombre de categoría es único y sus productos quedan en la madre.
DO $$
DECLARE e uuid := '9fd29108-4b0f-4faf-9eee-c509f6227d47';
BEGIN
  IF to_regclass('neura.categorias_web') IS NULL THEN RETURN; END IF;

  INSERT INTO neura.categorias_productos (id, empresa_id, nombre, codigo, parent_id, activo,
         imagen_web_url, imagen_path, slug_web, foto_pos, orden_web, en_web, en_inicio)
  SELECT w.id, w.empresa_id, w.nombre, replace(w.slug, '-', '_'), NULL, true,
         w.foto_url, w.foto_path, w.slug, w.foto_pos, w.orden, w.visible, w.en_inicio
    FROM neura.categorias_web w
   WHERE w.empresa_id = e AND w.padre_id IS NULL
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO neura.categorias_productos (id, empresa_id, nombre, codigo, parent_id, activo,
         imagen_web_url, imagen_path, slug_web, foto_pos, orden_web, en_web, en_inicio)
  SELECT w.id, w.empresa_id, w.nombre, replace(w.slug, '-', '_'), w.padre_id, true,
         w.foto_url, w.foto_path, w.slug, w.foto_pos, w.orden, w.visible, false
    FROM neura.categorias_web w
    JOIN neura.categorias_web pa ON pa.id = w.padre_id
   WHERE w.empresa_id = e
     AND lower(btrim(w.nombre)) <> lower(btrim(pa.nombre))
  ON CONFLICT (id) DO NOTHING;

  -- 4) Cada producto a su categoría: la subcategoría si existe, si no la categoría.
  UPDATE neura.productos p
     SET categoria_principal_id = COALESCE(
           (SELECT k.id FROM neura.categorias_productos k
              JOIN neura.categorias_productos m ON m.id = k.parent_id
             WHERE k.empresa_id = e AND m.slug_web = p.categoria_web AND k.slug_web = p.subcategoria_web),
           (SELECT m.id FROM neura.categorias_productos m
             WHERE m.empresa_id = e AND m.parent_id IS NULL AND m.slug_web = p.categoria_web)),
         updated_at = now()
   WHERE p.empresa_id = e AND p.categoria_principal_id IS NULL AND p.categoria_web IS NOT NULL;
END $$;

CREATE UNIQUE INDEX IF NOT EXISTS uq_categorias_productos_slug_web
  ON neura.categorias_productos (empresa_id, COALESCE(parent_id, '00000000-0000-0000-0000-000000000000'::uuid), slug_web)
  WHERE slug_web IS NOT NULL;

-- 5) Lo que lee el sitio.
CREATE OR REPLACE VIEW neura_market.nm_categorias AS
SELECT c.slug_web AS id, c.nombre AS name, c.imagen_web_url AS photo, c.foto_pos AS pos, c.en_inicio AS home, c.orden_web AS orden,
       COALESCE((
         SELECT jsonb_agg(jsonb_build_array(s.slug_web, s.nombre) ORDER BY s.orden_web, s.nombre)
           FROM neura.categorias_productos s
          WHERE s.parent_id = c.id AND COALESCE(s.activo, true) AND s.en_web
       ), '[]'::jsonb) AS subs
  FROM neura.categorias_productos c
 WHERE c.parent_id IS NULL AND COALESCE(c.activo, true) AND c.en_web
   AND c.empresa_id = '9fd29108-4b0f-4faf-9eee-c509f6227d47'::uuid;
GRANT SELECT ON neura_market.nm_categorias TO anon, authenticated;

CREATE OR REPLACE VIEW neura_market.nm_catalogo AS
SELECT p.id::text AS id,
       p.sku,
       COALESCE(NULLIF(p.marca, ''), '') AS brand,
       p.nombre AS name,
       p.descripcion_web AS descripcion,
       COALESCE(m.slug_web, k.slug_web) AS cat,
       CASE WHEN m.id IS NOT NULL THEN k.slug_web END AS sub,
       p.precio_venta AS price,
       p.stock_actual AS stock,
       p.destacado,
       COALESCE(NULLIF(p.foto_portada_url, ''),
         CASE WHEN NULLIF(p.imagen_path, '') IS NOT NULL
              THEN 'https://api.neura.com.py/storage/v1/object/public/productos-imagenes/' || p.imagen_path END,
         NULLIF(p.imagen_url, '')) AS portada,
       p.foto_portada_path AS portada_path,
       COALESCE(p.galeria, '[]'::jsonb) AS galeria,
       p.slug,
       p.unidad_medida,
       p.activo AND p.publicado_web AS active,
       p.created_at AS added,
       p.updated_at,
       p.apto_delivery_rapido AS delivery_rapido
  FROM neura.productos p
  LEFT JOIN neura.categorias_productos k ON k.id = p.categoria_principal_id
  LEFT JOIN neura.categorias_productos m ON m.id = k.parent_id
 WHERE p.publicado_web = true AND COALESCE(p.activo, true) = true;
GRANT SELECT ON neura_market.nm_catalogo TO anon, authenticated;

-- 6) La tabla aparte ya no se usa.
DROP TABLE IF EXISTS neura.categorias_web;

NOTIFY pgrst, 'reload schema';
