-- Comisión del vendedor por cada venta de caja (solo schema neura).
--
-- Regla (Alan, 29-dic-2026): 3 % sobre todos los productos de la venta (sin el envío), y se
-- gana al cobrarse la venta en caja. Si la venta se anula, la comisión queda anulada.
-- Una fila por venta: sirve de registro (quién, cuánto, sobre qué base) y evita recalcular.
--
-- Aditiva: tabla nueva, no toca datos existentes. La usa solo el servidor (conexión directa),
-- así que no hace falta recargar PostgREST.

CREATE TABLE IF NOT EXISTS neura.comisiones_venta (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id          uuid NOT NULL,
  venta_id            uuid NOT NULL REFERENCES neura.ventas(id) ON DELETE CASCADE,
  pedido_id           uuid,
  vendedor_usuario_id uuid NOT NULL REFERENCES neura.usuarios(id),
  vendedor_nombre     text,
  base                numeric(14,2) NOT NULL CHECK (base >= 0),
  porcentaje          numeric(6,4)  NOT NULL CHECK (porcentaje >= 0 AND porcentaje <= 1),
  monto               numeric(14,2) NOT NULL CHECK (monto >= 0),
  estado              text NOT NULL DEFAULT 'vigente' CHECK (estado IN ('vigente', 'anulada')),
  anulada_at          timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT comisiones_venta_una_por_venta UNIQUE (venta_id)
);

CREATE INDEX IF NOT EXISTS comisiones_venta_empresa_fecha_idx ON neura.comisiones_venta (empresa_id, created_at);
CREATE INDEX IF NOT EXISTS comisiones_venta_vendedor_idx ON neura.comisiones_venta (vendedor_usuario_id, created_at);

COMMENT ON TABLE neura.comisiones_venta IS
  'Comisión del vendedor por venta de caja: 3 % de los productos (sin envío), ganada al cobrar.';

-- Solo la usa el servidor: RLS sin políticas y sin acceso de anon/authenticated.
ALTER TABLE neura.comisiones_venta ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON neura.comisiones_venta FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON neura.comisiones_venta TO service_role;
