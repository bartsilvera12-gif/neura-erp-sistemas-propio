-- Aviso de la campanita para el controlador diario de Fastrax (solo schema neura).
--  · chk_unotif_tipo += 'fastrax_control'
-- Aditiva: no cambia ninguna fila ni agrega columnas (no hace falta recargar PostgREST).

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
    RAISE NOTICE 'El rol actual no es miembro de supabase_admin; el CHECK queda sin ampliar.';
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
      'bloqueo_mora',
      'fastrax_control'
    ));

  RAISE NOTICE 'neura: chk_unotif_tipo ampliado con fastrax_control.';
END $$;
