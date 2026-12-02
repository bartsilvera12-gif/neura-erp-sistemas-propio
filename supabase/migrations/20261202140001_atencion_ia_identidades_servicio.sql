-- =============================================================================
-- Atención IA — I1: `soporte_identidades_servicio`
--
-- Objetivo: sustituir `user_metadata.agent_kind` (modificable por el propio
-- usuario via `supabase.auth.updateUser`) por una fuente server-side de
-- identidad. Un user del ERP (fila en usuarios) puede ser humano o agente;
-- su "kind" lo decide ESTA tabla, insertable sólo por service-role.
--
-- Ámbito: EXCLUSIVAMENTE schema institucional `neura` (catálogo). No toca
-- schemas de datos de clientes. No modifica PostgREST. No altera roles
-- existentes.
--
-- Datos preservados: ninguno existente. Es tabla nueva. Las apps que no
-- lean esta tabla siguen funcionando igual (comportamiento default: humano).
--
-- ROLLBACK (bloque comentado abajo).
-- =============================================================================

DO $$
DECLARE
  cat_sch text;
BEGIN
  -- Detectar schema institucional igual que el resto del ERP.
  SELECT n.nspname INTO cat_sch
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
  WHERE c.relname = 'usuarios' AND c.relkind = 'r'
  ORDER BY CASE n.nspname WHEN 'neura' THEN 1 WHEN 'zentra_erp' THEN 2 WHEN 'public' THEN 3 ELSE 4 END
  LIMIT 1;
  IF cat_sch IS NULL THEN RAISE EXCEPTION 'No se encontró schema institucional con tabla usuarios'; END IF;

  EXECUTE format($sql$
    CREATE TABLE IF NOT EXISTS %I.soporte_identidades_servicio (
      usuario_id    uuid PRIMARY KEY REFERENCES %I.usuarios(id) ON DELETE CASCADE,
      agent_kind    text NOT NULL CHECK (agent_kind IN ('agente_atencion','agente_tecnico','bot_interno')),
      empresa_id    uuid NOT NULL REFERENCES %I.empresas(id),
      activa        boolean NOT NULL DEFAULT true,
      rotada_at     timestamptz,
      created_at    timestamptz NOT NULL DEFAULT now(),
      notas         text
    )
  $sql$, cat_sch, cat_sch, cat_sch);

  EXECUTE format('CREATE INDEX IF NOT EXISTS ix_sis_empresa_activa ON %I.soporte_identidades_servicio (empresa_id, activa)', cat_sch);

  -- RLS: nadie lee ni escribe por default. Sólo service-role, vía API
  -- protegida. REVOKE explícito evita que anon/authenticated lean si algún
  -- cambio futuro habilitara acceso al schema por error.
  EXECUTE format('ALTER TABLE %I.soporte_identidades_servicio ENABLE ROW LEVEL SECURITY', cat_sch);
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE format('REVOKE ALL ON %I.soporte_identidades_servicio FROM anon', cat_sch);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE format('REVOKE ALL ON %I.soporte_identidades_servicio FROM authenticated', cat_sch);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I.soporte_identidades_servicio TO service_role', cat_sch);
  END IF;
END $$;

-- ROLLBACK (descomentar y correr en la DB para revertir; preserva FKs):
-- DO $$ DECLARE cat_sch text; BEGIN
--   SELECT n.nspname INTO cat_sch FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
--     WHERE c.relname='usuarios' AND c.relkind='r'
--     ORDER BY CASE n.nspname WHEN 'neura' THEN 1 WHEN 'zentra_erp' THEN 2 WHEN 'public' THEN 3 ELSE 4 END LIMIT 1;
--   EXECUTE format('DROP TABLE IF EXISTS %I.soporte_identidades_servicio', cat_sch);
-- END $$;
