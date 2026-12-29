-- Presupuestos de venta (solo schema neura).
--
-- Un vendedor arma un presupuesto (cliente + productos + validez), lo manda en PDF o por WhatsApp
-- y, cuando el cliente acepta, lo pasa a pedido (Ventas → Pedidos) o lo cobra directo en caja.
-- El presupuesto es opcional: un pedido o una venta pueden nacer sin él.
--
-- Aditiva: tres tablas nuevas, no toca datos existentes. Las usa solo el servidor (conexión directa).

CREATE TABLE IF NOT EXISTS neura.presupuestos_venta (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id          uuid NOT NULL,
  numero              int NOT NULL,
  -- 'vencido' no se guarda: es un 'pendiente' con la validez pasada.
  estado              text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente', 'aceptado', 'rechazado', 'convertido')),
  cliente_id          uuid,
  cliente_nombre      text NOT NULL,
  cliente_telefono    text,
  cliente_email       text,
  cliente_documento   text,
  valido_hasta        date NOT NULL,
  subtotal            numeric(14,2) NOT NULL DEFAULT 0,
  total               numeric(14,2) NOT NULL DEFAULT 0,
  condiciones         text,
  notas_internas      text,
  vendedor_usuario_id uuid REFERENCES neura.usuarios(id) ON DELETE SET NULL,
  vendedor_nombre     text,
  created_by          uuid,
  usuario_nombre      text,
  enviado_at          timestamptz,
  rechazo_motivo      text,
  pedido_id           uuid REFERENCES neura.pedidos_venta(id) ON DELETE SET NULL,
  venta_id            uuid REFERENCES neura.ventas(id) ON DELETE SET NULL,
  idempotency_key     uuid,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT presupuestos_venta_numero_unico UNIQUE (empresa_id, numero),
  CONSTRAINT presupuestos_venta_idem_unico UNIQUE (idempotency_key)
);

CREATE TABLE IF NOT EXISTS neura.presupuesto_venta_items (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  presupuesto_id  uuid NOT NULL REFERENCES neura.presupuestos_venta(id) ON DELETE CASCADE,
  producto_id     uuid REFERENCES neura.productos(id) ON DELETE SET NULL,
  producto_nombre text NOT NULL,
  sku             text,
  cantidad        numeric(14,3) NOT NULL,
  precio_unitario numeric(14,2) NOT NULL,
  subtotal        numeric(14,2) NOT NULL,
  orden           int NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS neura.presupuesto_venta_eventos (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  presupuesto_id  uuid NOT NULL REFERENCES neura.presupuestos_venta(id) ON DELETE CASCADE,
  detalle         text NOT NULL,
  usuario_nombre  text,
  created_at      timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS presupuestos_venta_empresa_idx ON neura.presupuestos_venta (empresa_id, created_at DESC);
CREATE INDEX IF NOT EXISTS presupuestos_venta_pedido_idx ON neura.presupuestos_venta (pedido_id) WHERE pedido_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS presupuestos_venta_venta_idx ON neura.presupuestos_venta (venta_id) WHERE venta_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS presupuesto_venta_items_idx ON neura.presupuesto_venta_items (presupuesto_id);
CREATE INDEX IF NOT EXISTS presupuesto_venta_eventos_idx ON neura.presupuesto_venta_eventos (presupuesto_id, created_at);

COMMENT ON TABLE neura.presupuestos_venta IS 'Presupuestos de venta: opcionales, pasan a pedido (pedido_id) o se cobran en caja (venta_id).';

ALTER TABLE neura.presupuestos_venta ENABLE ROW LEVEL SECURITY;
ALTER TABLE neura.presupuesto_venta_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE neura.presupuesto_venta_eventos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON neura.presupuestos_venta, neura.presupuesto_venta_items, neura.presupuesto_venta_eventos FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON neura.presupuestos_venta, neura.presupuesto_venta_items, neura.presupuesto_venta_eventos TO service_role;
