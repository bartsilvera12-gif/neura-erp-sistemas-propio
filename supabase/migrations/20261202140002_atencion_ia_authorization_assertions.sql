-- =============================================================================
-- Atención IA — I2: autorizaciones humanas verificables + consumo atómico
--
-- Dos tablas:
--  · `soporte_authorization_assertions` — 10 campos obligatorios (ver
--    SECURITY_V3.md §2.1). Firma HMAC calculada por la app con secreto
--    INDEPENDIENTE del JWT secret de Supabase (SOPORTE_ASSERTION_HMAC_KEY).
--  · `soporte_authorization_consumptions` — append-only; UNIQUE por
--    assertion_id garantiza "una sola vez" (consume + ejecución deben ir
--    dentro de la misma TX de la app para atomicidad).
--
-- Ámbito: EXCLUSIVAMENTE schema institucional `neura`. El `ticket_id`
-- queda como uuid SIN FK a la tabla soporte_tickets (que vive en schemas
-- de clientes). La app valida la existencia del ticket en su empresa
-- antes de firmar — esto preserva el principio "no modificar schemas de
-- clientes" del pedido Fase 5.1.
--
-- Rollback al final.
-- =============================================================================

DO $$
DECLARE cat_sch text;
BEGIN
  SELECT n.nspname INTO cat_sch FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE c.relname='usuarios' AND c.relkind='r'
    ORDER BY CASE n.nspname WHEN 'neura' THEN 1 WHEN 'zentra_erp' THEN 2 WHEN 'public' THEN 3 ELSE 4 END LIMIT 1;
  IF cat_sch IS NULL THEN RAISE EXCEPTION 'No se encontró schema institucional'; END IF;

  EXECUTE format($sql$
    CREATE TABLE IF NOT EXISTS %I.soporte_authorization_assertions (
      id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      empresa_id              uuid NOT NULL REFERENCES %I.empresas(id),
      ticket_id               uuid NOT NULL,                      -- FK soft: vive en schema de cliente
      usuario_autorizante_id  uuid NOT NULL REFERENCES %I.usuarios(id),
      action                  text NOT NULL CHECK (action IN (
                                'cerrar_ticket_sin_verificacion',
                                'cancelar_ticket',
                                'reasignar',
                                'ejecutar_comando',
                                'publicar_cambio',
                                'corregir_datos_masivo',
                                'cambiar_estructura',
                                'cambiar_variable_servidor'
                              )),
      scope                   jsonb NOT NULL DEFAULT '{}'::jsonb,
      issued_at               timestamptz NOT NULL DEFAULT now(),
      expires_at              timestamptz NOT NULL,
      nonce                   text NOT NULL,
      signature               text NOT NULL,
      CONSTRAINT chk_assertion_expires CHECK (expires_at > issued_at),
      CONSTRAINT uq_assertion_nonce UNIQUE (nonce)
    )
  $sql$, cat_sch, cat_sch, cat_sch);

  EXECUTE format('CREATE INDEX IF NOT EXISTS ix_assertions_ticket_action ON %I.soporte_authorization_assertions (ticket_id, action)', cat_sch);
  EXECUTE format('CREATE INDEX IF NOT EXISTS ix_assertions_empresa_time  ON %I.soporte_authorization_assertions (empresa_id, issued_at DESC)', cat_sch);
  EXECUTE format('CREATE INDEX IF NOT EXISTS ix_assertions_expires_at    ON %I.soporte_authorization_assertions (expires_at)', cat_sch);

  -- Consumptions: una sola por assertion.
  EXECUTE format($sql$
    CREATE TABLE IF NOT EXISTS %I.soporte_authorization_consumptions (
      assertion_id    uuid PRIMARY KEY REFERENCES %I.soporte_authorization_assertions(id) ON DELETE CASCADE,
      consumed_at     timestamptz NOT NULL DEFAULT now(),
      consumed_by     uuid NOT NULL REFERENCES %I.usuarios(id),
      result          text NOT NULL CHECK (result IN ('success','failure')),
      outcome_detail  jsonb
    )
  $sql$, cat_sch, cat_sch, cat_sch);

  -- Permisos: sólo service-role. anon/authenticated bloqueados.
  EXECUTE format('ALTER TABLE %I.soporte_authorization_assertions ENABLE ROW LEVEL SECURITY', cat_sch);
  EXECUTE format('ALTER TABLE %I.soporte_authorization_consumptions ENABLE ROW LEVEL SECURITY', cat_sch);
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE format('REVOKE ALL ON %I.soporte_authorization_assertions FROM anon', cat_sch);
    EXECUTE format('REVOKE ALL ON %I.soporte_authorization_consumptions FROM anon', cat_sch);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE format('REVOKE ALL ON %I.soporte_authorization_assertions FROM authenticated', cat_sch);
    EXECUTE format('REVOKE ALL ON %I.soporte_authorization_consumptions FROM authenticated', cat_sch);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I.soporte_authorization_assertions TO service_role', cat_sch);
    EXECUTE format('GRANT SELECT, INSERT                 ON %I.soporte_authorization_consumptions TO service_role', cat_sch);
  END IF;
END $$;

-- ROLLBACK:
-- DO $$ DECLARE cat_sch text; BEGIN
--   SELECT n.nspname INTO cat_sch FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
--     WHERE c.relname='usuarios' AND c.relkind='r'
--     ORDER BY CASE n.nspname WHEN 'neura' THEN 1 WHEN 'zentra_erp' THEN 2 WHEN 'public' THEN 3 ELSE 4 END LIMIT 1;
--   EXECUTE format('DROP TABLE IF EXISTS %I.soporte_authorization_consumptions', cat_sch);
--   EXECUTE format('DROP TABLE IF EXISTS %I.soporte_authorization_assertions', cat_sch);
-- END $$;
