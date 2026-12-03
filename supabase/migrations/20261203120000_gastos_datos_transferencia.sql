-- ============================================================================
-- Gastos 2.0 — datos para la transferencia.
--
-- Cuando el método de pago es "Transferencia", la solicitud puede llevar los
-- datos de la cuenta destino: banco, cuenta, titular, RUC o CI y alias.
-- Todos opcionales.
--
-- SOLO schema `neura`. Aditivo (columnas nullable). NOTIFY pgrst al final.
-- ============================================================================

ALTER TABLE neura.gastos
  ADD COLUMN IF NOT EXISTS transf_banco     text,
  ADD COLUMN IF NOT EXISTS transf_cuenta    text,
  ADD COLUMN IF NOT EXISTS transf_titular   text,
  ADD COLUMN IF NOT EXISTS transf_documento text,
  ADD COLUMN IF NOT EXISTS transf_alias     text;

SELECT pg_notify('pgrst', 'reload schema');
