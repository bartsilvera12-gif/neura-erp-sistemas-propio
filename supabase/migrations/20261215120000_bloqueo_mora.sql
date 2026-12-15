-- Bloqueo automático de sistemas por falta de pago (solo schema neura).
--
--  · proyectos.acceso_suspendido_auto: marca los bloqueos que puso la automatización,
--    para que el desbloqueo automático no levante un bloqueo hecho a mano.
--  · bloqueo_mora_corridas: una fila por día y por tipo (aviso / bloqueo). Sirve de
--    candado (no repetir el mismo día) y de historial de qué se hizo y a quién.
--  · chk_unotif_tipo += 'bloqueo_mora' (aviso de la campanita).
--
-- Aditiva e inerte: nada bloquea hasta que el cron corra con BLOQUEO_MORA_MODO=activo.

ALTER TABLE neura.proyectos
  ADD COLUMN IF NOT EXISTS acceso_suspendido_auto boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN neura.proyectos.acceso_suspendido_auto IS
  'true = el bloqueo lo puso la automatización de mora (se levanta solo al pagar).';

CREATE TABLE IF NOT EXISTS neura.bloqueo_mora_corridas (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id  uuid NOT NULL,
  fecha       date NOT NULL,
  tipo        text NOT NULL CHECK (tipo IN ('aviso', 'bloqueo')),
  modo        text NOT NULL CHECK (modo IN ('simulacion', 'activo')),
  detalle     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT bloqueo_mora_corridas_unica UNIQUE (empresa_id, fecha, tipo)
);

-- Solo la usa el servidor (service_role): RLS sin políticas y sin acceso de anon/authenticated.
ALTER TABLE neura.bloqueo_mora_corridas ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON neura.bloqueo_mora_corridas FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON neura.bloqueo_mora_corridas TO service_role;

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
      'gasto_solicitud', 'gasto_vencimiento',
      'bloqueo_mora'
    ));

  RAISE NOTICE 'neura: chk_unotif_tipo ampliado con bloqueo_mora.';
END $$;

-- Que PostgREST vea la columna y la tabla nuevas sin reiniciar nada.
SELECT pg_notify('pgrst', 'reload schema');
