-- =============================================================================
-- Atención IA — I4 (adaptado): preparacion_estado EN TABLA PARALELA
--
-- Mismo diseño que I3: NO se agrega columna a `soporte_tickets` (vive en
-- schemas de clientes). En su lugar, tabla paralela en `neura` indexada
-- por (empresa_id, ticket_id).
--
-- Default semántico: **AUSENCIA de fila = 'ejecutable' legacy**.
-- Es decir: los tickets EXISTENTES se consideran ejecutables (el gate
-- de preparación sólo aplica cuando la app explícitamente escribe una
-- fila con estado 'borrador'/'con_evidencias'/'validado'). Esto preserva
-- 100 % la operativa actual — Neurita sigue viendo exactamente los
-- mismos tickets que hoy.
--
-- Cuando Atención IA empiece a crear tickets por el flujo nuevo (fase
-- futura, con autorización), insertará aquí el estado 'borrador' en
-- cada carga-rápida y lo subirá a 'ejecutable' sólo cuando esté completo.
-- Entonces el ERP (I13 futuro) filtrará los no-ejecutables del
-- `?mios=1` de Neurita.
-- =============================================================================

DO $$
DECLARE cat_sch text;
BEGIN
  SELECT n.nspname INTO cat_sch FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE c.relname='usuarios' AND c.relkind='r'
    ORDER BY CASE n.nspname WHEN 'neura' THEN 1 WHEN 'zentra_erp' THEN 2 WHEN 'public' THEN 3 ELSE 4 END LIMIT 1;
  IF cat_sch IS NULL THEN RAISE EXCEPTION 'No se encontró schema institucional'; END IF;

  EXECUTE format($sql$
    CREATE TABLE IF NOT EXISTS %I.soporte_ticket_preparacion (
      empresa_id       uuid NOT NULL REFERENCES %I.empresas(id),
      ticket_id        uuid NOT NULL,
      preparacion_estado text NOT NULL CHECK (preparacion_estado IN ('borrador','con_evidencias','validado','ejecutable')),
      created_by       uuid REFERENCES %I.usuarios(id),
      created_at       timestamptz NOT NULL DEFAULT now(),
      updated_at       timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id, ticket_id)
    )
  $sql$, cat_sch, cat_sch, cat_sch);

  EXECUTE format('CREATE INDEX IF NOT EXISTS ix_stp_empresa_estado ON %I.soporte_ticket_preparacion (empresa_id, preparacion_estado)', cat_sch);

  EXECUTE format('ALTER TABLE %I.soporte_ticket_preparacion ENABLE ROW LEVEL SECURITY', cat_sch);
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE format('REVOKE ALL ON %I.soporte_ticket_preparacion FROM anon', cat_sch);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE format('REVOKE ALL ON %I.soporte_ticket_preparacion FROM authenticated', cat_sch);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I.soporte_ticket_preparacion TO service_role', cat_sch);
  END IF;
END $$;

-- ROLLBACK:
-- DO $$ DECLARE cat_sch text; BEGIN
--   SELECT n.nspname INTO cat_sch FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
--     WHERE c.relname='usuarios' AND c.relkind='r'
--     ORDER BY CASE n.nspname WHEN 'neura' THEN 1 WHEN 'zentra_erp' THEN 2 WHEN 'public' THEN 3 ELSE 4 END LIMIT 1;
--   EXECUTE format('DROP TABLE IF EXISTS %I.soporte_ticket_preparacion', cat_sch);
-- END $$;
