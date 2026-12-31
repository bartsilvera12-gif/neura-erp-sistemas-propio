import "server-only";
import type { AppSupabaseClient } from "@/lib/supabase/schema";
import { createServiceRoleClient } from "@/lib/supabase/service-admin";
import { getChatServiceClientForEmpresa } from "@/lib/supabase/chat-service-role-empresa";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { getChatPostgresPool } from "@/lib/supabase/chat-pg-pool";
import { isLikelyUnexposedTenantChatSchema } from "@/lib/supabase/chat-data-schema";
import { sendConversationText } from "@/lib/chat/send-conversation-text";
import { SOPORTE_BUCKET, pathArchivoTicket, registrarHistorial } from "@/lib/soporte/servidor";
import { eventoDeTransicion } from "@/lib/soporte/dominio";
import { AUTOMATION_SOURCE_BOT, leerConfigAtcBot, type AtcBotConfig } from "./config";
import { redactarPreguntasTickets } from "./motor";
import { anotarGastosA } from "./gastos";
import { limpiarAsunto } from "./tickets-resueltos";

/**
 * Bot de ATC y tickets en "Falta información":
 *  - Cuando desarrollo (Neurita) deja preguntas y pasa el ticket a "Falta información", el bot
 *    se las hace al cliente en su chat, en palabras simples.
 *  - Cuando el cliente contesta, atender.ts deja la respuesta (y las fotos) en el ticket y lo
 *    vuelve a "En proceso".
 * También sube al ticket las fotos que mandó el cliente por WhatsApp.
 */

const LOG = "[atc-bot:preguntas]";
const DIAS_ATRAS = 7;

type Media = { id: string; url: string; mime: string };

const urlMedia = (raw: unknown): string | null => {
  const u = (raw as { erp?: { public_url?: unknown } } | null)?.erp?.public_url;
  return typeof u === "string" ? u : null;
};

/** Fotos y PDFs que mandó el cliente en el chat desde una fecha. */
export async function adjuntosDelCliente(sb: AppSupabaseClient, conversationId: string, desdeIso: string): Promise<Media[]> {
  const { data } = await sb
    .from("chat_messages")
    .select("id, message_type, raw_payload, created_at")
    .eq("conversation_id", conversationId)
    .eq("from_me", false)
    .in("message_type", ["image", "document", "video"])
    .gte("created_at", desdeIso)
    .order("created_at", { ascending: true })
    .limit(15);
  return ((data ?? []) as { id: string; message_type: string; raw_payload: unknown }[])
    .map((m) => ({
      id: m.id,
      url: urlMedia(m.raw_payload) ?? "",
      mime: m.message_type === "image" ? "image/jpeg" : m.message_type === "video" ? "video/mp4" : "application/pdf",
    }))
    .filter((m) => m.url);
}

/** Sube al ticket los adjuntos (si no estaban ya). Devuelve cuántos subió. */
export async function adjuntarAlTicket(
  sb: AppSupabaseClient,
  cfg: AtcBotConfig,
  ticketId: string,
  medias: Media[],
  comentarioId: string | null = null
): Promise<number> {
  if (!medias.length) return 0;
  const { data: ya } = await sb.from("soporte_ticket_archivos").select("nombre").eq("ticket_id", ticketId);
  const existentes = new Set(((ya ?? []) as { nombre: string }[]).map((a) => a.nombre));
  const storage = createServiceRoleClient().storage.from(SOPORTE_BUCKET);
  let n = 0;
  for (const m of medias) {
    try {
      const r = await fetch(m.url, { signal: AbortSignal.timeout(30_000) });
      if (!r.ok) continue;
      const mime = r.headers.get("content-type")?.split(";")[0] || m.mime;
      const ext = mime.includes("pdf")
        ? "pdf"
        : mime.startsWith("video/")
          ? mime.includes("quicktime") ? "mov" : mime.includes("3gp") ? "3gp" : "mp4"
          : mime.includes("png") ? "png" : mime.includes("webp") ? "webp" : "jpg";
      const nombre = `whatsapp-${m.id.slice(0, 8)}.${ext}`;
      if (existentes.has(nombre)) continue;
      const bytes = Buffer.from(await r.arrayBuffer());
      if (bytes.length > 50 * 1024 * 1024) continue;
      const path = pathArchivoTicket(cfg.empresa_id, ticketId, nombre);
      const { error: upErr } = await storage.upload(path, bytes, { contentType: mime, upsert: false });
      if (upErr) {
        console.error(LOG, "subir", upErr.message);
        continue;
      }
      const { error } = await sb.from("soporte_ticket_archivos").insert({
        empresa_id: cfg.empresa_id,
        ticket_id: ticketId,
        comentario_id: comentarioId,
        nombre,
        descripcion: "Enviado por el cliente por WhatsApp",
        storage_bucket: SOPORTE_BUCKET,
        storage_path: path,
        mime_type: mime,
        size_bytes: bytes.length,
        subido_por: cfg.usuario_bot_id,
      });
      if (error) {
        await storage.remove([path]).catch(() => {});
        console.error(LOG, "archivo", error.message);
        continue;
      }
      existentes.add(nombre);
      n++;
    } catch (e) {
      console.error(LOG, "adjunto", e instanceof Error ? e.message : e);
    }
  }
  return n;
}

/** De qué chat salió cada ticket (queda en el historial de creación). */
async function chatsDeTickets(sb: AppSupabaseClient, ticketIds: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!ticketIds.length) return out;
  const { data } = await sb
    .from("soporte_ticket_historial")
    .select("ticket_id, metadata")
    .in("ticket_id", ticketIds)
    .eq("tipo_evento", "creacion");
  for (const h of (data ?? []) as { ticket_id: string; metadata: Record<string, unknown> | null }[]) {
    const c = h.metadata?.conversation_id;
    if (typeof c === "string" && c) out.set(h.ticket_id, c);
  }
  return out;
}

type TicketFalta = { id: string; numero: number; asunto: string | null; responsable_id: string | null; created_at: string };

/** Una vuelta: hace al cliente las preguntas nuevas de los tickets en "Falta información". */
export async function preguntarTicketsFaltaInfo(empresaId: string): Promise<number> {
  const sb = await getChatServiceClientForEmpresa(empresaId);
  const cfg = await leerConfigAtcBot(sb, empresaId);
  if (!cfg.activo || !cfg.usuario_bot_id) return 0;
  anotarGastosA(empresaId, "preguntas");

  const desde = new Date(Date.now() - DIAS_ATRAS * 24 * 3600_000).toISOString();
  const { data: ts } = await sb
    .from("soporte_tickets")
    .select("id, numero, asunto, responsable_id, created_at")
    .eq("empresa_id", empresaId)
    .eq("estado_codigo", "falta_informacion")
    // Sólo los que cargó el bot: los de los asesores los sigue cada asesor.
    .eq("created_by", cfg.usuario_bot_id)
    .gte("updated_at", desde)
    .limit(100);
  const tickets = (ts ?? []) as TicketFalta[];
  if (!tickets.length) return 0;

  const convDe = await chatsDeTickets(sb, tickets.map((t) => t.id));
  const convIds = [...new Set([...convDe.values()])];
  if (!convIds.length) return 0;
  const { data: cs } = await sb
    .from("chat_conversations")
    .select("id, queue_id, contact_id, channel_id")
    .eq("empresa_id", empresaId)
    .in("id", convIds);
  const convs = new Map(
    ((cs ?? []) as { id: string; queue_id: string | null; contact_id: string; channel_id: string }[])
      .filter((c) => c.queue_id === cfg.queue_id && c.contact_id && c.channel_id)
      .map((c) => [c.id, c])
  );

  // La pregunta = el último comentario de desarrollo (no del bot) en cada ticket.
  const conChat = tickets.filter((t) => convs.has(convDe.get(t.id) ?? ""));
  if (!conChat.length) return 0;
  const { data: coms } = await sb
    .from("soporte_ticket_comentarios")
    .select("id, ticket_id, usuario_id, contenido, created_at")
    .in("ticket_id", conChat.map((t) => t.id))
    .order("created_at", { ascending: false })
    .limit(300);
  const ultimaPregunta = new Map<string, { id: string; contenido: string; created_at: string }>();
  for (const c of (coms ?? []) as { id: string; ticket_id: string; usuario_id: string | null; contenido: string | null; created_at: string }[]) {
    if (ultimaPregunta.has(c.ticket_id) || c.usuario_id === cfg.usuario_bot_id) continue;
    const texto = String(c.contenido ?? "").trim();
    if (!texto.includes("?")) continue;
    ultimaPregunta.set(c.ticket_id, { id: c.id, contenido: texto, created_at: c.created_at });
  }
  const ids = [...ultimaPregunta.values()].map((p) => p.id);
  if (!ids.length) return 0;
  const { data: ya } = await sb.from("atc_bot_ticket_preguntas").select("comentario_id").in("comentario_id", ids);
  const hechas = new Set(((ya ?? []) as { comentario_id: string }[]).map((r) => r.comentario_id));

  const porConv = new Map<string, { t: TicketFalta; p: { id: string; contenido: string; created_at: string } }[]>();
  for (const t of conChat) {
    const p = ultimaPregunta.get(t.id);
    if (!p || hechas.has(p.id)) continue;
    const c = convDe.get(t.id)!;
    porConv.set(c, [...(porConv.get(c) ?? []), { t, p }]);
  }

  let enviados = 0;
  for (const [convId, lista] of porConv) {
    const conv = convs.get(convId)!;
    const { data: tomados } = await sb
      .from("atc_bot_ticket_preguntas")
      .upsert(
        lista.map(({ t, p }) => ({ comentario_id: p.id, ticket_id: t.id, empresa_id: empresaId, conversation_id: convId, numero: t.numero })),
        { onConflict: "comentario_id", ignoreDuplicates: true }
      )
      .select("comentario_id");
    const mios = new Set(((tomados ?? []) as { comentario_id: string }[]).map((r) => r.comentario_id));
    const aPreguntar = lista.filter(({ p }) => mios.has(p.id));
    if (!aPreguntar.length) continue;
    try {
      // Si piden fotos que el cliente ya mandó por el chat, se suben al ticket y no se le vuelven a pedir.
      let fotosSubidas = 0;
      for (const { t } of aPreguntar) {
        const desdeTicket = new Date(new Date(t.created_at).getTime() - 3 * 3600_000).toISOString();
        fotosSubidas += await adjuntarAlTicket(sb, cfg, t.id, await adjuntosDelCliente(sb, convId, desdeTicket));
      }

      const { data: ct } = await sb.from("chat_contacts").select("name, cliente_id").eq("id", conv.contact_id).maybeSingle();
      const contacto = (ct ?? {}) as { name?: string | null; cliente_id?: string | null };
      let clienteNombre: string | null = null;
      if (contacto.cliente_id) {
        const { data: cl } = await sb.from("clientes").select("nombre, empresa").eq("id", contacto.cliente_id).maybeSingle();
        const c = (cl ?? {}) as { nombre?: string | null; empresa?: string | null };
        clienteNombre = c.empresa?.trim() || c.nombre?.trim() || null;
      }
      const { data: ult } = await sb
        .from("chat_messages")
        .select("created_at")
        .eq("conversation_id", convId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const diaPy = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Asuncion" }).format(d);
      const ultimo = (ult as { created_at?: string } | null)?.created_at;
      const texto = await redactarPreguntasTickets({
        clienteNombre,
        contactoNombre: contacto.name ?? null,
        yaSaludado: Boolean(ultimo && diaPy(new Date(ultimo)) === diaPy(new Date())),
        fotosYaAdjuntadas: fotosSubidas > 0,
        tickets: aPreguntar.map(({ t, p }) => ({ numero: t.numero, asunto: limpiarAsunto(t.asunto), preguntas: p.contenido })),
      });
      const dataSchema = await fetchDataSchemaForEmpresaId(empresaId);
      const pool = getChatPostgresPool();
      await sendConversationText({
        supabase: sb,
        pool,
        tenantPg: Boolean(pool && isLikelyUnexposedTenantChatSchema(dataSchema)),
        dataSchema,
        empresaId,
        conversationId: convId,
        contactId: conv.contact_id,
        channelId: conv.channel_id,
        text: texto,
        senderType: "ai",
        automationSource: AUTOMATION_SOURCE_BOT,
      });
      await sb
        .from("atc_bot_ticket_preguntas")
        .update({ enviado: true, preguntado_at: new Date().toISOString() })
        .in("comentario_id", aPreguntar.map(({ p }) => p.id));
      enviados += aPreguntar.length;
    } catch (e) {
      console.error(LOG, "preguntar", e instanceof Error ? e.message : e);
      await sb.from("atc_bot_ticket_preguntas").delete().in("comentario_id", aPreguntar.map(({ p }) => p.id)).eq("enviado", false);
    }
  }
  return enviados;
}

export type PreguntaPendiente = { comentario_id: string; ticket_id: string; numero: number; preguntas: string; preguntado_at: string };

/** Preguntas que el bot le hizo al cliente en este chat y todavía no contestó. */
export async function preguntasPendientes(sb: AppSupabaseClient, conversationId: string): Promise<PreguntaPendiente[]> {
  const { data } = await sb
    .from("atc_bot_ticket_preguntas")
    .select("comentario_id, ticket_id, numero, preguntado_at")
    .eq("conversation_id", conversationId)
    .eq("enviado", true)
    .is("respondido_at", null)
    .limit(20);
  const filas = (data ?? []) as { comentario_id: string; ticket_id: string; numero: number | null; preguntado_at: string }[];
  if (!filas.length) return [];
  const [{ data: ts }, { data: cs }] = await Promise.all([
    sb.from("soporte_tickets").select("id, numero, estado_codigo").in("id", filas.map((f) => f.ticket_id)),
    sb.from("soporte_ticket_comentarios").select("id, contenido").in("id", filas.map((f) => f.comentario_id)),
  ]);
  const ticket = new Map(((ts ?? []) as { id: string; numero: number; estado_codigo: string }[]).map((t) => [t.id, t]));
  const com = new Map(((cs ?? []) as { id: string; contenido: string | null }[]).map((c) => [c.id, c.contenido ?? ""]));
  const out: PreguntaPendiente[] = [];
  for (const f of filas) {
    const t = ticket.get(f.ticket_id);
    // Si el ticket ya salió de "Falta información" (lo movió alguien), deja de esperar respuesta.
    if (!t || t.estado_codigo !== "falta_informacion") {
      await sb.from("atc_bot_ticket_preguntas").update({ respondido_at: new Date().toISOString(), respuesta: "(el ticket ya no esperaba respuesta)" }).eq("comentario_id", f.comentario_id);
      continue;
    }
    out.push({ comentario_id: f.comentario_id, ticket_id: t.id, numero: t.numero, preguntas: com.get(f.comentario_id) ?? "", preguntado_at: f.preguntado_at });
  }
  return out;
}

/** Tickets de este chat cuyo cliente respondió a desarrollo en las últimas horas (para sumar lo que agregue). */
export async function ticketsRecibiendoDatos(sb: AppSupabaseClient, conversationId: string): Promise<{ ticket_id: string; numero: number }[]> {
  const desde = new Date(Date.now() - 3 * 3600_000).toISOString();
  const { data } = await sb
    .from("atc_bot_ticket_preguntas")
    .select("ticket_id, numero")
    .eq("conversation_id", conversationId)
    .gte("respondido_at", desde)
    .limit(20);
  return ((data ?? []) as { ticket_id: string; numero: number | null }[]).filter((r) => r.numero != null) as { ticket_id: string; numero: number }[];
}

/**
 * Un solo comentario del asistente por ticket: Neurita trabaja con el comentario más nuevo,
 * así que si el último comentario del ticket ya es del asistente (de las últimas horas y
 * nadie escribió después), se le agrega el dato nuevo a ESE comentario en vez de abrir otro.
 * Devuelve el id del comentario y si fue nuevo.
 */
async function comentarioUnicoDelBot(
  sb: AppSupabaseClient,
  cfg: AtcBotConfig,
  ticketId: string,
  encabezado: string,
  texto: string
): Promise<{ id: string | null; nuevo: boolean }> {
  const { data: ult } = await sb
    .from("soporte_ticket_comentarios")
    .select("id, usuario_id, contenido, created_at")
    .eq("ticket_id", ticketId)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  const u = ult as { id: string; usuario_id: string | null; contenido: string | null; created_at: string } | null;
  const reciente = u && Date.now() - new Date(u.created_at).getTime() < 6 * 3600_000;
  if (u && reciente && u.usuario_id === cfg.usuario_bot_id && (u.contenido ?? "").includes("por WhatsApp")) {
    const contenido = `${u.contenido ?? ""}\n\nAdemás:\n${texto}`.slice(0, 8000);
    await sb.from("soporte_ticket_comentarios").update({ contenido }).eq("id", u.id);
    return { id: u.id, nuevo: false };
  }
  const { data: com } = await sb
    .from("soporte_ticket_comentarios")
    .insert({
      empresa_id: cfg.empresa_id,
      ticket_id: ticketId,
      usuario_id: cfg.usuario_bot_id,
      contenido: `${encabezado}\n\n${texto}`.slice(0, 8000),
      es_rechazo_qa: false,
    })
    .select("id")
    .single();
  return { id: (com as { id?: string } | null)?.id ?? null, nuevo: true };
}

/** Agrega una nota del cliente a un ticket abierto (comentario + fotos nuevas), sin cambiarle el estado. */
export async function agregarNotaATicket(
  sb: AppSupabaseClient,
  cfg: AtcBotConfig,
  conversationId: string,
  ticketId: string,
  nota: string,
  desdeIso: string
): Promise<void> {
  const c = await comentarioUnicoDelBot(sb, cfg, ticketId, "Dato nuevo del cliente por WhatsApp (lo recibió Nora, la asistente virtual):", nota);
  const comentarioId = c.id;
  await adjuntarAlTicket(sb, cfg, ticketId, await adjuntosDelCliente(sb, conversationId, desdeIso), comentarioId);
  if (c.nuevo) {
    await registrarHistorial(sb, {
      empresaId: cfg.empresa_id,
      ticketId,
      usuarioId: cfg.usuario_bot_id,
      eventos: [{ tipo_evento: "comentario", metadata: { comentario_id: comentarioId, bot_atc: true } }],
    });
  }
  await sb.from("soporte_tickets").update({ updated_at: new Date().toISOString() }).eq("id", ticketId);
}

/** Deja la respuesta del cliente en el ticket (comentario + fotos) y lo vuelve a "En proceso". */
export async function registrarRespuestaCliente(
  sb: AppSupabaseClient,
  cfg: AtcBotConfig,
  conversationId: string,
  p: PreguntaPendiente,
  respuesta: string
): Promise<void> {
  const c = await comentarioUnicoDelBot(sb, cfg, p.ticket_id, "Respuesta del cliente por WhatsApp (la recibió Nora, la asistente virtual):", respuesta);
  const comentarioId = c.id;
  await adjuntarAlTicket(sb, cfg, p.ticket_id, await adjuntosDelCliente(sb, conversationId, p.preguntado_at), comentarioId);
  const ahora = new Date().toISOString();
  const { data: movido } = await sb
    .from("soporte_tickets")
    .update({ estado_codigo: "en_proceso", updated_at: ahora, updated_by: cfg.usuario_bot_id })
    .eq("empresa_id", cfg.empresa_id)
    .eq("id", p.ticket_id)
    .eq("estado_codigo", "falta_informacion")
    .select("id");
  await registrarHistorial(sb, {
    empresaId: cfg.empresa_id,
    ticketId: p.ticket_id,
    usuarioId: cfg.usuario_bot_id,
    eventos: [
      ...(c.nuevo ? [{ tipo_evento: "comentario", metadata: { comentario_id: comentarioId, bot_atc: true } }] : []),
      ...(movido?.length
        ? [{ tipo_evento: eventoDeTransicion("falta_informacion", "en_proceso"), valor_anterior: "falta_informacion", valor_nuevo: "en_proceso", metadata: { bot_atc: true, nota: "El cliente respondió por WhatsApp." } }]
        : []),
    ],
  });
  await sb.from("atc_bot_ticket_preguntas").update({ respondido_at: ahora, respuesta: respuesta.slice(0, 4000) }).eq("comentario_id", p.comentario_id);
}
