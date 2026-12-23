-- ============================================================================
-- Gastos 2.0 — delivery.
--
-- La solicitud de gasto puede marcar "Delivery" y definir el costo del envío.
-- `costo_envio` va siempre en guaraníes; NULL = el gasto no tiene delivery.
-- El costo ya está sumado en `total` (base, +10% si es internacional, + envío).
--
-- SOLO schema `neura`. Aditivo (columna nullable). NOTIFY pgrst al final.
-- ============================================================================

ALTER TABLE neura.gastos
  ADD COLUMN IF NOT EXISTS costo_envio numeric;

COMMENT ON COLUMN neura.gastos.costo_envio IS 'Costo del delivery en Gs (NULL = sin delivery). Ya incluido en total.';

SELECT pg_notify('pgrst', 'reload schema');
