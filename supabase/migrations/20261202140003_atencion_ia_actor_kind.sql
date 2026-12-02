-- =============================================================================
-- Atención IA — I3 (adaptado): actor_kind EN TABLA PARALELA DENTRO DE `neura`
--
-- PROBLEMA de compatibilidad con la propuesta original de V3:
-- `soporte_ticket_comentarios` y `soporte_ticket_historial` viven en LOS
-- SCHEMAS DE DATOS DE CADA EMPRESA (public / zentra_erp / neura /
-- er_<hash> / erp_<slug>), no sólo en `neura`. El pedido Fase 5.1 exige
-- "limitarse exclusivamente al schema institucional neura; no modificar
-- schemas de clientes".
--
-- SOLUCIÓN: tablas paralelas dentro de `neura` que indexan la metadata
-- `actor_kind` por (empresa_id, comentario_id) e (empresa_id, historial_id).
-- La app lee con un JOIN simple. Zero cambios en las tablas de clientes.
-- Zero riesgo de pisar historia.
--
-- **IMPORTANTE para preservar operativa**: NO se clasifican comentarios
-- históricos como "humano verificado" ni como ninguna otra identidad.
-- La tabla sólo se llena HACIA ADELANTE, cuando los nuevos handlers
-- escriban `actor_kind` al insertar. Lo histórico queda SIN clasificar
-- (NULL implícito, interpretable como "legacy / origen no determinado").
-- Esto cumple el punto 3 del pedido: "No clasificar automáticamente
-- comentarios históricos como autorizaciones humanas confiables".
-- =============================================================================

DO $$
DECLARE cat_sch text;
BEGIN
  SELECT n.nspname INTO cat_sch FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
    WHERE c.relname='usuarios' AND c.relkind='r'
    ORDER BY CASE n.nspname WHEN 'neura' THEN 1 WHEN 'zentra_erp' THEN 2 WHEN 'public' THEN 3 ELSE 4 END LIMIT 1;
  IF cat_sch IS NULL THEN RAISE EXCEPTION 'No se encontró schema institucional'; END IF;

  -- Metadata extendida por comentario. (empresa_id, comentario_id) PK
  -- compuesta porque el comentario_id es UUID GLOBALMENTE único (gen_random_uuid)
  -- pero formalmente vive en una tabla distinta por empresa — el par evita
  -- cualquier riesgo semántico ante futuros cambios del schema cliente.
  EXECUTE format($sql$
    CREATE TABLE IF NOT EXISTS %I.soporte_comentario_actor_kind (
      empresa_id      uuid NOT NULL REFERENCES %I.empresas(id),
      comentario_id   uuid NOT NULL,
      ticket_id       uuid NOT NULL,
      actor_kind      text NOT NULL CHECK (actor_kind IN ('humano','agente_atencion','agente_tecnico','cliente','sistema')),
      origen_agente   text,
      client_request_id text,
      created_at      timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id, comentario_id)
    )
  $sql$, cat_sch, cat_sch);
  EXECUTE format('CREATE INDEX IF NOT EXISTS ix_scak_ticket ON %I.soporte_comentario_actor_kind (empresa_id, ticket_id)', cat_sch);

  -- Metadata extendida para el historial del ticket.
  EXECUTE format($sql$
    CREATE TABLE IF NOT EXISTS %I.soporte_historial_actor_kind (
      empresa_id      uuid NOT NULL REFERENCES %I.empresas(id),
      historial_id    uuid NOT NULL,
      ticket_id       uuid NOT NULL,
      actor_kind      text NOT NULL CHECK (actor_kind IN ('humano','agente_atencion','agente_tecnico','cliente','sistema')),
      origen_agente   text,
      created_at      timestamptz NOT NULL DEFAULT now(),
      PRIMARY KEY (empresa_id, historial_id)
    )
  $sql$, cat_sch, cat_sch);

  -- Permisos.
  EXECUTE format('ALTER TABLE %I.soporte_comentario_actor_kind ENABLE ROW LEVEL SECURITY', cat_sch);
  EXECUTE format('ALTER TABLE %I.soporte_historial_actor_kind ENABLE ROW LEVEL SECURITY', cat_sch);
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE format('REVOKE ALL ON %I.soporte_comentario_actor_kind FROM anon', cat_sch);
    EXECUTE format('REVOKE ALL ON %I.soporte_historial_actor_kind  FROM anon', cat_sch);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE format('REVOKE ALL ON %I.soporte_comentario_actor_kind FROM authenticated', cat_sch);
    EXECUTE format('REVOKE ALL ON %I.soporte_historial_actor_kind  FROM authenticated', cat_sch);
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I.soporte_comentario_actor_kind TO service_role', cat_sch);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON %I.soporte_historial_actor_kind  TO service_role', cat_sch);
  END IF;
END $$;

-- ROLLBACK:
-- DO $$ DECLARE cat_sch text; BEGIN
--   SELECT n.nspname INTO cat_sch FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
--     WHERE c.relname='usuarios' AND c.relkind='r'
--     ORDER BY CASE n.nspname WHEN 'neura' THEN 1 WHEN 'zentra_erp' THEN 2 WHEN 'public' THEN 3 ELSE 4 END LIMIT 1;
--   EXECUTE format('DROP TABLE IF EXISTS %I.soporte_historial_actor_kind',  cat_sch);
--   EXECUTE format('DROP TABLE IF EXISTS %I.soporte_comentario_actor_kind', cat_sch);
-- END $$;
