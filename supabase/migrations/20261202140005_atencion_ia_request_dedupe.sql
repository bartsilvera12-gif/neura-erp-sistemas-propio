-- =============================================================================
-- Atención IA — I5: idempotencia server-side (soporte_request_dedupe)
--
-- Permite que un POST/PATCH con `client_request_id` del adaptador se
-- resuelva SIEMPRE con la misma response, incluso si el cliente no
-- recibió la primera respuesta (timeout + reintento).
--
-- Ámbito: `neura` exclusivamente. El dedupe es una capa delante de los
-- handlers; no toca tablas de clientes.
--
-- expires_at con default 24h, job de cleanup externo borra rows viejos.
-- No se preserva ni migra nada histórico — tabla nueva.
-- =============================================================================

DO $$
DECLARE cat_sch text;
BEGIN
  SELECT n.nspname INTO cat_sch FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE c.relname='usuarios' AND c.relkind='r'
    ORDER BY CASE n.nspname WHEN 'neura' THEN 1 WHEN 'zentra_erp' THEN 2 WHEN 'public' THEN 3 ELSE 4 END LIMIT 1;
  IF cat_sch IS NULL THEN RAISE EXCEPTION 'No se encontró schema institucional'; END IF;

  EXECUTE format($sql$
    CREATE TABLE IF NOT EXISTS %I.soporte_request_dedupe (
      client_request_id text PRIMARY KEY,
      empresa_id        uuid NOT NULL REFERENCES %I.empresas(id),
      endpoint          text NOT NULL,
      method            text NOT NULL,
      response_status   integer NOT NULL,
      response_body     jsonb NOT NULL,
      created_at        timestamptz NOT NULL DEFAULT now(),
      expires_at        timestamptz NOT NULL DEFAULT now() + interval '24 hours'
    )
  $sql$, cat_sch, cat_sch);
  EXECUTE format('CREATE INDEX IF NOT EXISTS ix_dedupe_expires ON %I.soporte_request_dedupe (expires_at)', cat_sch);

  EXECUTE format('ALTER TABLE %I.soporte_request_dedupe ENABLE ROW LEVEL SECURITY', cat_sch);
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE format('REVOKE ALL ON %I.soporte_request_dedupe FROM anon', cat_sch);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE format('REVOKE ALL ON %I.soporte_request_dedupe FROM authenticated', cat_sch);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE format('GRANT SELECT, INSERT, DELETE ON %I.soporte_request_dedupe TO service_role', cat_sch);
  END IF;
END $$;

-- ROLLBACK:
-- DO $$ DECLARE cat_sch text; BEGIN
--   SELECT n.nspname INTO cat_sch FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
--     WHERE c.relname='usuarios' AND c.relkind='r'
--     ORDER BY CASE n.nspname WHEN 'neura' THEN 1 WHEN 'zentra_erp' THEN 2 WHEN 'public' THEN 3 ELSE 4 END LIMIT 1;
--   EXECUTE format('DROP TABLE IF EXISTS %I.soporte_request_dedupe', cat_sch);
-- END $$;
