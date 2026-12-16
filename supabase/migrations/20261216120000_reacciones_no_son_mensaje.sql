-- Reacciones con emoji (WhatsApp por QR): NO son un mensaje nuevo del cliente.
-- Antes, cuando el cliente reaccionaba a la respuesta del asesor, el chat quedaba como
-- "el cliente escribió último" (Sin responder, reloj con llama, vista previa vacía "—") y
-- además le llegaba un aviso "Mensaje nuevo" al asesor. Solo neura. Idempotente.

CREATE OR REPLACE FUNCTION neura.bump_last_message_from_me()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  -- Las reacciones no cambian quién escribió último.
  IF NEW.message_type = 'reaction' THEN RETURN NEW; END IF;
  UPDATE neura.chat_conversations
     SET last_message_from_me = NEW.from_me
   WHERE id = NEW.conversation_id
     AND (last_message_at IS NULL OR NEW.created_at >= last_message_at);
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION neura.avisar_mensaje_de_cliente()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'neura', 'public', 'pg_temp'
AS $function$
      DECLARE
        v_agente  uuid;
        v_contact uuid;
        v_usuario uuid;
        v_nombre  text;
        v_texto   text;
      BEGIN
        -- Sólo lo que ESCRIBE el cliente. Lo que manda el equipo no se avisa.
        IF NEW.from_me IS TRUE THEN RETURN NEW; END IF;
        -- Una reacción con emoji no es un mensaje nuevo: no se avisa.
        IF NEW.message_type = 'reaction' THEN RETURN NEW; END IF;
        IF COALESCE(NEW.sender_type, 'contact') <> 'contact' THEN RETURN NEW; END IF;

        SELECT assigned_agent_id, contact_id INTO v_agente, v_contact
          FROM chat_conversations WHERE id = NEW.conversation_id;
        IF v_agente IS NULL THEN RETURN NEW; END IF;

        SELECT usuario_id INTO v_usuario FROM chat_agents WHERE id = v_agente;
        IF v_usuario IS NULL THEN RETURN NEW; END IF;

        SELECT COALESCE(NULLIF(TRIM(name), ''), phone_number) INTO v_nombre
          FROM chat_contacts WHERE id = v_contact;

        -- Un extracto corto: lo suficiente para decidir si hay que entrar.
        v_texto := NULLIF(TRIM(LEFT(REGEXP_REPLACE(COALESCE(NEW.content, ''), '\s+', ' ', 'g'), 90)), '');
        IF v_texto IS NULL THEN
          v_texto := CASE NEW.message_type
                       WHEN 'image' THEN 'Envió una imagen'
                       WHEN 'audio' THEN 'Envió un audio'
                       WHEN 'video' THEN 'Envió un video'
                       WHEN 'document' THEN 'Envió un archivo'
                       ELSE 'Mensaje nuevo'
                     END;
        END IF;

        INSERT INTO usuario_notificaciones
          (empresa_id, usuario_id, tipo, titulo, cuerpo, evento_id, agrupadas, metadata)
        VALUES (
          NEW.empresa_id, v_usuario, 'conversacion_mensaje',
          COALESCE(v_nombre, 'Un contacto'), v_texto,
          NEW.conversation_id, 1,
          jsonb_build_object('conversation_id', NEW.conversation_id)
        )
        ON CONFLICT (empresa_id, usuario_id, evento_id)
          WHERE tipo = 'conversacion_mensaje' AND leida_at IS NULL
        DO UPDATE SET
          -- Cinco mensajes seguidos son UNA conversación esperando respuesta.
          agrupadas  = usuario_notificaciones.agrupadas + 1,
          cuerpo     = EXCLUDED.cuerpo,
          created_at = now(),
          updated_at = now();

        RETURN NEW;
      EXCEPTION WHEN OTHERS THEN
        -- Perder un aviso es un problema; perder el mensaje del cliente, no se
        -- discute. Este trigger jamas puede voltear la entrada de un mensaje.
        RETURN NEW;
      END;
      $function$;

CREATE OR REPLACE FUNCTION neura.neura_inbox_awaiting_reply_since_batch(p_schema text, p_empresa_id uuid, p_conversation_ids uuid[])
 RETURNS TABLE(conversation_id uuid, awaiting_since timestamp with time zone, client_turn_since timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog'
AS $function$
DECLARE
  sch text := trim(both from coalesce(p_schema, ''));
BEGIN
  IF sch IS NULL OR sch = '' OR sch !~ '^(neura|zentra_erp|public|er_[0-9a-f]{32}|erp_[a-z0-9_]+)$' THEN
    RAISE EXCEPTION 'schema no permitido: %', p_schema;
  END IF;

  RETURN QUERY EXECUTE format(
    $q$
    WITH conv AS (SELECT unnest($1::uuid[]) AS id),
    last_contact AS (
      SELECT DISTINCT ON (m.conversation_id)
        m.conversation_id,
        m.created_at AS at
      FROM %I.chat_messages m
      INNER JOIN conv c ON c.id = m.conversation_id
      WHERE m.empresa_id = $2::uuid
        AND m.message_type IS DISTINCT FROM 'reaction'
        AND m.from_me = false
        AND lower(coalesce(m.sender_type, 'contact')) IN ('contact')
      ORDER BY m.conversation_id, m.created_at DESC
    ),
    last_human AS (
      SELECT m.conversation_id, max(m.created_at) AS at
      FROM %I.chat_messages m
      INNER JOIN conv c ON c.id = m.conversation_id
      WHERE m.empresa_id = $2::uuid
        AND m.message_type IS DISTINCT FROM 'reaction'
        AND m.from_me = true
        AND (
          lower(coalesce(m.sender_type, '')) = 'human'
          -- El aviso automático de "ticket creado" también es una respuesta nuestra.
          OR (lower(coalesce(m.sender_type, '')) = 'system' AND m.automation_source = 'ticket_creado')
        )
      GROUP BY m.conversation_id
    ),
    last_global AS (
      SELECT DISTINCT ON (m.conversation_id)
        m.conversation_id,
        m.from_me,
        m.created_at AS at
      FROM %I.chat_messages m
      INNER JOIN conv c ON c.id = m.conversation_id
      WHERE m.empresa_id = $2::uuid
        AND m.message_type IS DISTINCT FROM 'reaction'
      ORDER BY m.conversation_id, m.created_at DESC
    )
    SELECT
      conv.id AS conversation_id,
      CASE
        WHEN lc.at IS NOT NULL AND lc.at > coalesce(lh.at, '-infinity'::timestamptz) THEN lc.at
        ELSE NULL::timestamptz
      END AS awaiting_since,
      CASE
        WHEN lc.at IS NOT NULL AND lc.at > coalesce(lh.at, '-infinity'::timestamptz) THEN NULL::timestamptz
        WHEN lg.from_me IS TRUE THEN lg.at
        ELSE NULL::timestamptz
      END AS client_turn_since
    FROM conv
    LEFT JOIN last_contact lc ON lc.conversation_id = conv.id
    LEFT JOIN last_human lh ON lh.conversation_id = conv.id
    LEFT JOIN last_global lg ON lg.conversation_id = conv.id
    $q$,
    sch, sch, sch
  )
  USING p_conversation_ids, p_empresa_id;
END;
$function$;

-- Chats cuyo último "mensaje" era una reacción: se recalculan desde el último mensaje real.
WITH ultimo AS (
  SELECT DISTINCT ON (conversation_id) conversation_id, message_type
    FROM neura.chat_messages
   ORDER BY conversation_id, created_at DESC
), real AS (
  SELECT DISTINCT ON (conversation_id) conversation_id, from_me, created_at, content
    FROM neura.chat_messages
   WHERE message_type IS DISTINCT FROM 'reaction'
   ORDER BY conversation_id, created_at DESC
)
UPDATE neura.chat_conversations cv
   SET last_message_from_me = r.from_me,
       last_message_at = r.created_at,
       last_message_preview = left(coalesce(r.content, ''), 280),
       unread_count = CASE WHEN r.from_me THEN 0 ELSE cv.unread_count END
  FROM ultimo u
  JOIN real r USING (conversation_id)
 WHERE u.conversation_id = cv.id
   AND u.message_type = 'reaction';
