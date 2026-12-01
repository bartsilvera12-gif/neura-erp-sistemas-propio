-- ============================================================================
-- Gastos 2.0 — Solicitud de gasto simple (flujo solicitud → aprobación).
--
-- El módulo Gastos pasa de "documento fiscal" a un flujo liviano de aprobación:
--   crear solicitud (estado 'borrador') → Guillermo aprueba (estado 'aprobado')
--   o rechaza (se elimina). SIN asiento contable (decisión del dueño).
--
-- Campos nuevos del formulario simple:
--   · metodo_pago  — Efectivo / Transferencia / Tarjeta… (texto libre de un set)
--   · internacional — compra internacional (suma 10% de interés al total)
--   · monto_origen  — monto en la moneda elegida, ANTES del +10% (para mostrar)
--   · aprobado_at / aprobado_by — auditoría de la aprobación
-- Reutiliza columnas existentes: categoria (= tipo de gasto), descripcion,
--   recurrente/frecuencia (= único/mensual), moneda, tipo_cambio (= cotización),
--   fecha_vencimiento, total/monto (= total en Gs).
--
-- SOLO schema `neura` (regla: no aplicar loops a otros schemas de empresas).
-- Idempotente. NOTIFY pgrst al final para que PostgREST vea las columnas nuevas.
-- ============================================================================

-- 1) Columnas nuevas en neura.gastos ----------------------------------------
ALTER TABLE neura.gastos
  ADD COLUMN IF NOT EXISTS metodo_pago   text,
  ADD COLUMN IF NOT EXISTS internacional boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS monto_origen  numeric,
  ADD COLUMN IF NOT EXISTS aprobado_at   timestamptz,
  ADD COLUMN IF NOT EXISTS aprobado_by   uuid;

-- 2) Estado 'aprobado' en el CHECK de estado --------------------------------
-- La tabla gastos es de `postgres` (sus CHECK se alteran sin SET ROLE).
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_constraint
             WHERE conname = 'gastos_estado_chk' AND conrelid = 'neura.gastos'::regclass) THEN
    ALTER TABLE neura.gastos DROP CONSTRAINT gastos_estado_chk;
  END IF;
  ALTER TABLE neura.gastos ADD CONSTRAINT gastos_estado_chk
    CHECK (estado IN ('borrador','confirmado','anulado','historico','aprobado'));
  RAISE NOTICE 'neura.gastos: gastos_estado_chk ampliado con ''aprobado''.';
END $$;

-- 3) chk_unotif_tipo += gasto_solicitud / gasto_vencimiento -----------------
-- usuario_notificaciones pertenece a `supabase_admin`: se amplía con SET ROLE.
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

  RAISE NOTICE 'neura: chk_unotif_tipo ampliado con gasto_solicitud y gasto_vencimiento.';
END $$;

-- 4) Índice para el barrido de vencimientos (cron) --------------------------
CREATE INDEX IF NOT EXISTS ix_gastos_vencimiento
  ON neura.gastos (empresa_id, fecha_vencimiento)
  WHERE fecha_vencimiento IS NOT NULL;

-- Que PostgREST/Realtime vea el cambio sin reiniciar nada.
SELECT pg_notify('pgrst', 'reload schema');
