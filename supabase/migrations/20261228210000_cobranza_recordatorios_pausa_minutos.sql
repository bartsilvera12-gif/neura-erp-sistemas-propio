-- Recordatorios de cobranza: la pausa entre mensajes admite hasta 10 minutos (solo schema neura).
ALTER TABLE neura.cobranza_recordatorios_config DROP CONSTRAINT IF EXISTS cobranza_recordatorios_config_pausa_segundos_check;
ALTER TABLE neura.cobranza_recordatorios_config ADD CONSTRAINT cobranza_recordatorios_config_pausa_segundos_check CHECK (pausa_segundos BETWEEN 1 AND 600);
