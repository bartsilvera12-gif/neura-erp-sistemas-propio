-- ============================================================================
-- Gastos 2.0 — los gastos mensuales vencen un DÍA del mes (no una fecha puntual).
--
-- `dia_vencimiento` (1-31): día del mes en que vence. `fecha_vencimiento` pasa a ser
-- el PRÓXIMO vencimiento: el cron la corre al mes siguiente cuando ya pasó y rearma
-- el aviso, así avisa todos los meses. Si el mes no tiene ese día, usa el último.
--
-- Los mensuales que ya existen toman el día de su fecha de vencimiento actual.
-- SOLO schema `neura`. Aditivo. NOTIFY pgrst al final.
-- ============================================================================

ALTER TABLE neura.gastos
  ADD COLUMN IF NOT EXISTS dia_vencimiento smallint;

ALTER TABLE neura.gastos DROP CONSTRAINT IF EXISTS gastos_dia_vencimiento_chk;
ALTER TABLE neura.gastos ADD CONSTRAINT gastos_dia_vencimiento_chk
  CHECK (dia_vencimiento IS NULL OR dia_vencimiento BETWEEN 1 AND 31);

UPDATE neura.gastos
   SET dia_vencimiento = EXTRACT(day FROM fecha_vencimiento)::smallint
 WHERE recurrente = true AND fecha_vencimiento IS NOT NULL AND dia_vencimiento IS NULL
   AND estado IN ('borrador', 'aprobado');

SELECT pg_notify('pgrst', 'reload schema');
