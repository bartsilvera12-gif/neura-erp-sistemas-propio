-- =============================================================================
-- Publicación de productos en Neura Market.
--
-- Cambios ADITIVOS multi-schema sobre tabla `productos`:
--   - Flags: publicado_web, destacado
--   - Catálogo web: marca, categoria_web, subcategoria_web, descripcion_web, slug
--   - Imágenes web: foto_portada_path, foto_portada_url, galeria (jsonb)
--   - UNIQUE parcial sobre slug (empresa_id, slug) donde no es NULL
--   - Índices parciales sobre publicado_web y destacado
--
-- Además:
--   - Garantiza existencia del schema `neura_market` (ya usado por el sitio).
--   - Crea vista `neura_market.nm_catalogo` que publica el catálogo de la
--     empresa Neura (schema `neura`) filtrado a `publicado_web = true`, con
--     columnas amigables para el frontend del Market (portada, precio, stock,
--     cat, sub, etc.). La vista es SELECT-only para `anon` / `authenticated`.
--
-- Reglas:
--   - IF NOT EXISTS / OR REPLACE en TODAS las sentencias.
--   - NO toca datos existentes.
--   - Itera TODOS los schemas donde existe `productos` (índices solo si
--     tienen empresa_id). La vista `nm_catalogo` apunta específicamente a
--     `neura.productos` porque es el catálogo que publica el sitio público.
-- =============================================================================

BEGIN;

-- 1) Columnas aditivas + índices en cada schema con `productos`
DO $$
DECLARE
  r RECORD;
BEGIN
  -- Todos los schemas: el GET de productos pide estas columnas, así que deben existir
  -- en cualquier tenant que use este código.
  FOR r IN
    SELECT n.nspname AS sch,
           EXISTS (
             SELECT 1 FROM information_schema.columns ic
             WHERE ic.table_schema = n.nspname AND ic.table_name = 'productos' AND ic.column_name = 'empresa_id'
           ) AS tiene_empresa
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relname = 'productos'
      AND c.relkind = 'r'
  LOOP
    RAISE NOTICE '[productos web] procesando schema: %', r.sch;

    EXECUTE format(
      'ALTER TABLE %I.productos
         ADD COLUMN IF NOT EXISTS publicado_web     boolean NOT NULL DEFAULT false,
         ADD COLUMN IF NOT EXISTS destacado         boolean NOT NULL DEFAULT false,
         ADD COLUMN IF NOT EXISTS marca             text,
         ADD COLUMN IF NOT EXISTS categoria_web     text,
         ADD COLUMN IF NOT EXISTS subcategoria_web  text,
         ADD COLUMN IF NOT EXISTS descripcion_web   text,
         ADD COLUMN IF NOT EXISTS slug              text,
         ADD COLUMN IF NOT EXISTS foto_portada_path text,
         ADD COLUMN IF NOT EXISTS foto_portada_url  text,
         ADD COLUMN IF NOT EXISTS galeria           jsonb NOT NULL DEFAULT ''[]''::jsonb',
      r.sch
    );

    CONTINUE WHEN NOT r.tiene_empresa;

    -- Slug único por empresa (solo cuando está definido).
    EXECUTE format(
      'CREATE UNIQUE INDEX IF NOT EXISTS uq_productos_slug_web
         ON %I.productos (empresa_id, slug)
         WHERE slug IS NOT NULL',
      r.sch
    );

    -- Índices parciales para las queries del Market.
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS idx_productos_publicado_web
         ON %I.productos (empresa_id, categoria_web, subcategoria_web)
         WHERE publicado_web = true',
      r.sch
    );
    EXECUTE format(
      'CREATE INDEX IF NOT EXISTS idx_productos_destacado_web
         ON %I.productos (empresa_id)
         WHERE destacado = true',
      r.sch
    );
  END LOOP;
END;
$$;

-- 2) Schema `neura_market` (idempotente; ya lo usa el sitio para pedidos/perfiles).
CREATE SCHEMA IF NOT EXISTS neura_market;
COMMENT ON SCHEMA neura_market IS 'Tienda NEURA Market: cuentas, pedidos, catálogo expuesto.';

-- 3) Vista `nm_catalogo` → publica productos de `neura.productos` con flags web.
--    Nombre y shape pensados para que el front del Market lea directo sin
--    transformaciones pesadas (`id`, `cat`, `sub`, `price`, `stock`, `brand`…).
--    Solo se incluyen filas con publicado_web = true.
--
--    Si `neura.productos` no existe en este entorno, la vista no se crea y la
--    migración sigue siendo idempotente.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE c.relname = 'productos' AND n.nspname = 'neura' AND c.relkind = 'r'
  ) THEN
    EXECUTE $v$
      CREATE OR REPLACE VIEW neura_market.nm_catalogo AS
      SELECT
        p.id::text                                                          AS id,
        p.sku                                                               AS sku,
        COALESCE(NULLIF(p.marca, ''), '')                                   AS brand,
        p.nombre                                                            AS name,
        p.descripcion_web                                                   AS descripcion,
        p.categoria_web                                                     AS cat,
        p.subcategoria_web                                                  AS sub,
        p.precio_venta::numeric                                             AS price,
        p.stock_actual::numeric                                             AS stock,
        p.destacado                                                         AS destacado,
        p.foto_portada_url                                                  AS portada,
        p.foto_portada_path                                                 AS portada_path,
        COALESCE(p.galeria, '[]'::jsonb)                                    AS galeria,
        p.slug                                                              AS slug,
        p.unidad_medida                                                     AS unidad_medida,
        (p.activo AND p.publicado_web)                                      AS active,
        p.created_at                                                        AS added,
        p.updated_at                                                        AS updated_at
      FROM neura.productos p
      WHERE p.publicado_web = true
        AND COALESCE(p.activo, true) = true;
    $v$;

    -- El sitio lee la vista con la anon key del proyecto Supabase.
    -- RLS de la tabla base no aplica a vistas SQL regulares — el filtro
    -- `publicado_web = true` dentro de la vista es la garantía.
    EXECUTE 'GRANT USAGE ON SCHEMA neura_market TO anon, authenticated';
    EXECUTE 'GRANT SELECT ON neura_market.nm_catalogo TO anon, authenticated';
  ELSE
    RAISE NOTICE '[productos web] schema `neura` sin tabla productos — vista nm_catalogo omitida.';
  END IF;
END;
$$;

COMMIT;
