-- Envío de pedidos de venta a Fastrax (solo schema neura).
--
-- Una fila por pedido que alguien mandó a Fastrax con el botón "Pedir a Fastrax". El ERP solo
-- deja la fila en 'pendiente'; el worker de Fastrax (que tiene las credenciales) la envía
-- (op 12), guarda el número de pedido de Fastrax y después sigue su estado (op 13).
-- Nada se envía solo: sin fila pendiente, el worker no manda nada.
--
-- Aditiva: tabla nueva, no toca datos existentes. La usa solo el servidor (conexión directa).

CREATE TABLE IF NOT EXISTS neura.pedido_fastrax_envios (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id        uuid NOT NULL,
  pedido_id         uuid NOT NULL REFERENCES neura.pedidos_venta(id) ON DELETE CASCADE,
  codigo            text NOT NULL,
  estado            text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'enviado', 'error')),
  fastrax_pedido_id bigint,
  sit_fastrax       int,
  intentos          int NOT NULL DEFAULT 0,
  ultimo_error      text,
  ultima_respuesta  jsonb,
  solicitado_por    uuid,
  solicitado_nombre text,
  solicitado_at     timestamptz NOT NULL DEFAULT now(),
  enviado_at        timestamptz,
  consultado_at     timestamptz,
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT pedido_fastrax_envios_uno_por_pedido UNIQUE (pedido_id),
  CONSTRAINT pedido_fastrax_envios_codigo_unico UNIQUE (codigo)
);

CREATE INDEX IF NOT EXISTS pedido_fastrax_envios_estado_idx ON neura.pedido_fastrax_envios (estado, updated_at);

COMMENT ON TABLE neura.pedido_fastrax_envios IS
  'Pedidos de venta enviados a Fastrax a pedido de un usuario: cola de envío, número de Fastrax y estado.';

ALTER TABLE neura.pedido_fastrax_envios ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON neura.pedido_fastrax_envios FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON neura.pedido_fastrax_envios TO service_role;
