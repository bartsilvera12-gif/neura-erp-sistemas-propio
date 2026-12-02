-- =============================================================================
-- Atención IA — I5 (Fase 5.1.1): request dedupe con AISLAMIENTO POR
--                                 EMPRESA + ACTOR + HASH DEL PAYLOAD
--
-- CAMBIOS vs 5.1:
--   · PK compuesta (empresa_id, actor_usuario_id, method, endpoint,
--     client_request_id) en lugar de PK solamente client_request_id.
--     → Una misma client_request_id de otra empresa / actor NUNCA
--        devuelve la respuesta guardada.
--   · Columna `payload_hash` + CHECK en la app: si la misma clave viene
--     con payload distinto → 409 Conflict, nunca devolver la respuesta
--     anterior.
--   · `response_status` + `response_body` siguen igual.
--   · Hardcoded a schema `neura`.
-- =============================================================================

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'neura') THEN
    RAISE EXCEPTION 'schema `neura` no existe — Atención IA requiere schema institucional neura';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'neura' AND c.relname = 'empresas' AND c.relkind = 'r'
  ) THEN
    RAISE EXCEPTION 'tabla `neura.empresas` no existe — precondición de I5';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'neura' AND c.relname = 'usuarios' AND c.relkind = 'r'
  ) THEN
    RAISE EXCEPTION 'tabla `neura.usuarios` no existe — precondición de I5';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS neura.soporte_request_dedupe (
  empresa_id        uuid NOT NULL REFERENCES neura.empresas(id),
  actor_usuario_id  uuid NOT NULL REFERENCES neura.usuarios(id),
  method            text NOT NULL,
  endpoint          text NOT NULL,
  client_request_id text NOT NULL,
  payload_hash      text NOT NULL,
  response_status   integer NOT NULL,
  response_body     jsonb NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  expires_at        timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  PRIMARY KEY (empresa_id, actor_usuario_id, method, endpoint, client_request_id)
);
CREATE INDEX IF NOT EXISTS ix_srd_expires ON neura.soporte_request_dedupe (expires_at);

ALTER TABLE neura.soporte_request_dedupe ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON neura.soporte_request_dedupe FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON neura.soporte_request_dedupe FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT SELECT, INSERT, DELETE ON neura.soporte_request_dedupe TO service_role;
  END IF;
END $$;

-- Contrato operacional (ver docs/ATENCION_IA_IDEMPOTENCIA.md):
--  1. App calcula `payload_hash = sha256(canonical_json(body))` en la
--     request entrante.
--  2. App hace SELECT por PK + payload_hash dentro de la MISMA transacción
--     donde ejecutará la operación real.
--  3. Si MATCH exacto (misma PK + mismo payload_hash) → devuelve response
--     guardada (idempotent replay).
--  4. Si HAY fila con misma PK pero DIFERENTE payload_hash → aborta con
--     409 Conflict `code=idempotency_conflict`. **NUNCA devuelve la
--     response anterior**.
--  5. Si no hay fila → ejecuta la operación en la MISMA TX y persiste
--     (empresa_id, actor_usuario_id, method, endpoint, client_request_id,
--      payload_hash, response_status, response_body).
--  6. Si el servicio falla en 3xx/4xx/5xx, SE PERSISTE igual el result
--     para que un reintento idempotente devuelva el mismo error.
--  7. Un job diario borra `WHERE expires_at < now()`.

-- ROLLBACK:
-- DROP TABLE IF EXISTS neura.soporte_request_dedupe;
