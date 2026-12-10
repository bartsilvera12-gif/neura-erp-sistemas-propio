-- Categorías del catálogo web (Neura Market), editables desde el ERP (Inventario → Categorías web).
-- Antes vivían fijas en el `data.js` del sitio y en src/lib/inventario/categorias-web.ts.
-- Los productos siguen guardando el código (slug) en productos.categoria_web / subcategoria_web.
-- Solo Neura publica en el Market: la tabla vive en el schema neura.

CREATE TABLE IF NOT EXISTS neura.categorias_web (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id  uuid NOT NULL,
  padre_id    uuid REFERENCES neura.categorias_web(id) ON DELETE CASCADE,
  slug        text NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  nombre      text NOT NULL CHECK (length(btrim(nombre)) > 0),
  -- Foto de la portada de la categoría: URL pública (bucket) o ruta del sitio (assets/...).
  foto_url    text,
  foto_path   text,
  foto_pos    text NOT NULL DEFAULT '50% 50%',
  orden       int  NOT NULL DEFAULT 0,
  visible     boolean NOT NULL DEFAULT true,
  en_inicio   boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS uq_categorias_web_raiz ON neura.categorias_web (empresa_id, slug) WHERE padre_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_categorias_web_sub  ON neura.categorias_web (padre_id, slug) WHERE padre_id IS NOT NULL;
ALTER TABLE neura.categorias_web ENABLE ROW LEVEL SECURITY;

-- Carga inicial: las del sitio hoy.
DO $$
DECLARE e uuid := '9fd29108-4b0f-4faf-9eee-c509f6227d47';
BEGIN
  IF EXISTS (SELECT 1 FROM neura.categorias_web WHERE empresa_id = e) THEN RETURN; END IF;
  CREATE TEMP TABLE _cw (slug text, padre text, nombre text, foto text, pos text, orden int, inicio boolean) ON COMMIT DROP;
  INSERT INTO _cw VALUES
('electrodomesticos', NULL, 'Electrodomésticos', 'assets/cat-electrodomesticos.jpg', '40% 45%', 1, true),
('cocina', 'electrodomesticos', 'Cocina', NULL, '50% 50%', 1, false),
('hogar', 'electrodomesticos', 'Hogar', NULL, '50% 50%', 2, false),
('electrodomesticos-varios', 'electrodomesticos', 'Otros de Electrodomésticos', NULL, '50% 50%', 3, false),
('belleza', 'electrodomesticos', 'Belleza', NULL, '50% 50%', 4, false),
('climatizacion-residencial', 'electrodomesticos', 'Climatización Residencial', NULL, '50% 50%', 5, false),
('informatica', NULL, 'Informática', 'assets/cat-informatica.jpg', '35% 55%', 2, true),
('placa-madre', 'informatica', 'Placa Madre', NULL, '50% 50%', 1, false),
('placa-de-video', 'informatica', 'Placa de Video', NULL, '50% 50%', 2, false),
('notebooks', 'informatica', 'Notebooks', NULL, '50% 50%', 3, false),
('informatica-varios', 'informatica', 'Otros de Informática', NULL, '50% 50%', 4, false),
('cooler-para-pc', 'informatica', 'Cooler para PC', NULL, '50% 50%', 5, false),
('ssd', 'informatica', 'SSD', NULL, '50% 50%', 6, false),
('pendrives', 'informatica', 'Pendrives', NULL, '50% 50%', 7, false),
('aio-computadoras-y-mini-computadoras', 'informatica', 'AIO, Computadoras y Mini Computadoras', NULL, '50% 50%', 8, false),
('memoria-ram', 'informatica', 'Memoria RAM', NULL, '50% 50%', 9, false),
('upsno-break', 'informatica', 'UPS/No Break', NULL, '50% 50%', 10, false),
('fuente-de-alimentacion', 'informatica', 'Fuente de Alimentación', NULL, '50% 50%', 11, false),
('gabinete', 'informatica', 'Gabinete', NULL, '50% 50%', 12, false),
('memoria-micro-sd', 'informatica', 'Memoria micro SD', NULL, '50% 50%', 13, false),
('nasalmacenamiento-en-red', 'informatica', 'NAS/Almacenamiento en Red', NULL, '50% 50%', 14, false),
('pasta-termica', 'informatica', 'Pasta Termica', NULL, '50% 50%', 15, false),
('cpuprocesador', 'informatica', 'CPU/Procesador', NULL, '50% 50%', 16, false),
('memoria-ram-para-notebook', 'informatica', 'Memoria RAM para Notebook', NULL, '50% 50%', 17, false),
('monitores', 'informatica', 'Monitores', NULL, '50% 50%', 18, false),
('software', 'informatica', 'Software', NULL, '50% 50%', 19, false),
('mineria', 'informatica', 'Mineria', NULL, '50% 50%', 20, false),
('monitores-signage', 'informatica', 'Monitores Signage', NULL, '50% 50%', 21, false),
('gamer', NULL, 'Gamer', 'assets/cat-gamer.jpg', '45% 50%', 3, true),
('placa-madre-gamer', 'gamer', 'Placa Madre Gamer', NULL, '50% 50%', 1, false),
('notebook-gamer', 'gamer', 'Notebook Gamer', NULL, '50% 50%', 2, false),
('monitores-gamer', 'gamer', 'Monitores Gamer', NULL, '50% 50%', 3, false),
('gabinete-gamer', 'gamer', 'Gabinete Gamer', NULL, '50% 50%', 4, false),
('memoria-ram-gamer', 'gamer', 'Memoria RAM Gamer', NULL, '50% 50%', 5, false),
('entretenimiento', NULL, 'Entretenimiento', 'assets/cat-entretenimiento.jpg', '22% 45%', 4, true),
('televisores', 'entretenimiento', 'Televisores', NULL, '50% 50%', 1, false),
('proyectores', 'entretenimiento', 'Proyectores', NULL, '50% 50%', 2, false),
('parlantes', 'entretenimiento', 'Parlantes', NULL, '50% 50%', 3, false),
('barra-de-sonido', 'entretenimiento', 'Barra de Sonido', NULL, '50% 50%', 4, false),
('pantalla-para-proyector', 'entretenimiento', 'Pantalla para proyector', NULL, '50% 50%', 5, false),
('accesorios', NULL, 'Accesorios', 'assets/cat-accesorios.jpg', '50% 55%', 5, true),
('mouse-pad', 'accesorios', 'Mouse pad', NULL, '50% 50%', 1, false),
('fundas-para-notebooks', 'accesorios', 'Fundas para notebooks', NULL, '50% 50%', 2, false),
('bolsos', 'accesorios', 'Bolsos', NULL, '50% 50%', 3, false),
('mochilas', 'accesorios', 'Mochilas', NULL, '50% 50%', 4, false),
('auriculares', 'accesorios', 'Auriculares', NULL, '50% 50%', 5, false),
('soporte-para-monitor', 'accesorios', 'Soporte para Monitor', NULL, '50% 50%', 6, false),
('soporte-para-tv', 'accesorios', 'Soporte para TV', NULL, '50% 50%', 7, false),
('mouse-wireless', 'accesorios', 'Mouse Wireless', NULL, '50% 50%', 8, false),
('mouse-usb', 'accesorios', 'Mouse USB', NULL, '50% 50%', 9, false),
('combo-teclado-y-mouse', 'accesorios', 'Combo Teclado y Mouse', NULL, '50% 50%', 10, false),
('teclados-wireless', 'accesorios', 'Teclados Wireless', NULL, '50% 50%', 11, false),
('teclados-usb', 'accesorios', 'Teclados Usb', NULL, '50% 50%', 12, false),
('cargadores', 'accesorios', 'Cargadores', NULL, '50% 50%', 13, false),
('maletas', 'accesorios', 'Maletas', NULL, '50% 50%', 14, false),
('cables-y-conectores', 'accesorios', 'Cables y Conectores', NULL, '50% 50%', 15, false),
('soporte-para-proyector', 'accesorios', 'Soporte para Proyector', NULL, '50% 50%', 16, false),
('oficina', NULL, 'Oficina', 'assets/cat-oficina-impresora.jpg', '32% 42%', 6, true),
('impresora-a-tinta', 'oficina', 'Impresora a Tinta', NULL, '50% 50%', 1, false),
('toners', 'oficina', 'Toners', NULL, '50% 50%', 2, false),
('tintas', 'oficina', 'Tintas', NULL, '50% 50%', 3, false),
('escritorio-papeleria', 'oficina', 'Escritorio & Papeleria', NULL, '50% 50%', 4, false),
('oficina-varios', 'oficina', 'Otros de Oficina', NULL, '50% 50%', 5, false),
('cintas', 'oficina', 'Cintas', NULL, '50% 50%', 6, false),
('pdv', NULL, 'Punto de venta', NULL, '50% 50%', 7, false),
('impresoras-de-ticket', 'pdv', 'Impresoras de Ticket', NULL, '50% 50%', 1, false),
('lectores', 'pdv', 'Lectores', NULL, '50% 50%', 2, false),
('miscelaneo', 'pdv', 'Misceláneo', NULL, '50% 50%', 3, false),
('impresoras-de-etiqueta', 'pdv', 'Impresoras de Etiqueta', NULL, '50% 50%', 4, false),
('cinta-ribbon', 'pdv', 'Cinta Ribbon', NULL, '50% 50%', 5, false),
('papel-termico-pdv', 'pdv', 'Papel Térmico PDV', NULL, '50% 50%', 6, false),
('pos', 'pdv', 'POS', NULL, '50% 50%', 7, false),
('caja-de-dinero', 'pdv', 'Caja de Dinero', NULL, '50% 50%', 8, false),
('network', NULL, 'Redes', NULL, '50% 50%', 8, false),
('cableado-estructurado-utp', 'network', 'Cableado Estructurado - UTP', NULL, '50% 50%', 1, false),
('router-wifi', 'network', 'Router WiFi', NULL, '50% 50%', 2, false),
('seguridad-industrial', 'network', 'Seguridad industrial', NULL, '50% 50%', 3, false),
('fibra-optica', 'network', 'Fibra Óptica', NULL, '50% 50%', 4, false),
('herramienta', 'network', 'Herramienta', NULL, '50% 50%', 5, false),
('network-varios', 'network', 'Otros de Redes', NULL, '50% 50%', 6, false),
('switch', 'network', 'Switch', NULL, '50% 50%', 7, false),
('tablets', NULL, 'Tablets', NULL, '50% 50%', 9, false),
('tablets', 'tablets', 'Tablets', NULL, '50% 50%', 1, false),
('relojes-inteligentes', NULL, 'Relojes inteligentes', NULL, '50% 50%', 10, false),
('relojes-inteligentes', 'relojes-inteligentes', 'Relojes inteligentes', NULL, '50% 50%', 1, false),
('herramientas', NULL, 'Herramientas', NULL, '50% 50%', 11, false),
('kit-de-herramientas', 'herramientas', 'Kit de Herramientas', NULL, '50% 50%', 1, false),
('deporte-aire-libre', NULL, 'Deporte y aire libre', NULL, '50% 50%', 12, false),
('conservadoras', 'deporte-aire-libre', 'Conservadoras', NULL, '50% 50%', 1, false),
('botellas', 'deporte-aire-libre', 'Botellas', NULL, '50% 50%', 2, false),
('mochilas-y-bolsos-termicos', 'deporte-aire-libre', 'Mochilas y Bolsos Termicos', NULL, '50% 50%', 3, false),
('vasos', 'deporte-aire-libre', 'Vasos', NULL, '50% 50%', 4, false),
('combos', NULL, 'Combos', NULL, '50% 50%', 13, false),
('combos-regalo', 'combos', 'Combos Regalo', NULL, '50% 50%', 1, false),
('combo-mayorista', 'combos', 'Combo Mayorista', NULL, '50% 50%', 2, false);
  INSERT INTO neura.categorias_web (empresa_id, slug, nombre, foto_url, foto_pos, orden, en_inicio)
  SELECT e, slug, nombre, foto, pos, orden, inicio FROM _cw WHERE padre IS NULL;
  INSERT INTO neura.categorias_web (empresa_id, padre_id, slug, nombre, orden)
  SELECT e, p.id, c.slug, c.nombre, c.orden
    FROM _cw c JOIN neura.categorias_web p ON p.empresa_id = e AND p.padre_id IS NULL AND p.slug = c.padre
   WHERE c.padre IS NOT NULL;
END $$;

-- Lo que lee el sitio: categorías visibles con sus subcategorías visibles.
CREATE OR REPLACE VIEW neura_market.nm_categorias AS
SELECT c.slug AS id, c.nombre AS name, c.foto_url AS photo, c.foto_pos AS pos, c.en_inicio AS home, c.orden,
       COALESCE((
         SELECT jsonb_agg(jsonb_build_array(s.slug, s.nombre) ORDER BY s.orden, s.nombre)
           FROM neura.categorias_web s WHERE s.padre_id = c.id AND s.visible
       ), '[]'::jsonb) AS subs
  FROM neura.categorias_web c
 WHERE c.padre_id IS NULL AND c.visible AND c.empresa_id = '9fd29108-4b0f-4faf-9eee-c509f6227d47'::uuid;

GRANT SELECT ON neura_market.nm_categorias TO anon, authenticated;
NOTIFY pgrst, 'reload schema';
