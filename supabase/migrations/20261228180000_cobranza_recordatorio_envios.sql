-- Recordatorios de cobranza: registro de la corrida diaria (solo schema neura).
--
-- Una fila por (día, aviso, cliente). En esta fase el estado es siempre 'simulado' (se le
-- habría enviado) u 'omitido' (no, con el motivo): el sistema todavía no envía nada.
-- Aditiva. La usa solo el servidor por conexión directa: no hace falta recargar PostgREST.

CREATE TABLE IF NOT EXISTS neura.cobranza_recordatorio_envios (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id  uuid NOT NULL,
  fecha       date NOT NULL,
  tipo        text NOT NULL CHECK (tipo IN ('emision', 'recordatorio', 'vencimiento', 'mora')),
  cliente_id  uuid NOT NULL,
  cliente     text NOT NULL DEFAULT '',
  destino     text NOT NULL DEFAULT '',
  telefono    text,
  total       numeric NOT NULL DEFAULT 0,
  cuotas      smallint NOT NULL DEFAULT 0,
  estado      text NOT NULL CHECK (estado IN ('simulado', 'omitido', 'enviado', 'error')),
  motivo      text,
  mensaje     text NOT NULL DEFAULT '',
  created_at  timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empresa_id, fecha, tipo, cliente_id)
);

ALTER TABLE neura.cobranza_recordatorio_envios ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON neura.cobranza_recordatorio_envios FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON neura.cobranza_recordatorio_envios TO service_role;