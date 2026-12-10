-- La portada del Market usa la foto normal del producto cuando no hay una portada web propia.
-- productos-imagenes es un bucket público, así que alcanza con armar la URL pública desde imagen_path.
BEGIN;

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
  COALESCE(
    NULLIF(p.foto_portada_url, ''),
    CASE WHEN NULLIF(p.imagen_path, '') IS NOT NULL
      THEN 'https://api.neura.com.py/storage/v1/object/public/productos-imagenes/' || p.imagen_path
    END,
    NULLIF(p.imagen_url, '')
  )                                                                   AS portada,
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

GRANT SELECT ON neura_market.nm_catalogo TO anon, authenticated;

COMMIT;

NOTIFY pgrst, 'reload schema';
