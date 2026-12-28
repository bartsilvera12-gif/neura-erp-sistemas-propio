-- Recordatorios de cobranza por WhatsApp (solo schema neura) — FASE 1: configuración.
--
--  · cobranza_recordatorios_config: una fila por empresa con los días de aviso, la hora,
--    los datos de pago, la firma y el texto de cada aviso.
--  · cobranza_recordatorio_destinos: a quién se le escribe por cliente cuando NO es el
--    contacto principal de la ficha (un contacto adicional, un grupo de WhatsApp o nadie).
--
-- Aditiva e inerte: en esta fase no existe ningún envío. `envio_activo` nace en false y
-- nada del sistema lo lee todavía para enviar. Las dos tablas las usa solo el servidor por
-- conexión directa (no pasan por la API), por eso no hace falta recargar PostgREST.

CREATE TABLE IF NOT EXISTS neura.cobranza_recordatorios_config (
  empresa_id         uuid PRIMARY KEY,
  envio_activo       boolean NOT NULL DEFAULT false,
  dia_emision        smallint NOT NULL DEFAULT 1  CHECK (dia_emision BETWEEN 1 AND 28),
  dia_recordatorio   smallint NOT NULL DEFAULT 8  CHECK (dia_recordatorio BETWEEN 1 AND 28),
  avisar_vencimiento boolean NOT NULL DEFAULT true,
  dia_aviso_corte    smallint NOT NULL DEFAULT 12 CHECK (dia_aviso_corte BETWEEN 1 AND 28),
  hora_envio         time NOT NULL DEFAULT '09:00',
  datos_pago         text NOT NULL DEFAULT '',
  firma              text NOT NULL DEFAULT '',
  texto_emision      text NOT NULL DEFAULT '',
  texto_recordatorio text NOT NULL DEFAULT '',
  texto_vencimiento  text NOT NULL DEFAULT '',
  texto_mora         text NOT NULL DEFAULT '',
  updated_at         timestamptz NOT NULL DEFAULT now(),
  updated_by         uuid,
  updated_by_nombre  text
);

CREATE TABLE IF NOT EXISTS neura.cobranza_recordatorio_destinos (
  empresa_id        uuid NOT NULL,
  cliente_id        uuid NOT NULL,
  destino           text NOT NULL CHECK (destino IN ('contacto', 'grupo', 'no_enviar')),
  contacto_id       uuid,   -- neura.cliente_contactos.id  (destino = 'contacto')
  chat_contact_id   uuid,   -- neura.chat_contacts.id      (destino = 'grupo')
  updated_at        timestamptz NOT NULL DEFAULT now(),
  updated_by        uuid,
  updated_by_nombre text,
  PRIMARY KEY (empresa_id, cliente_id),
  CONSTRAINT cobranza_recordatorio_destinos_ref CHECK (
    (destino = 'contacto' AND contacto_id IS NOT NULL) OR
    (destino = 'grupo' AND chat_contact_id IS NOT NULL) OR
    destino = 'no_enviar'
  )
);

-- Solo las usa el servidor: RLS sin políticas y sin acceso de anon/authenticated.
ALTER TABLE neura.cobranza_recordatorios_config ENABLE ROW LEVEL SECURITY;
ALTER TABLE neura.cobranza_recordatorio_destinos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON neura.cobranza_recordatorios_config, neura.cobranza_recordatorio_destinos FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON neura.cobranza_recordatorios_config, neura.cobranza_recordatorio_destinos TO service_role;

-- Destinos acordados con el negocio (28-dic-2026), empresa neura.
--  · Tradexpar → grupo de WhatsApp "Distribuidora Tradexpar".
--  · Charme, Dyma, Magistrados, Jepuru Car y Juan Carlos Araujo → su contacto adicional.
INSERT INTO neura.cobranza_recordatorio_destinos (empresa_id, cliente_id, destino, chat_contact_id, updated_by_nombre)
SELECT c.empresa_id, c.id, 'grupo', k.id, 'Carga inicial'
  FROM neura.clientes c
  JOIN neura.chat_contacts k ON k.empresa_id = c.empresa_id AND k.wa_jid = '120363425155950362@g.us'
 WHERE c.id = '3bd8e941-1806-4983-b4ef-32bba08dcd23'
ON CONFLICT (empresa_id, cliente_id) DO NOTHING;

INSERT INTO neura.cobranza_recordatorio_destinos (empresa_id, cliente_id, destino, contacto_id, updated_by_nombre)
SELECT c.empresa_id, c.id, 'contacto', (SELECT k.id FROM neura.cliente_contactos k WHERE k.cliente_id = c.id ORDER BY k.created_at LIMIT 1), 'Carga inicial'
  FROM neura.clientes c
 WHERE c.empresa_id = '9fd29108-4b0f-4faf-9eee-c509f6227d47' AND c.deleted_at IS NULL
   AND (c.empresa ILIKE 'CHARME' OR c.empresa ILIKE 'DYMA S.A.%' OR c.empresa ILIKE 'ASOCIACION DE MAGISTRADOS%'
        OR c.empresa ILIKE 'JEPURU CAR%' OR c.nombre ILIKE 'JUAN CARLOS ARAUJO%')
   AND EXISTS (SELECT 1 FROM neura.cliente_contactos k WHERE k.cliente_id = c.id)
ON CONFLICT (empresa_id, cliente_id) DO NOTHING;
