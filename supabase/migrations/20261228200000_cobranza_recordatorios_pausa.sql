-- Recordatorios de cobranza: pausa configurable entre mensajes (solo schema neura). Aditiva.
ALTER TABLE neura.cobranza_recordatorios_config
  ADD COLUMN IF NOT EXISTS pausa_segundos smallint NOT NULL DEFAULT 3 CHECK (pausa_segundos BETWEEN 1 AND 60);
