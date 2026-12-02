-- =============================================================================
-- Atención IA — I4 (Fase 5.1.1): preparacion_estado HARDCODED a `neura`
--
-- Tabla paralela. Default semántico: AUSENCIA de fila = `ejecutable` legacy
-- (los tickets existentes siguen siendo tomables por Neurita).
-- =============================================================================

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'neura') THEN
    RAISE EXCEPTION 'schema `neura` no existe — Atención IA requiere schema institucional neura';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'neura' AND c.relname = 'empresas' AND c.relkind = 'r'
  ) THEN
    RAISE EXCEPTION 'tabla `neura.empresas` no existe — precondición de I4';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'neura' AND c.relname = 'usuarios' AND c.relkind = 'r'
  ) THEN
    RAISE EXCEPTION 'tabla `neura.usuarios` no existe — precondición de I4';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS neura.soporte_ticket_preparacion (
  empresa_id         uuid NOT NULL REFERENCES neura.empresas(id),
  ticket_id          uuid NOT NULL,
  preparacion_estado text NOT NULL CHECK (preparacion_estado IN ('borrador','con_evidencias','validado','ejecutable')),
  created_by         uuid REFERENCES neura.usuarios(id),
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, ticket_id)
);
CREATE INDEX IF NOT EXISTS ix_stp_empresa_estado
  ON neura.soporte_ticket_preparacion (empresa_id, preparacion_estado);

ALTER TABLE neura.soporte_ticket_preparacion ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON neura.soporte_ticket_preparacion FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON neura.soporte_ticket_preparacion FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT SELECT, INSERT, UPDATE ON neura.soporte_ticket_preparacion TO service_role;
  END IF;
END $$;

-- ROLLBACK:
-- DROP TABLE IF EXISTS neura.soporte_ticket_preparacion;
