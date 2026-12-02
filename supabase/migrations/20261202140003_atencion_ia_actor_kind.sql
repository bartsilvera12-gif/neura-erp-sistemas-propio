-- =============================================================================
-- Atención IA — I3 (Fase 5.1.1): actor_kind HARDCODED a `neura`
--
-- Tablas paralelas en `neura` (no modifican schemas de clientes). Sólo se
-- llenan HACIA ADELANTE — comentarios/historial LEGACY quedan sin
-- clasificar (ausencia de fila ≠ humano verificado).
-- =============================================================================

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'neura') THEN
    RAISE EXCEPTION 'schema `neura` no existe — Atención IA requiere schema institucional neura';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'neura' AND c.relname = 'empresas' AND c.relkind = 'r'
  ) THEN
    RAISE EXCEPTION 'tabla `neura.empresas` no existe — precondición de I3';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS neura.soporte_comentario_actor_kind (
  empresa_id         uuid NOT NULL REFERENCES neura.empresas(id),
  comentario_id      uuid NOT NULL,
  ticket_id          uuid NOT NULL,
  actor_kind         text NOT NULL CHECK (actor_kind IN ('humano','agente_atencion','agente_tecnico','cliente','sistema')),
  origen_agente      text,
  client_request_id  text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, comentario_id)
);
CREATE INDEX IF NOT EXISTS ix_scak_ticket ON neura.soporte_comentario_actor_kind (empresa_id, ticket_id);

CREATE TABLE IF NOT EXISTS neura.soporte_historial_actor_kind (
  empresa_id      uuid NOT NULL REFERENCES neura.empresas(id),
  historial_id    uuid NOT NULL,
  ticket_id       uuid NOT NULL,
  actor_kind      text NOT NULL CHECK (actor_kind IN ('humano','agente_atencion','agente_tecnico','cliente','sistema')),
  origen_agente   text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, historial_id)
);

ALTER TABLE neura.soporte_comentario_actor_kind ENABLE ROW LEVEL SECURITY;
ALTER TABLE neura.soporte_historial_actor_kind  ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON neura.soporte_comentario_actor_kind FROM anon;
    REVOKE ALL ON neura.soporte_historial_actor_kind  FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON neura.soporte_comentario_actor_kind FROM authenticated;
    REVOKE ALL ON neura.soporte_historial_actor_kind  FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT SELECT, INSERT, UPDATE ON neura.soporte_comentario_actor_kind TO service_role;
    GRANT SELECT, INSERT, UPDATE ON neura.soporte_historial_actor_kind  TO service_role;
  END IF;
END $$;

-- ROLLBACK:
-- DROP TABLE IF EXISTS neura.soporte_historial_actor_kind;
-- DROP TABLE IF EXISTS neura.soporte_comentario_actor_kind;
