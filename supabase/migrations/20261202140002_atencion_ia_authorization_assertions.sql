-- =============================================================================
-- Atención IA — I2 (Fase 5.1.1): assertions + consumptions — HARDCODED a `neura`
--
-- `ticket_id` queda como UUID sin FK (vive en los schemas de clientes); la
-- app valida pertenencia a `empresa_id` al firmar — nunca un agente puede
-- firmar sobre tickets de otra empresa porque el emisor del POST debe
-- probarlo server-side antes del INSERT.
-- =============================================================================

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'neura') THEN
    RAISE EXCEPTION 'schema `neura` no existe — Atención IA requiere schema institucional neura';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'neura' AND c.relname = 'empresas' AND c.relkind = 'r'
  ) THEN
    RAISE EXCEPTION 'tabla `neura.empresas` no existe — precondición de I2';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'neura' AND c.relname = 'usuarios' AND c.relkind = 'r'
  ) THEN
    RAISE EXCEPTION 'tabla `neura.usuarios` no existe — precondición de I2';
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS neura.soporte_authorization_assertions (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id              uuid NOT NULL REFERENCES neura.empresas(id),
  ticket_id               uuid NOT NULL,                         -- soft FK: vive en schema de cliente
  usuario_autorizante_id  uuid NOT NULL REFERENCES neura.usuarios(id),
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
);

CREATE INDEX IF NOT EXISTS ix_assertions_ticket_action
  ON neura.soporte_authorization_assertions (ticket_id, action);
CREATE INDEX IF NOT EXISTS ix_assertions_empresa_time
  ON neura.soporte_authorization_assertions (empresa_id, issued_at DESC);
CREATE INDEX IF NOT EXISTS ix_assertions_expires_at
  ON neura.soporte_authorization_assertions (expires_at);

-- Consumptions: 1 sola por assertion (UNIQUE).
-- NOTA: la atomicidad E2E depende de que la app INSERT consumption y la
-- acción privilegiada se ejecuten dentro de la MISMA TRANSACCIÓN. Ver
-- docs/ATENCION_IA_CONSUMO_ATOMICO.md.
CREATE TABLE IF NOT EXISTS neura.soporte_authorization_consumptions (
  assertion_id    uuid PRIMARY KEY REFERENCES neura.soporte_authorization_assertions(id) ON DELETE CASCADE,
  consumed_at     timestamptz NOT NULL DEFAULT now(),
  consumed_by     uuid NOT NULL REFERENCES neura.usuarios(id),
  result          text NOT NULL CHECK (result IN ('success','failure')),
  outcome_detail  jsonb
);

ALTER TABLE neura.soporte_authorization_assertions ENABLE ROW LEVEL SECURITY;
ALTER TABLE neura.soporte_authorization_consumptions ENABLE ROW LEVEL SECURITY;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE ALL ON neura.soporte_authorization_assertions FROM anon;
    REVOKE ALL ON neura.soporte_authorization_consumptions FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    REVOKE ALL ON neura.soporte_authorization_assertions FROM authenticated;
    REVOKE ALL ON neura.soporte_authorization_consumptions FROM authenticated;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON neura.soporte_authorization_assertions TO service_role;
    GRANT SELECT, INSERT                 ON neura.soporte_authorization_consumptions TO service_role;
  END IF;
END $$;

-- ROLLBACK:
-- DROP TABLE IF EXISTS neura.soporte_authorization_consumptions;
-- DROP TABLE IF EXISTS neura.soporte_authorization_assertions;
