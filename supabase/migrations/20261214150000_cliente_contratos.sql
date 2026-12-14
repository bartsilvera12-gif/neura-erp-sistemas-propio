-- =============================================================================
-- Contratos del cliente (schema neura)
--
-- Archivos de contrato (firmados, anexos, renovaciones) que se cargan y se
-- descargan desde Gestión de clientes → Contratos. El archivo vive en el bucket
-- privado `clientes-contratos`; acá queda dónde está y quién y cuándo lo subió.
--
-- Sólo el schema `neura`. Aditiva e idempotente.
-- Solo API (service role): RLS sin políticas y sin acceso anon/authenticated.
-- =============================================================================

SET client_encoding = 'UTF8';
SET lock_timeout = '5s';

CREATE TABLE IF NOT EXISTS neura.cliente_contratos (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id      uuid NOT NULL,
  cliente_id      uuid NOT NULL REFERENCES neura.clientes(id) ON DELETE CASCADE,
  titulo          text NOT NULL CHECK (length(btrim(titulo)) > 0),
  archivo_path    text NOT NULL,
  archivo_nombre  text NOT NULL,
  archivo_mime    text,
  archivo_bytes   bigint,
  subido_by       uuid,
  subido_por      text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ix_cliente_contratos_cliente ON neura.cliente_contratos (empresa_id, cliente_id, created_at DESC);

ALTER TABLE neura.cliente_contratos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON neura.cliente_contratos FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON neura.cliente_contratos TO service_role;

NOTIFY pgrst, 'reload schema';