-- ============================================================================
-- Compras · Nueva etapa: cerrar el flujo con la VENTA de Comercial.
--
-- La solicitud de compra se crea con un TIPO:
--   · 'pedido_cliente' → lleva cliente + precio de venta por línea. Recorrido:
--       solicitar → confirmar → pagar → recibir (entra stock) → VENDER (factura)
--       → estado 'vendida'. (La venta la hace Comercial desde la orden recibida.)
--   · 'directa' (a stock) → sin cliente ni precios. Cierra en la recepción
--       ('cerrada'); se vende después en la Caja normal. NUNCA pasa por "Por vender".
--
-- Cambios:
--   ordenes_compra:  + tipo (default 'directa'), + cliente_id (→ neura.clientes),
--                    + venta_id, + vendida_by, + vendida_at; CHECK estado += 'vendida'.
--   orden_compra_items: + precio_venta (solo pedido_cliente).
--   usuario_notificaciones: CHECK chk_unotif_tipo += 'compra_por_vender'
--                    (aviso a Comercial cuando un pedido_cliente queda recibido).
--
-- SOLO schema `neura` (regla: no tocar los schemas de otras empresas).
-- `ordenes_compra`/`orden_compra_items` son de `postgres` (columnas, CHECK y FK
-- directos). `usuario_notificaciones` es de `supabase_admin`: su CHECK se amplía
-- con SET LOCAL ROLE supabase_admin (postgres es miembro), si no da 42501.
-- Idempotente. Agregar columnas (fast default en PG11+) no reescribe la tabla.
-- ============================================================================

SET lock_timeout = '5s';
SET statement_timeout = '60s';

BEGIN;

-- ── ordenes_compra: tipo + datos de venta ──────────────────────────────────
ALTER TABLE neura.ordenes_compra
  ADD COLUMN IF NOT EXISTS tipo       text NOT NULL DEFAULT 'directa',
  ADD COLUMN IF NOT EXISTS cliente_id uuid,
  ADD COLUMN IF NOT EXISTS venta_id   uuid,
  ADD COLUMN IF NOT EXISTS vendida_by uuid,
  ADD COLUMN IF NOT EXISTS vendida_at timestamptz;

ALTER TABLE neura.ordenes_compra DROP CONSTRAINT IF EXISTS ordenes_compra_tipo_check;
ALTER TABLE neura.ordenes_compra
  ADD CONSTRAINT ordenes_compra_tipo_check CHECK (tipo IN ('pedido_cliente', 'directa'));

-- cliente del pedido (nullable; solo pedido_cliente). FK en el mismo schema.
ALTER TABLE neura.ordenes_compra DROP CONSTRAINT IF EXISTS ordenes_compra_cliente_id_fkey;
ALTER TABLE neura.ordenes_compra
  ADD CONSTRAINT ordenes_compra_cliente_id_fkey
  FOREIGN KEY (cliente_id) REFERENCES neura.clientes(id) ON DELETE SET NULL;

-- estado += 'vendida'
ALTER TABLE neura.ordenes_compra DROP CONSTRAINT IF EXISTS ordenes_compra_estado_check;
ALTER TABLE neura.ordenes_compra
  ADD CONSTRAINT ordenes_compra_estado_check CHECK (estado IN (
    'solicitada', 'borrador', 'aprobada', 'parcialmente_recibida',
    'recibida', 'cerrada', 'cancelada', 'rechazada', 'vendida'
  ));

-- ── orden_compra_items: precio de venta por línea (solo pedido_cliente) ─────
ALTER TABLE neura.orden_compra_items
  ADD COLUMN IF NOT EXISTS precio_venta numeric;

COMMIT;

-- ── chk_unotif_tipo += 'compra_por_vender' (tabla de supabase_admin) ────────
DO $$
DECLARE
  soy_miembro boolean;
BEGIN
  IF to_regclass('neura.usuario_notificaciones') IS NULL THEN
    RAISE NOTICE 'neura.usuario_notificaciones no existe: nada que hacer.';
    RETURN;
  END IF;

  SELECT pg_has_role(current_user, 'supabase_admin', 'MEMBER') INTO soy_miembro;
  IF NOT COALESCE(soy_miembro, false) THEN
    RAISE NOTICE 'El rol actual no es miembro de supabase_admin; el CHECK queda sin ampliar. Ejecutá "GRANT supabase_admin TO postgres;" y reaplicá.';
    RETURN;
  END IF;

  SET LOCAL ROLE supabase_admin;

  ALTER TABLE neura.usuario_notificaciones DROP CONSTRAINT IF EXISTS chk_unotif_tipo;
  ALTER TABLE neura.usuario_notificaciones
    ADD CONSTRAINT chk_unotif_tipo CHECK (tipo IN (
      'qa_novedad', 'qa_aprobado', 'qa_rechazado',
      'proyecto_estado_cambio', 'proyecto_entregado',
      'cobro_pendiente', 'comentario_proyecto',
      'chat_interno_mensaje', 'conversacion_asignada', 'conversacion_mensaje',
      'soporte_revision',
      'compra_solicitud', 'compra_por_vender',
      'gasto_solicitud', 'gasto_vencimiento'
    ));

  RAISE NOTICE 'neura: chk_unotif_tipo ampliado con compra_por_vender.';
END $$;

-- Que PostgREST/Realtime vean los cambios sin reiniciar nada.
SELECT pg_notify('pgrst', 'reload schema');
