-- ============================================================================
-- Gastos 2.0 — cliente asociado (opcional).
--
-- Una solicitud de gasto puede asociarse a un cliente, así el gasto también se ve
-- en la ficha de ese cliente. Si el cliente se borra, el gasto queda sin cliente.
--
-- SOLO schema `neura`. Aditivo (columna nullable). NOTIFY pgrst al final.
-- ============================================================================

ALTER TABLE neura.gastos
  ADD COLUMN IF NOT EXISTS cliente_id uuid REFERENCES neura.clientes(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS gastos_cliente_idx
  ON neura.gastos (empresa_id, cliente_id) WHERE cliente_id IS NOT NULL;

SELECT pg_notify('pgrst', 'reload schema');
