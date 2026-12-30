import "server-only";
import type { AppSupabaseClient } from "@/lib/supabase/schema";
import { getChatServiceClientForEmpresa } from "@/lib/supabase/chat-service-role-empresa";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { getChatPostgresPool } from "@/lib/supabase/chat-pg-pool";
import { assertAllowedChatDataSchema, isLikelyUnexposedTenantChatSchema } from "@/lib/supabase/chat-data-schema";
import { sendConversationText } from "@/lib/chat/send-conversation-text";
import { registrarHistorial } from "@/lib/soporte/servidor";
import { eventoDeTransicion } from "@/lib/soporte/dominio";
import { AUTOMATION_SOURCE_BOT, leerConfigAtcBot, type AtcBotConfig } from "./config";
import { redactarAvisoResueltos } from "./motor";
import { anotarGastosA } from "./gastos";

/**
 * Bot de ATC y tickets resueltos:
 *  - Cuando un ticket que nació de un chat de ATC pasa a "Resuelto", el bot le escribe al
 *    cliente en ese chat y lo pasa a "Revisión cliente".
 *  - Cuando el cliente contesta, atender.ts lo cierra (anda bien) o lo reabre (sigue fallando).
 */

const LOG = "[atc-bot:tickets]";
/** Sólo tickets resueltos hace poco: no le escribimos por cosas viejas. */
const DIAS_ATRAS = 3;
const CADA_MS = 2 * 60_000;

/** Nombre simple de cada estado, para que el bot le cuente al cliente cómo va lo suyo. */
export const ESTADO_PARA_CLIENTE: Record<string, string> = {
  pendiente: "recibido, en cola",
  en_proceso: "el equipo lo está trabajando",
  falta_informacion: "falta información del cliente",
  listo_revision: "terminado, en revisión interna",
  reabierto: "reabierto, el equipo lo está trabajando",
  resuelto: "resuelto",
  revision_cliente: "resuelto, esperando que el cliente confirme",
};

/** Cambia el estado de un ticket como lo haría una persona, dejando constancia en el historial. */
export async function moverTicket(
  sb: AppSupabaseClient,
  cfg: AtcBotConfig,
  ticket: { id: string; estado_codigo: string },
  hacia: "revision_cliente" | "cerrado" | "reabierto",
  nota: string
): Promise<boolean> {
  const ahora = new Date().toISOString();
  const patch: Record<string, unknown> = { estado_codigo: hacia, updated_at: ahora, updated_by: cfg.usuario_bot_id };
  if (hacia === "cerrado") patch.cerrado_at = ahora;
  if (hacia === "reabierto") {
    patch.resuelto_at = null;
    patch.cerrado_at = null;
  }
  const { error, data } = await sb
    .from("soporte_tickets")
    .update(patch)
    .eq("empresa_id", cfg.empresa_id)
    .eq("id", ticket.id)
    .eq("estado_codigo", ticket.estado_codigo)
    .select("id");
  if (error || !data?.length) {
    if (error) console.error(LOG, "mover ticket", error.message);
    return false;
  }
  await registrarHistorial(sb, {
    empresaId: cfg.empresa_id,
    ticketId: ticket.id,
    usuarioId: cfg.usuario_bot_id,
    eventos: [
      {
        tipo_evento: eventoDeTransicion(ticket.estado_codigo, hacia),
        valor_anterior: ticket.estado_codigo,
        valor_nuevo: hacia,
        metadata: { bot_atc: true, nota },
      },
    ],
  });
  return true;
}

type TicketResuelto = { id: string; numero: number; asunto: string | null; descripcion: string | null; estado_codigo: string };

/** Una vuelta: avisa los tickets resueltos todavía no avisados de una empresa. */
export async function avisarTicketsResueltos(empresaId: string): Promise<number> {
  const sb = await getChatServiceClientForEmpresa(empresaId);
  const cfg = await leerConfigAtcBot(sb, empresaId);
  if (!cfg.activo || !cfg.usuario_bot_id) return 0;
  anotarGastosA(empresaId, "aviso_resuelto");

  const desde = new Date(Date.now() - DIAS_ATRAS * 24 * 3600_000).toISOString();
  const { data: ts } = await sb
    .from("soporte_tickets")
    .select("id, numero, asunto, descripcion, estado_codigo")
    .eq("empresa_id", empresaId)
    .eq("estado_codigo", "resuelto")
    // Sólo los que cargó el bot: los de los asesores los avisa y los mueve cada asesor.
    .eq("created_by", cfg.usuario_bot_id)
    .gte("resuelto_at", desde)
    .limit(100);
  let tickets = (ts ?? []) as TicketResuelto[];
  if (!tickets.length) return 0;

  const { data: ya } = await sb.from("atc_bot_ticket_avisos").select("ticket_id").in("ticket_id", tickets.map((t) => t.id));
  const avisados = new Set(((ya ?? []) as { ticket_id: string }[]).map((r) => r.ticket_id));
  tickets = tickets.filter((t) => !avisados.has(t.id));
  if (!tickets.length) return 0;

  // De qué chat salió cada ticket (queda en el historial de creación).
  const { data: hs } = await sb
    .from("soporte_ticket_historial")
    .select("ticket_id, metadata")
    .in("ticket_id", tickets.map((t) => t.id))
    .eq("tipo_evento", "creacion");
  const convDe = new Map<string, string>();
  for (const h of (hs ?? []) as { ticket_id: string; metadata: Record<string, unknown> | null }[]) {
    const c = h.metadata?.conversation_id;
    if (typeof c === "string" && c) convDe.set(h.ticket_id, c);
  }
  const convIds = [...new Set(tickets.map((t) => convDe.get(t.id)).filter((x): x is string => Boolean(x)))];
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

  // Agrupados por chat: un solo mensaje aunque se hayan resuelto varios.
  const porConv = new Map<string, TicketResuelto[]>();
  for (const t of tickets) {
    const c = convDe.get(t.id);
    if (!c || !convs.has(c)) continue;
    porConv.set(c, [...(porConv.get(c) ?? []), t]);
  }

  let enviados = 0;
  for (const [convId, lista] of porConv) {
    const conv = convs.get(convId)!;
    // Reservar antes de mandar: si otra instancia ya los tomó, no se repite el aviso.
    const { data: tomados } = await sb
      .from("atc_bot_ticket_avisos")
      .upsert(
        lista.map((t) => ({ ticket_id: t.id, empresa_id: empresaId, conversation_id: convId, numero: t.numero })),
        { onConflict: "ticket_id", ignoreDuplicates: true }
      )
      .select("ticket_id");
    const mios = new Set(((tomados ?? []) as { ticket_id: string }[]).map((r) => r.ticket_id));
    const aAvisar = lista.filter((t) => mios.has(t.id));
    if (!aAvisar.length) continue;

    try {
      const { data: ct } = await sb.from("chat_contacts").select("name, cliente_id").eq("id", conv.contact_id).maybeSingle();
      const contacto = (ct ?? {}) as { name?: string | null; cliente_id?: string | null };
      let clienteNombre: string | null = null;
      if (contacto.cliente_id) {
        const { data: cl } = await sb.from("clientes").select("nombre, empresa").eq("id", contacto.cliente_id).maybeSingle();
        const c = (cl ?? {}) as { nombre?: string | null; empresa?: string | null };
        clienteNombre = c.empresa?.trim() || c.nombre?.trim() || null;
      }
      // ¿Ya se habló hoy en este chat? Entonces no se vuelve a saludar.
      const { data: ult } = await sb
        .from("chat_messages")
        .select("created_at")
        .eq("conversation_id", convId)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const diaPy = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Asuncion" }).format(d);
      const ultimo = (ult as { created_at?: string } | null)?.created_at;
      const yaSaludado = Boolean(ultimo && diaPy(new Date(ultimo)) === diaPy(new Date()));
      const texto = await redactarAvisoResueltos({
        yaSaludado,
        clienteNombre,
        contactoNombre: contacto.name ?? null,
        tickets: aAvisar.map((t) => ({ numero: t.numero, asunto: limpiarAsunto(t.asunto), descripcion: t.descripcion })),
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
      await sb.from("atc_bot_ticket_avisos").update({ enviado: true, avisado_at: new Date().toISOString() }).in("ticket_id", aAvisar.map((t) => t.id));
      for (const t of aAvisar) await moverTicket(sb, cfg, t, "revision_cliente", "El bot de ATC le avisó al cliente que quedó resuelto.");
      enviados += aAvisar.length;
    } catch (e) {
      // No se pudo mandar: se libera para reintentar en la próxima vuelta.
      console.error(LOG, "aviso", e instanceof Error ? e.message : e);
      await sb.from("atc_bot_ticket_avisos").delete().in("ticket_id", aAvisar.map((t) => t.id)).eq("enviado", false);
    }
  }
  return enviados;
}

/** Saca prefijos como "**Título:**" o "Ticket 1 —" que quedan en algunos asuntos. */
export function limpiarAsunto(a: string | null): string {
  return String(a ?? "")
    .replace(/\*\*/g, "")
    .replace(/^\s*(t[íi]tulo|ticket\s*\d*)\s*[:—-]\s*/i, "")
    .replace(/…$/, "")
    .trim();
}

/** Arranca la revisión periódica (la llama instrumentation.ts al iniciar el servidor). */
export function iniciarAvisosTicketsAtc() {
  const g = globalThis as unknown as Record<string, boolean | undefined>;
  const CLAVE = "__neuraAtcBotTicketsResueltos";
  if (g[CLAVE]) return;
  g[CLAVE] = true;
  if (process.env.ATC_BOT_TICKETS_DISABLED === "1") return;
  const vuelta = async () => {
    try {
      const pool = getChatPostgresPool();
      if (!pool) return;
      const schema = assertAllowedChatDataSchema((process.env.APP_DB_SCHEMA ?? "neura").trim());
      const r = await pool.query(`SELECT empresa_id::text AS id FROM "${schema}".atc_bot_config WHERE activo`).catch(() => ({ rows: [] }));
      for (const row of r.rows as { id: string }[]) {
        const n = await avisarTicketsResueltos(row.id);
        if (n) console.info(LOG, `avisados ${n} tickets resueltos`);
        const { preguntarTicketsFaltaInfo } = await import("./tickets-preguntas");
        const q = await preguntarTicketsFaltaInfo(row.id);
        if (q) console.info(LOG, `preguntas de ${q} tickets pasadas al cliente`);
        // Rescate: mensajes de clientes que Nora no llegó a contestar (ej: llegaron mientras se
        // reiniciaba el sistema por un deploy y se perdió la espera de 30 s).
        const sinResp = await pool
          .query(
            `SELECT c.id::text AS id
               FROM "${schema}".chat_conversations c
               JOIN "${schema}".atc_bot_config k ON k.empresa_id = c.empresa_id
              WHERE c.empresa_id = $1::uuid AND c.queue_id = k.queue_id AND c.atc_bot_atiende
                AND c.status IN ('open','pending')
                AND (SELECT m.from_me FROM "${schema}".chat_messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) = false
                AND (SELECT max(m.created_at) FROM "${schema}".chat_messages m WHERE m.conversation_id = c.id)
                    BETWEEN now() - interval '30 minutes' AND now() - interval '75 seconds'
              LIMIT 10`,
            [row.id]
          )
          .catch(() => ({ rows: [] }));
        if (sinResp.rows.length) {
          const { atenderConversacionAtc } = await import("./atender");
          for (const c of sinResp.rows as { id: string }[]) {
            console.info(LOG, "rescate: respondiendo chat sin respuesta", c.id);
            void atenderConversacionAtc({ empresaId: row.id, conversationId: c.id });
          }
        }
      }
    } catch (e) {
      console.error(LOG, "vuelta", e instanceof Error ? e.message : e);
    }
  };
  const ciclo = () => {
    void vuelta().finally(() => setTimeout(ciclo, CADA_MS).unref?.());
  };
  setTimeout(ciclo, 90_000).unref?.();
}
