/**
 * Webhook de entrada del canal WhatsApp QR (Baileys).
 *
 * Lo llama el "puente" (servicio Baileys aislado, ej. contenedor Coolify) cuando
 * llega un mensaje al número vinculado. Reusa la maquinaria omnicanal existente:
 *   - `saveIncomingMessage`  → contacto + conversación + mensaje (schema del tenant,
 *      vía shim PG para schemas no expuestos como `neura`).
 *   - Contact Center V1       → ventana 24h + asignación por equidad (misma RPC que YCloud).
 *
 * Seguridad: header `x-bridge-secret` debe coincidir con `BAILEYS_BRIDGE_SECRET`.
 *
 * Cuerpo esperado (JSON):
 *   { channelId, empresaId, fromDigits, fromPhone?, waMessageId, messageKind,
 *     text?, pushName?, hasMedia?, timestamp? }
 *
 * Para media (foto/video/audio/doc/sticker): el bridge llama a /inbound con
 * este JSON (el mensaje queda con placeholder "[imagen]" / "[video]" / ...),
 * y después sube el archivo por multipart a /inbound/media con el mismo
 * waMessageId. Ese segundo endpoint es el que attachéa la URL del archivo
 * a la fila ya persistida acá.
 */
import { NextRequest, NextResponse, after } from "next/server";
import { atenderConversacionAtc } from "@/lib/atc-bot/atender";
import {
  saveIncomingMessage,
  isChatChannelType,
  type ChatChannelType,
} from "@/lib/chat/incoming-message-service";
import { getChatServiceClientForEmpresa } from "@/lib/supabase/chat-service-role-empresa";
import { captureFirstMetaAttribution } from "@/lib/chat/meta-attribution-storage";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { getChatPostgresPool } from "@/lib/supabase/chat-pg-pool";
import { isLikelyUnexposedTenantChatSchema } from "@/lib/supabase/chat-data-schema";
import {
  contactCenterV1Enabled,
  applyInboundWindowAndAssignPg,
  applyInboundWindowAndAssignRest,
} from "@/lib/chat/contact-center-inbound";
import { normalizeWaPhone } from "@/lib/chat/wa-phone";
import { guardarTelefonoRealDelContacto } from "@/lib/chat/baileys-telefono-real";
import { ensureWhatsappInboundCrmLeadPg } from "@/lib/crm/whatsapp-inbound-lead-pg";
import type { SupabaseAdmin } from "@/lib/chat/types";

export const dynamic = "force-dynamic";

const LOG = "[webhooks/baileys/inbound]";

type MappedKind =
  | { skip: true; reason: string }
  | { skip?: false; message_type: string; placeholder: string };

/**
 * Mapea el tipo de mensaje de Baileys al `message_type` del ERP + un preview.
 *
 * Antes el `default` guardaba todo como `text` con contenido vacío, y en el inbox
 * aparecían burbujas grises sin texto cada vez que el cliente reaccionaba con un
 * emoji, editaba un mensaje o eliminaba uno (y también para eventos de protocolo
 * internos que WhatsApp manda y no son conversación). Ahora:
 *  - Los tipos útiles con texto/media siguen mapeando igual.
 *  - Las reacciones/ediciones/revokes se marcan con su `message_type` propio;
 *    si el bridge adjunta un placeholder, se muestra algo visible (si no, el
 *    front los filtra por `message_type !== 'reaction'` para no estorbar).
 *  - Los tipos de protocolo o desconocidos se SALTEAN (no se crea fila). El
 *    webhook responde 200 OK y punto; sin esto el inbox se ensucia.
 */
function mapKind(kind: string): MappedKind {
  switch (kind) {
    case "conversation":
    case "extendedTextMessage":
      return { message_type: "text", placeholder: "" };
    case "imageMessage":
      return { message_type: "image", placeholder: "[imagen]" };
    case "videoMessage":
      return { message_type: "video", placeholder: "[video]" };
    case "audioMessage":
      return { message_type: "audio", placeholder: "[audio]" };
    case "documentMessage":
    case "documentWithCaptionMessage":
      return { message_type: "document", placeholder: "[documento]" };
    case "stickerMessage":
      return { message_type: "sticker", placeholder: "[sticker]" };
    case "locationMessage":
    case "liveLocationMessage":
      return { message_type: "location", placeholder: "[ubicación]" };
    case "contactMessage":
    case "contactsArrayMessage":
      return { message_type: "contacts", placeholder: "[contacto]" };
    case "reactionMessage":
      return { message_type: "reaction", placeholder: "" };
    case "editedMessage":
    case "messageEditMessage":
      return { message_type: "edit", placeholder: "[mensaje editado]" };
    // protocolMessage incluye revokes, syncs, keys, acks de protocolo: nada
    // de esto es conversación. Antes caían al default y aparecían como
    // burbujas vacías. Se saltean a propósito.
    case "protocolMessage":
    case "senderKeyDistributionMessage":
    case "messageContextInfo":
    case "ephemeralMessage":
    case "pollUpdateMessage":
      return { skip: true, reason: kind };
    default:
      // Cualquier tipo nuevo que no reconocemos NO lo guardamos como texto
      // vacío. Si en el futuro aparece algo útil (polls, buttons), se agrega
      // acá explícitamente. Mientras tanto queda el log y la fila no se crea.
      return { skip: true, reason: `desconocido:${kind}` };
  }
}

export async function POST(request: NextRequest) {
  const secret = (process.env.BAILEYS_BRIDGE_SECRET || "").trim();
  if (!secret) {
    console.error(LOG, "BAILEYS_BRIDGE_SECRET no configurado en el servidor");
    return NextResponse.json({ ok: false, error: "bridge_secret_not_configured" }, { status: 500 });
  }
  const provided = (request.headers.get("x-bridge-secret") || "").trim();
  if (provided !== secret) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ ok: false, error: "json_invalido" }, { status: 400 });
  }

  const channelId = String(body?.channelId ?? "").trim();
  const empresaId = String(body?.empresaId ?? "").trim();
  const fromDigits = normalizeWaPhone(String(body?.fromDigits ?? ""));
  // Teléfono real cuando el chat llega con un @lid (identificador interno de WhatsApp).
  const fromPhone = normalizeWaPhone(String(body?.fromPhone ?? ""));
  // A qué mensaje responde éste. Sin esto, una respuesta del cliente —incluso un "."— llegaba
  // al inbox como una burbuja suelta y nadie sabía a qué contestaba.
  const quotedWaMessageId = String(body?.quotedWaMessageId ?? "").trim();
  // Tarjeta(s) de contacto compartidas, ya con la forma que el inbox sabe dibujar.
  const contacts = Array.isArray(body?.contacts) ? body!.contacts : null;
  // Ubicación compartida (si el puente la manda): se guarda en la raíz del raw_payload con
  // la misma forma que YCloud ({latitude, longitude, name, address}), así el inbox la dibuja
  // como link al mapa. Puentes viejos no la mandan: queda el "[ubicación]" de siempre.
  const location = (() => {
    const l = body?.location;
    if (!l || typeof l !== "object") return null;
    const o = l as Record<string, unknown>;
    const latitude = Number(o.latitude);
    const longitude = Number(o.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null;
    const name = typeof o.name === "string" ? o.name.slice(0, 200) : null;
    const address = typeof o.address === "string" ? o.address.slice(0, 300) : null;
    return { latitude, longitude, name, address, live: o.live === true };
  })();
  // JID original de WhatsApp con su sufijo real (`<id>@lid` o `<pn>@s.whatsapp.net`).
  // El puente ya lo manda; lo preservamos para enviar al destino correcto (ver abajo).
  const fromJid = typeof body?.fromJid === "string" ? (body.fromJid as string).trim() : "";
  const waMessageId = String(body?.waMessageId ?? "").trim();
  const messageKind = String(body?.messageKind ?? "conversation");
  const text = typeof body?.text === "string" ? body.text : "";
  const pushName = typeof body?.pushName === "string" ? (body.pushName as string) : null;
  // true = saliente espejado del celu (la PM respondió desde la app); false = entrante del cliente.
  const fromMe = body?.fromMe === true;
  // Grupo de WhatsApp: el puente manda el grupo, su nombre y quién escribió. El grupo es UNA
  // conversación (el "contacto" es el grupo); quien escribió va en cada mensaje. Los grupos
  // quedan fuera de los bots, de la asignación y del CRM.
  const grupo = (() => {
    const g = body?.group;
    const o = g && typeof g === "object" && !Array.isArray(g) ? (g as Record<string, unknown>) : null;
    const txt = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim().slice(0, 200) : null);
    if (!o && !fromJid.endsWith("@g.us")) return null;
    return {
      name: txt(o?.name),
      senderName: txt(o?.senderName),
      senderPhone: txt(o?.senderPhone),
      senderDigits: txt(o?.senderDigits),
    };
  })();
  const esGrupo = grupo !== null;
  // Atribución del anuncio CTWA que manda el puente (de qué pauta vino el lead). Shape `referral`
  // snake_case, igual que Meta/YCloud → lo parsea el mismo extractMetaAttribution.
  const referral =
    body?.referral && typeof body.referral === "object" && !Array.isArray(body.referral)
      ? (body.referral as Record<string, unknown>)
      : null;

  if (!channelId || !empresaId || !fromDigits || !waMessageId) {
    return NextResponse.json(
      { ok: false, error: "faltan campos: channelId, empresaId, fromDigits, waMessageId" },
      { status: 400 }
    );
  }

  try {
    const supabase = (await getChatServiceClientForEmpresa(empresaId)) as unknown as SupabaseAdmin;

    // Validar que el canal exista, sea de esta empresa y esté activo.
    const { data: channelRow, error: chErr } = await supabase
      .from("chat_channels")
      .select("id, empresa_id, type, provider, activo")
      .eq("id", channelId)
      .maybeSingle();
    if (chErr) throw new Error(chErr.message);
    if (!channelRow) {
      return NextResponse.json({ ok: false, error: "canal_no_encontrado" }, { status: 404 });
    }
    const ch = channelRow as {
      empresa_id?: string;
      type?: string | null;
      provider?: string | null;
      activo?: boolean | null;
    };
    if (String(ch.empresa_id ?? "") !== empresaId) {
      return NextResponse.json({ ok: false, error: "empresa_mismatch" }, { status: 400 });
    }
    if (ch.activo === false) {
      return NextResponse.json({ ok: false, error: "canal_inactivo" }, { status: 409 });
    }

    const rawType = String(ch.type ?? "whatsapp");
    const channelType: ChatChannelType = isChatChannelType(rawType) ? rawType : "whatsapp";

    const mapped = mapKind(messageKind);
    if (mapped.skip) {
      // Tipo irrelevante para el inbox (protocolo, update de poll, etc). Ack OK
      // sin crear fila; el bridge no reintenta y el inbox queda limpio.
      console.info(LOG, "skip_kind", { kind: messageKind, reason: mapped.reason });
      return NextResponse.json({ ok: true, skipped: true, reason: mapped.reason });
    }
    const { message_type, placeholder } = mapped;
    const content = message_type === "text" ? text : text || placeholder;

    // Reacción con emoji: NO es un mensaje nuevo. Se cuelga del mensaje al que apunta (el
    // inbox la dibuja sobre esa burbuja) y la conversación no se toca: ni sube en la bandeja,
    // ni pasa a "Sin responder", ni cambia la vista previa, ni reabre, ni reasigna. Antes
    // entraba como mensaje del cliente: si reaccionaba con 👍 a la respuesta del asesor, el
    // chat quedaba como esperando respuesta y con "—" de vista previa.
    if (message_type === "reaction") {
      const r =
        body?.reaction && typeof body.reaction === "object" && !Array.isArray(body.reaction)
          ? (body.reaction as Record<string, unknown>)
          : null;
      const targetId = typeof r?.targetId === "string" ? r.targetId.trim() : "";
      const emoji = typeof r?.emoji === "string" ? r.emoji.trim().slice(0, 16) : "";
      if (!targetId) {
        // Puente viejo (no manda a qué mensaje apunta): sin destino no hay dónde mostrarla.
        return NextResponse.json({ ok: true, skipped: true, reason: "reaccion_sin_destino" });
      }
      const { data: destino } = await supabase
        .from("chat_messages")
        .select("conversation_id")
        .eq("empresa_id", empresaId)
        .eq("wa_message_id", targetId)
        .limit(1)
        .maybeSingle();
      const convId = (destino as { conversation_id?: string } | null)?.conversation_id ?? null;
      if (!convId) {
        return NextResponse.json({ ok: true, skipped: true, reason: "reaccion_a_mensaje_desconocido" });
      }
      const { error: rErr } = await supabase.from("chat_messages").insert({
        empresa_id: empresaId,
        conversation_id: convId,
        wa_message_id: waMessageId,
        from_me: fromMe,
        sender_type: fromMe ? "human" : "contact",
        message_type: "reaction",
        content: emoji || null,
        raw_payload: {
          source: "baileys",
          // Forma que lee extractReaction (lib/chat/message-reactions). Emoji vacío = la retiró.
          reaction: { message_id: targetId, emoji },
          bridge: {
            fromDigits,
            messageKind,
            fromMe,
            timestamp: body?.timestamp ?? null,
            ...(esGrupo ? { group: grupo } : {}),
          },
        },
      });
      if (rErr && rErr.code !== "23505") {
        console.warn(LOG, "reaccion_no_guardada", rErr.message);
        return NextResponse.json({ ok: false, error: rErr.message }, { status: 500 });
      }
      return NextResponse.json({ ok: true, reaction: true });
    }

    // El contacto se guarda SIEMPRE con el identificador con el que llega el mensaje.
    //
    // Se probó guardarlo con el teléfono real cuando WhatsApp lo mandaba, para que el inbox no
    // mostrara el código interno. Resultado: se duplicaron los chats. El contacto viejo seguía
    // existiendo bajo el código y el mensaje nuevo creaba otro bajo el teléfono, así que el
    // mismo cliente aparecía dos veces, en dos colas y con dos agentes.
    //
    // Mostrar el código feo es mucho menos grave que duplicar conversaciones. Para arreglar lo
    // que se ve sin partir nada hay que guardar el @lid EN el contacto y buscar por los dos.
    const direccionContacto = fromDigits;

    const result = await saveIncomingMessage({
      supabase,
      channel: { id: channelId, empresa_id: empresaId, type: channelType },
      external_id: waMessageId,
      // En los salientes espejados (fromMe) el pushName es el del negocio, no el del contacto:
      // no pisamos el nombre del contacto con eso.
      // En un grupo, el nombre es el del grupo (nunca el de quien escribió).
      contact_data: {
        address: direccionContacto,
        display_name: esGrupo ? grupo?.name ?? null : fromMe ? null : pushName,
      },
      message_data: {
        message_type,
        content: content || placeholder || "",
        raw_payload: {
          source: "baileys",
          // `contacts` en la raíz es donde el inbox busca las tarjetas de contacto (misma
          // forma que YCloud/Meta), así que se guardan ahí y se dibujan sin tocar el front.
          ...(contacts ? { contacts } : {}),
          ...(location ? { location } : {}),
          bridge: {
            fromDigits,
            messageKind,
            hasMedia: Boolean(body?.hasMedia),
            fromMe,
            timestamp: body?.timestamp ?? null,
            quoted_wamid: quotedWaMessageId || null,
            ...(esGrupo ? { group: grupo } : {}),
          },
          // Atribución CTWA en el shape que lee extractMetaAttribution (rawPayload.referral).
          ...(referral ? { referral } : {}),
        },
        from_me: fromMe,
        sender_type: fromMe ? "human" : "contact",
      },
      // Con Contact Center V1 activo, la asignación la hace cc_assign (abajo), no la legacy.
      skipLegacyAutoAssignment: esGrupo || contactCenterV1Enabled(),
      // Un grupo no pasa por el bot: queda atendido por personas, sin flujo activo.
      adjustConversationBeforePersist: esGrupo
        ? async ({ supabase: sb, empresaId: emp, conversationId: convId }) => {
            await sb
              .from("chat_conversations")
              .update({
                flow_status: "human",
                human_taken_over: true,
                flow_code: null,
                flow_current_node: null,
                active_flow_session_id: null,
              })
              .eq("id", convId)
              .eq("empresa_id", emp);
          }
        : undefined,
    });

    if (!result.ok) {
      console.warn(LOG, "saveIncomingMessage_error", result.error);
      return NextResponse.json({ ok: false, error: result.error }, { status: 500 });
    }
    if (result.skipped_duplicate) {
      return NextResponse.json({ ok: true, duplicate: true });
    }

    const conversationId = result.conversation_id;

    // Preservar el JID original (@lid / @s.whatsapp.net) en la fila del contacto que coincide
    // con el identificador entrante (por phone_number), para enviar después al destino correcto.
    // NO se renombra phone_number (eso partía el chat): solo se guarda el JID aparte.
    // Drift-safe: solo corre en el canal baileys (neura); si la columna no existiera, se traga.
    if (fromJid.includes("@")) {
      try {
        await supabase
          .from("chat_contacts")
          .update({ wa_jid: fromJid })
          .eq("empresa_id", empresaId)
          .eq("phone_number", direccionContacto);
      } catch (e) {
        console.warn(LOG, "wa_jid_update_fallo", e instanceof Error ? e.message : String(e));
      }
    }

    // Teléfono real: el puente lo manda en `fromPhone` cuando lo conoce (senderPn o libreta) y
    // el chat entró con un @lid. Se guarda en `telefono_real` (columna aparte) SOLO para mostrar;
    // NO se renombra phone_number (no parte el chat), NO se mueve la conversación (no cambia el
    // envío ni las asignaciones).
    //
    // GUARD AUTORITATIVO: solo si el JID ENTRANTE es un @lid (fromJid termina en @lid) y sus
    // dígitos coinciden con el contacto que actualizamos (direccionContacto = fromDigits = los
    // dígitos del fromJid por construcción). Así NUNCA se toca un contacto normal (@s.whatsapp.net),
    // ni aunque viniera un fromPhone distinto por algún borde.
    const esLidEntrante = fromJid.endsWith("@lid") && normalizeWaPhone(fromJid) === fromDigits;
    if (fromPhone && fromPhone !== fromDigits && esLidEntrante) {
      try {
        const { data: lidC } = await supabase
          .from("chat_contacts")
          .select("id, alias_de_contact_id, telefono_real")
          .eq("empresa_id", empresaId)
          .eq("phone_number", direccionContacto)
          .maybeSingle();
        const lidRow = lidC as
          | { id?: string; alias_de_contact_id?: string | null; telefono_real?: string | null }
          | null;

        // GUARD anti-flapeo: si este @lid YA tenía un telefono_real resuelto y AHORA el puente
        // manda uno DISTINTO, la resolución del LID es inestable (pasó con dos clientes "Normi":
        // un mismo @lid se resolvió primero a un número y después a otro, re-fusionando mal dos
        // contactos). Ante el conflicto NO se pisa el telefono_real NI se fusiona: se deja como
        // estaba y se loguea. Así un @lid ya separado no se vuelve a mergear por una resolución
        // errática. (La primera resolución de un @lid sin telefono_real previo sigue igual.)
        const telPrevio = lidRow?.telefono_real ? normalizeWaPhone(lidRow.telefono_real) : "";
        if (telPrevio && telPrevio !== fromPhone) {
          console.warn(LOG, "lid_telefono_conflicto_no_refusiona", {
            lid: direccionContacto,
            telPrevio,
            fromPhone,
          });
        } else {
          await guardarTelefonoRealDelContacto(supabase, empresaId, direccionContacto, fromPhone);

          // Auto-fusión por número resuelto: si este @lid tiene un teléfono real conocido y YA
          // existe un contacto con ese número (ej. uno creado por "Nuevo mensaje", que WhatsApp
          // después responde como @lid), se vincula el @lid como alias del contacto real. Así la
          // respuesta cae en la MISMA conversación en vez de partirse en dos. Conservador: solo si
          // hay EXACTAMENTE un contacto real con ese número y el @lid no es alias todavía.
          // Idempotente. Drift-safe.
          if (lidRow?.id && !lidRow.alias_de_contact_id) {
          const { data: realesData } = await supabase
            .from("chat_contacts")
            .select("id, alias_de_contact_id")
            .eq("empresa_id", empresaId)
            .eq("phone_number", fromPhone)
            .limit(3);
          const reales = ((realesData as { id: string; alias_de_contact_id?: string | null }[] | null) ?? []).filter(
            (r) => !r.alias_de_contact_id && r.id !== lidRow.id
          );
          if (reales.length === 1) {
            const sbRpc = supabase as unknown as {
              schema: (s: string) => {
                rpc: (fn: string, args: Record<string, unknown>) => Promise<{ error: { message: string } | null }>;
              };
            };
            const { error: rpcErr } = await sbRpc.schema("neura").rpc("vincular_contacto_como_alias", {
              p_alias_id: lidRow.id,
              p_real_id: reales[0].id,
            });
            if (rpcErr) console.warn(LOG, "auto_alias_por_telefono_fallo", rpcErr.message);
            else console.info(LOG, "auto_alias_lid_a_real", { lidId: lidRow.id, realId: reales[0].id });
          }
          }
        }
      } catch (e) {
        console.warn(LOG, "auto_alias_excepcion", e instanceof Error ? e.message : String(e));
      }
    }

    // Atribución Meta CTWA: si el lead vino de un anuncio (el puente mandó `referral`), se
    // persiste en chat_conversation_attribution (idempotente "first wins"), igual que el webhook
    // YCloud. El ad_id se resuelve a nombre de campaña aparte. Solo entrantes; no bloquea el ack.
    if (!fromMe && referral) {
      try {
        const cap = await captureFirstMetaAttribution({
          supabase: supabase as unknown as Parameters<typeof captureFirstMetaAttribution>[0]["supabase"],
          empresaId,
          conversationId,
          contactId: result.contact_id,
          channelId,
          rawPayload: { referral },
          messageTimestampIso: body?.timestamp != null ? String(body.timestamp) : null,
          provider: "meta",
        });
        if (cap.ok && cap.created) {
          console.info(LOG, "ctwa_attribution_captured", {
            conversationId,
            ad_id: (referral.source_id as string | undefined) ?? null,
          });
        }
      } catch (e) {
        console.warn(LOG, "ctwa_attribution_fallo", e instanceof Error ? e.message : String(e));
      }
    }

    // Nota: los bytes de la media (foto/video/audio/doc/sticker) los sube el
    // bridge como multipart al endpoint /inbound/media, usando el mismo
    // waMessageId. Ese otro route es el que adjunta la URL del archivo a la
    // fila que acabamos de persistir acá. No bloqueamos este ack esperando
    // la descarga de bytes.

    // Ventana 24h + asignación por equidad (mismo patrón que el webhook YCloud).
    // SOLO entrantes del cliente: `last_customer_message_at` es "último mensaje DEL CLIENTE" y la
    // asignación por equidad es para leads entrantes. Un saliente espejado (fromMe, eco del propio
    // negocio por WhatsApp Web) NO debe marcar ventana de cliente ni disparar reparto.
    if (contactCenterV1Enabled() && !fromMe && !esGrupo) {
      const schema = await fetchDataSchemaForEmpresaId(empresaId);
      const pool = getChatPostgresPool();
      if (pool && isLikelyUnexposedTenantChatSchema(schema)) {
        await applyInboundWindowAndAssignPg(pool, schema, empresaId, conversationId);
      } else {
        await applyInboundWindowAndAssignRest(supabase, schema, empresaId, conversationId);
      }
    }

    // Bot de IA de Atención al Cliente: corre después de responder al puente. Si está apagado o la
    // conversación no es de la cola ATC, no hace nada (ver src/lib/atc-bot/atender.ts).
    if (!fromMe && !esGrupo && !result.skipped_duplicate) {
      const mensajeId = (result as { message_id?: string | null }).message_id ?? null;
      after(() => atenderConversacionAtc({ empresaId, conversationId, mensajeId }));
    }

    // Alta de lead CRM para entrantes por QR/Baileys (igual que los webhooks YCloud y Meta;
    // el inbound por QR antes NO creaba prospecto → el CRM Funnel se quedó sin leads nuevos
    // desde que el número comercial pasó a QR). Va DESPUÉS de la asignación por equidad para
    // que el `responsable` del lead sea el agente ya asignado. Idempotente: se saltea si el
    // contacto ya tiene crm_prospecto_id. Solo entrantes del cliente; no bloquea el ack.
    if (!fromMe && !esGrupo) {
      try {
        const crmSchema = await fetchDataSchemaForEmpresaId(empresaId);
        const crmPool = getChatPostgresPool();
        // Mismo criterio que el webhook YCloud: alcanza con tener pool PG.
        // NO filtrar por isLikelyUnexposedTenantChatSchema: ese helper devuelve
        // false para `neura` (es el APP_DB_SCHEMA), lo que apagaba la creación
        // del lead en TODOS los entrantes por QR de Neura. La función valida el
        // schema internamente (assertAllowedChatDataSchema) y es idempotente.
        if (crmPool) {
          const crm = await ensureWhatsappInboundCrmLeadPg({
            pool: crmPool,
            data_schema: crmSchema,
            empresa_id: empresaId,
            contact_id: result.contact_id,
            conversation_id: conversationId,
            channel_id: channelId,
            first_message_preview: text.trim() || null,
          });
          if (!crm.ok) console.error(LOG, "crm_lead_pg_falló", crm.error);
        }
      } catch (e) {
        console.warn(LOG, "crm_lead_excepcion", e instanceof Error ? e.message : String(e));
      }
    }

    console.info(LOG, "ok", {
      channelId,
      conversationId,
      message_type,
      jid_tipo: fromJid.endsWith("@lid") ? "lid" : fromJid.endsWith("@s.whatsapp.net") ? "pn" : fromJid ? "otro" : "sin_jid",
    });
    return NextResponse.json({
      ok: true,
      conversation_id: conversationId,
      message_id: result.message_id,
    });
  } catch (err) {
    console.error(LOG, "error", err instanceof Error ? err.message : err);
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}
