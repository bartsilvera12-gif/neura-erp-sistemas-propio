-- Recordatorios de cobranza: envío real (solo schema neura).
--  · config.activo_desde: primer día en que se envía de verdad (antes solo se anota).
--  · envios: a dónde se mandó, cuándo y el id del mensaje; estados 'pendiente' y 'enviando'.
-- Aditiva sobre tablas propias de la función. No hace falta recargar PostgREST.

ALTER TABLE neura.cobranza_recordatorios_config ADD COLUMN IF NOT EXISTS activo_desde date;

ALTER TABLE neura.cobranza_recordatorio_envios
  ADD COLUMN IF NOT EXISTS jid text,
  ADD COLUMN IF NOT EXISTS enviado_at timestamptz,
  ADD COLUMN IF NOT EXISTS wa_message_id text;

ALTER TABLE neura.cobranza_recordatorio_envios DROP CONSTRAINT IF EXISTS cobranza_recordatorio_envios_estado_check;
ALTER TABLE neura.cobranza_recordatorio_envios ADD CONSTRAINT cobranza_recordatorio_envios_estado_check
  CHECK (estado IN ('simulado', 'omitido', 'pendiente', 'enviando', 'enviado', 'error'));