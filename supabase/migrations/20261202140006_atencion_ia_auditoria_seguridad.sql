-- Fase 5.3 / I12: audit log de operaciones de seguridad (emisión/consumo
-- de assertions, bloqueos, denegaciones). Vive en schema institucional `neura`.
--
-- Fail-closed: si `neura` no existe, abortar (no debería pasar; 5.1.1 lo crea).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'neura') THEN
    RAISE EXCEPTION 'schema institucional `neura` ausente (migración 5.1.1 requerida)';
  END IF;
END$$;

CREATE TABLE IF NOT EXISTS neura.soporte_auditoria_seguridad (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id      uuid NOT NULL,
  actor_usuario_id uuid,
  accion          text NOT NULL,
  detalle         jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_sop_audit_empresa_created
  ON neura.soporte_auditoria_seguridad (empresa_id, created_at DESC);

CREATE INDEX IF NOT EXISTS ix_sop_audit_accion
  ON neura.soporte_auditoria_seguridad (accion);

COMMENT ON TABLE neura.soporte_auditoria_seguridad IS
  'Fase 5.3/I12: auditoría de emisión/consumo de assertions, bloqueos de identidad, scope mismatches, etc. Solo-append; nadie borra.';
