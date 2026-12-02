-- =============================================================================
-- Atención IA — I1 (Fase 5.1.1): `neura.soporte_identidades_servicio`
--
-- Ámbito EXCLUSIVO: schema `neura`. Si `neura` no existe o no contiene
-- `usuarios` + `empresas`, se aborta con error explícito. Cero fallback
-- dinámico a `zentra_erp` / `public`. Cero creación de objetos en otros
-- schemas (ni en rollback).
--
-- Rollback al pie (comentado).
-- =============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'neura') THEN
    RAISE EXCEPTION 'schema `neura` no existe — Atención IA requiere schema institucional neura';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'neura' AND c.relname = 'usuarios' AND c.relkind = 'r'
  ) THEN
    RAISE EXCEPTION 'tabla `neura.usuarios` no existe — precondición de I1';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'neura' AND c.relname = 'empresas' AND c.relkind = 'r'
  ) THEN
    RAISE EXCEPTION 'tabla `neura.empresas` no existe — precondición de I1';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS neura.soporte_identidades_servicio (
  usuario_id    uuid PRIMARY KEY REFERENCES neura.usuarios(id) ON DELETE CASCADE,
  agent_kind    text NOT NULL CHECK (agent_kind IN ('agente_atencion','agente_tecnico','bot_interno')),
  empresa_id    uuid NOT NULL REFERENCES neura.empresas(id),
  activa        boolean NOT NULL DEFAULT true,
  rotada_at     timestamptz,
  created_at    timestamptz NOT NULL DEFAULT now(),
  notas         text
);

CREATE INDEX IF NOT EXISTS ix_sis_empresa_activa
  ON neura.soporte_identidades_servicio (empresa_id, activa);

-- Permisos: SOLO service-role. anon / authenticated bloqueados.
ALTER TABLE neura.soporte_identidades_servicio ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON neura.soporte_identidades_servicio FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON neura.soporte_identidades_servicio FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON neura.soporte_identidades_servicio TO service_role;
  END IF;
END $$;

-- ROLLBACK (opera exclusivamente sobre neura):
-- DROP TABLE IF EXISTS neura.soporte_identidades_servicio;
