-- Neura Market: el vendedor que atendió el pedido web, para la comisión del 3%
-- sobre productos de Fastrax (ver src/lib/fastrax/precio.ts). Nulo = sin vendedor.
ALTER TABLE neura_market.nm_pedidos
  ADD COLUMN IF NOT EXISTS vendedor_usuario_id uuid REFERENCES neura.usuarios(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS nm_pedidos_vendedor_idx ON neura_market.nm_pedidos (vendedor_usuario_id)
  WHERE vendedor_usuario_id IS NOT NULL;
