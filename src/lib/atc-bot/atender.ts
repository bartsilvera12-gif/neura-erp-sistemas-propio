import "server-only";
import type { AppSupabaseClient } from "@/lib/supabase/schema";
import { getChatServiceClientForEmpresa } from "@/lib/supabase/chat-service-role-empresa";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { getChatPostgresPool } from "@/lib/supabase/chat-pg-pool";
import { isLikelyUnexposedTenantChatSchema } from "@/lib/supabase/chat-data-schema";
import { sendConversationText } from "@/lib/chat/send-conversation-text";
import { clienteDelContacto } from "@/lib/clientes/cliente-de-contacto";
import { crearTipificacionConTicket } from "@/lib/soporte/tipificacion-ticket";
import { avisarPorPush } from "@/lib/cc/push-usuarios";
import { transcribirAudio, transcripcionConfigurada } from "./transcribir";
import { AUTOMATION_SOURCE_BOT, enHorarioAtencion, leerConfigAtcBot, type AtcBotConfig } from "./config";
import { anotarGastosA } from "./gastos";
import { pensarRespuesta, type ContextoCliente, type DecisionBot, type MensajeCharla, type TipoCierre } from "./motor";
import { ESTADO_PARA_CLIENTE, limpiarAsunto, moverTicket } from "./tickets-resueltos";
import { adjuntarAlTicket, adjuntosDelCliente, agregarNotaATicket, preguntasPendientes, registrarRespuestaCliente, ticketsRecibiendoDatos } from "./tickets-preguntas";

/** Tipificación de cierre de la cola para cada tipo (se busca por nombre, como la eligen los asesores). */
const CIERRES: Record<TipoCierre, { estado: string; sub: string }> = {
  consulta: { estado: "Consulta", sub: "Detalles" },
  sin_consulta: { estado: "Consulta", sub: "Sin consulta" },
  solicitud: { estado: "Soporte - Solicitud", sub: "CLIENTE SOLICITA NUEVA FUNCIONALIDAD" },
};

/** Finaliza el chat como lo haría un asesor: registro de cierre + conversación cerrada. */
async function finalizarChat(
  sb: AppSupabaseClient,
  cfg: AtcBotConfig,
  conv: { id: string; queue_id: string | null },
  cierre: NonNullable<DecisionBot["cerrar_chat"]>
) {
  const quiere = CIERRES[cierre.tipo];
  const { data: estados } = await sb
    .from("chat_queue_closure_states")
    .select("id, label")
    .eq("empresa_id", cfg.empresa_id)
    .eq("queue_id", conv.queue_id ?? cfg.queue_id);
  const estado = ((estados ?? []) as { id: string; label: string }[]).find((e) => e.label.trim().toLowerCase() === quiere.estado.toLowerCase()) ?? null;
  let sub: { id: string; label: string } | null = null;
  if (estado) {
    const { data: subs } = await sb
      .from("chat_queue_closure_substates")
      .select("id, label")
      .eq("empresa_id", cfg.empresa_id)
      .eq("closure_state_id", estado.id)
      .eq("is_active", true);
    sub = ((subs ?? []) as { id: string; label: string }[]).find((s) => s.label.trim().toLowerCase() === quiere.sub.toLowerCase()) ?? null;
  }
  const ahora = new Date().toISOString();
  const { error } = await sb.from("chat_conversation_closures").insert({
    empresa_id: cfg.empresa_id,
    conversation_id: conv.id,
    queue_id: conv.queue_id,
    closure_state_id: estado?.id ?? null,
    closure_substate_id: sub?.id ?? null,
    closure_state_label: estado?.label ?? quiere.estado,
    closure_substate_label: sub?.label ?? quiere.sub,
    comment: `Nora: ${cierre.comentario}`.slice(0, 1000),
    closed_at: ahora,
    closed_by_usuario_id: cfg.usuario_bot_id,
  });
  if (error) {
    console.error(LOG, "cierre", error.message);
    return;
  }
  await sb
    .from("chat_conversations")
    .update({ status: "closed", closed_at: ahora, closed_by_usuario_id: cfg.usuario_bot_id, updated_at: ahora, atc_bot_atiende: false })
    .eq("id", conv.id)
    .eq("empresa_id", cfg.empresa_id);
}

type AvisoPendiente = { ticket_id: string; numero: number; asunto: string; estado_codigo: string; avisado_at: string };

/** Tickets que el bot avisó como resueltos en este chat y el cliente todavía no confirmó. */
async function avisosPendientes(sb: AppSupabaseClient, conversationId: string): Promise<AvisoPendiente[]> {
  const { data } = await sb
    .from("atc_bot_ticket_avisos")
    .select("ticket_id, numero, avisado_at")
    .eq("conversation_id", conversationId)
    .eq("enviado", true)
    .is("resultado", null)
    .limit(20);
  const filas = (data ?? []) as { ticket_id: string; numero: number | null; avisado_at: string }[];
  if (!filas.length) return [];
  const { data: ts } = await sb
    .from("soporte_tickets")
    .select("id, numero, asunto, estado_codigo")
    .in("id", filas.map((f) => f.ticket_id));
  const porId = new Map(((ts ?? []) as { id: string; numero: number; asunto: string | null; estado_codigo: string }[]).map((t) => [t.id, t]));
  const out: AvisoPendiente[] = [];
  for (const f of filas) {
    const t = porId.get(f.ticket_id);
    // Si alguien ya lo movió a mano (cerró, reabrió), deja de esperar respuesta.
    if (!t || t.estado_codigo !== "revision_cliente") {
      await sb.from("atc_bot_ticket_avisos").update({ resultado: "sin_respuesta", resultado_at: new Date().toISOString() }).eq("ticket_id", f.ticket_id);
      continue;
    }
    out.push({ ticket_id: t.id, numero: t.numero, asunto: limpiarAsunto(t.asunto), estado_codigo: t.estado_codigo, avisado_at: f.avisado_at });
  }
  return out;
}

type SubestadoTicket = { familia_id: string; familia: string; estado_id: string; nombre: string; tipo: "error" | "cambio" };

/** Sub-estados de tipificación que abren ticket (los mismos que eligen los asesores en "Soporte"). */
async function subestadosTicket(sb: AppSupabaseClient, empresaId: string): Promise<SubestadoTicket[]> {
  const [{ data: ests }, { data: fams }] = await Promise.all([
    sb.from("tipificacion_estados").select("id, familia_id, nombre, activo, comportamiento").eq("empresa_id", empresaId),
    sb.from("tipificacion_familias").select("id, nombre").eq("empresa_id", empresaId),
  ]);
  const famNombre = new Map(((fams ?? []) as { id: string; nombre: string }[]).map((f) => [f.id, f.nombre]));
  return ((ests ?? []) as { id: string; familia_id: string; nombre: string; activo: boolean; comportamiento: string | null }[])
    .filter((e) => e.activo && (e.comportamiento === "ticket_error" || e.comportamiento === "ticket_cambio"))
    .map((e) => ({
      familia_id: e.familia_id,
      familia: famNombre.get(e.familia_id) ?? "",
      estado_id: e.id,
      nombre: e.nombre,
      tipo: e.comportamiento === "ticket_cambio" ? ("cambio" as const) : ("error" as const),
    }));
}

/** Tickets abiertos del cliente, para responder "ya está lo mío?". */
async function ticketsAbiertosDelCliente(sb: AppSupabaseClient, empresaId: string, clienteId: string, excluir: Set<number>) {
  const { data } = await sb
    .from("soporte_tickets")
    .select("numero, asunto, estado_codigo")
    .eq("empresa_id", empresaId)
    .eq("cliente_id", clienteId)
    .not("estado_codigo", "in", "(cerrado,cancelado)")
    .order("created_at", { ascending: false })
    .limit(15);
  return ((data ?? []) as { numero: number; asunto: string | null; estado_codigo: string }[])
    .filter((t) => !excluir.has(t.numero))
    .map((t) => ({ numero: t.numero, asunto: limpiarAsunto(t.asunto), estado: ESTADO_PARA_CLIENTE[t.estado_codigo] ?? t.estado_codigo }));
}

/**
 * Tickets de este chat avisados como resueltos en los últimos días, con la última nota de
 * desarrollo (la del cierre): así el bot puede contestar "¿por qué pasó?", "¿hay más casos?".
 */
async function resolucionesRecientes(
  sb: AppSupabaseClient,
  cfg: AtcBotConfig,
  conversationId: string
): Promise<{ numero: number; asunto: string; nota: string }[]> {
  const desde = new Date(Date.now() - 4 * 86400_000).toISOString();
  const { data: av } = await sb
    .from("atc_bot_ticket_avisos")
    .select("ticket_id")
    .eq("conversation_id", conversationId)
    .eq("enviado", true)
    .gte("avisado_at", desde)
    .limit(10);
  const ids = ((av ?? []) as { ticket_id: string }[]).map((a) => a.ticket_id);
  if (!ids.length) return [];
  const [{ data: ts }, { data: cs }] = await Promise.all([
    sb.from("soporte_tickets").select("id, numero, asunto").in("id", ids),
    sb
      .from("soporte_ticket_comentarios")
      .select("ticket_id, usuario_id, contenido, created_at")
      .in("ticket_id", ids)
      .order("created_at", { ascending: false })
      .limit(80),
  ]);
  const nota = new Map<string, string>();
  for (const c of (cs ?? []) as { ticket_id: string; usuario_id: string | null; contenido: string | null }[]) {
    if (nota.has(c.ticket_id) || c.usuario_id === cfg.usuario_bot_id) continue;
    const t = (c.contenido ?? "").trim();
    // Saltea los avisos cortos de "recibí el ticket / tomé el ticket".
    if (t.length < 120) continue;
    nota.set(c.ticket_id, t);
  }
  return ((ts ?? []) as { id: string; numero: number; asunto: string | null }[])
    .filter((t) => nota.has(t.id))
    .map((t) => ({ numero: t.numero, asunto: limpiarAsunto(t.asunto), nota: nota.get(t.id)! }));
}

/** Saca de la respuesta lo de "le paso con un asesor" cuando al final no se pasa. */
function sinMencionarAsesor(texto: string): string {
  if (!/asesor/i.test(texto)) return texto;
  let t = texto.replace(/,?\s*(y\s+)?(se\s+lo\s+|le\s+)?(paso|derivo|comunico|transfiero)\s+(con|a)\s+(un|una)\s+asesor[a]?[^.!?😊🙌]*/giu, "");
  t = t
    .split(/(?<=[.!?])\s+/)
    .filter((o) => !/asesor/i.test(o))
    .join(" ")
    .replace(/\s+([.,!?])/g, "$1")
    .replace(/\.{2,}/g, ".")
    .replace(/([^\s])(😊|🙌)/gu, "$1 $2")
    .trim();
  return t || texto;
}

const LOG = "[atc-bot]";
/** Espera antes de responder: el cliente suele mandar varios mensajes seguidos. */
const ESPERA_AGRUPAR_MS = 30_000;
/** Si un asesor habló en este lapso, el bot no se mete. */
const HORAS_SILENCIO_TRAS_ASESOR = 3;

type FilaMensaje = {
  id: string;
  from_me: boolean;
  message_type: string | null;
  content: string | null;
  raw_payload: unknown;
  sender_type: string | null;
  automation_source: string | null;
  created_at: string;
};

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));

function urlMedia(raw: unknown): string | null {
  const erp = (raw as { erp?: { public_url?: unknown } } | null)?.erp;
  return typeof erp?.public_url === "string" ? erp.public_url : null;
}

function transcripcionGuardada(raw: unknown): string | null {
  const t = (raw as { erp?: { transcripcion?: unknown } } | null)?.erp?.transcripcion;
  return typeof t === "string" && t.trim() ? t.trim() : null;
}

/**
 * Pasa a texto los audios recientes del cliente (Whisper, por Groq u OpenAI; ver transcribir.ts)
 * y guarda el texto en raw_payload.erp.transcripcion para no volver a pagarlo.
 * Sin clave configurada no hace nada: el bot pide que lo escriban.
 */
async function transcribirAudiosRecientes(sb: AppSupabaseClient, filas: FilaMensaje[]): Promise<void> {
  if (!transcripcionConfigurada()) return;
  const pendientes = filas
    .slice(-8)
    .filter((m) => !m.from_me && m.message_type === "audio" && !transcripcionGuardada(m.raw_payload) && urlMedia(m.raw_payload));
  for (const m of pendientes) {
    try {
      const r = await fetch(urlMedia(m.raw_payload)!, { signal: AbortSignal.timeout(30_000) });
      if (!r.ok) continue;
      const mime = r.headers.get("content-type") ?? "audio/ogg";
      const texto = await transcribirAudio(Buffer.from(await r.arrayBuffer()), mime);
      if (!texto) continue;
      const raw = (m.raw_payload && typeof m.raw_payload === "object" ? m.raw_payload : {}) as Record<string, unknown>;
      const erp = (raw.erp && typeof raw.erp === "object" ? raw.erp : {}) as Record<string, unknown>;
      const nuevo = { ...raw, erp: { ...erp, transcripcion: texto } };
      m.raw_payload = nuevo;
      await sb.from("chat_messages").update({ raw_payload: nuevo }).eq("id", m.id);
    } catch (e) {
      console.error(LOG, "transcribir", e instanceof Error ? e.message : e);
    }
  }
}

/**
 * Cuándo entró la conversación a la cola ATC transferida a mano desde otra cola (ej: comercial),
 * en los últimos 7 días; null si no. Lo que escribió el asesor de la otra cola ANTES de la
 * transferencia no cuenta como "un asesor la está atendiendo": el bot la puede tomar.
 */
async function entroTransferidaDeOtraCola(sb: AppSupabaseClient, cfg: AtcBotConfig, conversationId: string): Promise<string | null> {
  const desde = new Date(Date.now() - 7 * 24 * 3600_000).toISOString();
  const { data } = await sb
    .from("chat_routing_events")
    .select("event_type, payload, created_at")
    .eq("conversation_id", conversationId)
    .in("event_type", ["supervisor_assigned", "queue_changed", "manual_assign"])
    .gte("created_at", desde)
    .limit(50);
  const fechas = ((data ?? []) as { payload: Record<string, unknown> | null; created_at: string }[])
    .filter((e) => {
      const de = e.payload?.from_queue_id;
      return e.payload?.to_queue_id === cfg.queue_id && typeof de === "string" && de !== cfg.queue_id;
    })
    .map((e) => e.created_at)
    .sort();
  return fechas.length ? fechas[fechas.length - 1] : null;
}

/** Mensajes del hilo pasados al formato del motor. */
export function charlaDesdeMensajes(filas: FilaMensaje[]): MensajeCharla[] {
  const out: MensajeCharla[] = [];
  for (const m of filas) {
    const tipo = String(m.message_type ?? "text");
    if (["reaction", "revoke", "edit", "system", "errors", "sticker"].includes(tipo)) continue;
    const crudo = String(m.content ?? "").trim();
    // Lo que el bot no puede ver lo recibe marcado, para que pase a un asesor.
    const NO_VISIBLE: Record<string, string> = {
      video: "[El cliente mandó un VIDEO: no lo podés ver]",
      document: "[El cliente mandó un ARCHIVO/DOCUMENTO: no lo podés abrir]",
      unsupported: "[El cliente mandó algo que no se puede leer (ubicación, contacto, encuesta u otro)]",
    };
    const sinTexto = /^[[^]]+]$/.test(crudo);
    const texto = NO_VISIBLE[tipo] ? NO_VISIBLE[tipo] + (crudo && !sinTexto ? " Texto que lo acompaña: " + crudo : "") : crudo;
    const transcripto = tipo === "audio" ? transcripcionGuardada(m.raw_payload) : null;
    if (!m.from_me && transcripto) {
      out.push({ de: "cliente", texto: `(audio, transcripto) ${transcripto}` });
    } else if (!m.from_me) {
      out.push({
        de: "cliente",
        texto: tipo === "image" && texto === "[imagen]" ? "[captura]" : texto,
        imagenUrl: tipo === "image" ? urlMedia(m.raw_payload) : null,
        esAudio: tipo === "audio",
      });
    } else if (m.automation_source === AUTOMATION_SOURCE_BOT) {
      out.push({ de: "bot", texto });
    } else if (!m.automation_source) {
      out.push({ de: "asesor", texto });
    }
  }
  return out;
}

async function contextoDelCliente(
  sb: AppSupabaseClient,
  empresaId: string,
  contactId: string
): Promise<ContextoCliente & { clienteId: string | null }> {
  const { data: c } = await sb
    .from("chat_contacts")
    .select("name, phone_number, cliente_id, telefono_real")
    .eq("id", contactId)
    .maybeSingle();
  const contacto = (c ?? {}) as { name?: string | null; phone_number?: string | null; cliente_id?: string | null; telefono_real?: string | null };
  let clienteId = contacto.cliente_id ?? null;
  if (!clienteId) {
    const m = await clienteDelContacto(sb, empresaId, contacto.telefono_real || contacto.phone_number || null, contacto.name ?? null).catch(() => null);
    if (m && m.via !== "nombre") clienteId = m.cliente_id;
  }
  let clienteNombre: string | null = null;
  let proyectos: { id: string; titulo: string; temas?: string[] }[] = [];
  if (clienteId) {
    const [{ data: cl }, { data: pr }] = await Promise.all([
      sb.from("clientes").select("nombre, empresa").eq("id", clienteId).maybeSingle(),
      sb.from("proyectos").select("id, titulo").eq("empresa_id", empresaId).eq("cliente_id", clienteId).limit(30),
    ]);
    const clr = (cl ?? {}) as { nombre?: string | null; empresa?: string | null };
    clienteNombre = clr.empresa?.trim() || clr.nombre?.trim() || null;
    proyectos = ((pr ?? []) as { id: string; titulo: string | null }[]).map((p) => ({ id: p.id, titulo: p.titulo ?? "Sistema" }));
    // Con varios sistemas, de qué trata cada uno según sus últimos tickets (el nombre no siempre lo dice).
    if (proyectos.length > 1) {
      const { data: ts } = await sb
        .from("soporte_tickets")
        .select("proyecto_id, asunto")
        .eq("empresa_id", empresaId)
        .eq("cliente_id", clienteId)
        .order("created_at", { ascending: false })
        .limit(60);
      for (const p of proyectos) {
        p.temas = ((ts ?? []) as { proyecto_id: string | null; asunto: string | null }[])
          .filter((t) => t.proyecto_id === p.id && t.asunto)
          .slice(0, 6)
          .map((t) => limpiarAsunto(t.asunto).slice(0, 90));
      }
    }
  }
  return { clienteId, clienteNombre, contactoNombre: contacto.name ?? null, proyectos };
}

/** Avisa a los asesores de ATC: campanita + ventanita en el ERP y push al celular. */
async function avisarAsesores(
  sb: AppSupabaseClient,
  cfg: AtcBotConfig,
  conv: { id: string; assigned_agent_id: string | null },
  quien: string,
  d: NonNullable<DecisionBot["pasar_a_asesor"]>
) {
  const { data: agentes } = await sb
    .from("chat_agents")
    .select("id, usuario_id, is_active")
    .eq("empresa_id", cfg.empresa_id)
    .eq("queue_id", cfg.queue_id);
  const filas = (agentes ?? []) as { id: string; usuario_id: string; is_active: boolean | null }[];
  const asignado = filas.find((a) => a.id === conv.assigned_agent_id);
  const usuarios = [
    ...new Set([
      ...(asignado ? [asignado.usuario_id] : filas.filter((a) => a.is_active !== false).map((a) => a.usuario_id)),
      ...cfg.avisar_tambien,
    ]),
  ];
  if (!usuarios.length) return;
  const esCapacitacion = /capacitaci/i.test(d.motivo);
  const esCampana = /campa/i.test(d.motivo);
  const esComprobante = /comprobante|pago/i.test(d.motivo);
  const titulo = esCapacitacion
    ? "Cliente pide una capacitación"
    : esCampana
    ? "Campaña: el cliente necesita un asesor"
    : esComprobante
    ? "Cliente mandó comprobante de pago"
    : `${d.urgente ? "🚨 " : ""}Cliente necesita un asesor`;
  const cuerpo = `${quien}: ${d.resumen}`.slice(0, 300);
  const { error } = await sb.from("usuario_notificaciones").insert(
    usuarios.map((u) => ({
      empresa_id: cfg.empresa_id,
      usuario_id: u,
      tipo: "conversacion_asignada",
      titulo,
      cuerpo,
      actor_id: cfg.usuario_bot_id,
      metadata: { conversation_id: conv.id, atc_pide_asesor: true, motivo: d.motivo, urgente: d.urgente },
    }))
  );
  if (error) console.error(LOG, "aviso a asesores", error.message);
  void avisarPorPush({
    empresaId: cfg.empresa_id,
    usuarioIds: usuarios,
    titulo,
    cuerpo,
    ruta: `/m/asesor/conversaciones/${conv.id}`,
    agrupar: `atc-${conv.id}`,
  });
}

/**
 * Se llama (en segundo plano) después de guardar un mensaje entrante del cliente.
 * No hace nada si el bot está apagado o la conversación no es de la cola ATC.
 */
export async function atenderConversacionAtc(args: {
  empresaId: string;
  conversationId: string;
  mensajeId?: string | null;
}): Promise<void> {
  try {
    const sb = await getChatServiceClientForEmpresa(args.empresaId);
    const cfg = await leerConfigAtcBot(sb, args.empresaId);
    if (!cfg.activo) return;
    anotarGastosA(args.empresaId, "chat");

    const { data: c } = await sb
      .from("chat_conversations")
      .select("id, queue_id, contact_id, channel_id, assigned_agent_id, atc_bot_atiende, atc_bot_pidio_asesor_at, status")
      .eq("id", args.conversationId)
      .eq("empresa_id", args.empresaId)
      .maybeSingle();
    const conv = c as {
      id: string;
      queue_id: string | null;
      contact_id: string;
      channel_id: string;
      assigned_agent_id: string | null;
      atc_bot_atiende: boolean;
      atc_bot_pidio_asesor_at: string | null;
    } | null;
    if (!conv || conv.queue_id !== cfg.queue_id) return;

    await dormir(ESPERA_AGRUPAR_MS);

    const { data: ms } = await sb
      .from("chat_messages")
      .select("id, from_me, message_type, content, raw_payload, sender_type, automation_source, created_at")
      .eq("conversation_id", conv.id)
      .order("created_at", { ascending: false })
      .limit(40);
    const filas = ((ms ?? []) as FilaMensaje[]).reverse();
    const ultimo = filas[filas.length - 1];
    // Llegó otro mensaje después: lo atiende esa otra llamada.
    if (!ultimo || ultimo.from_me) return;
    if (args.mensajeId && ultimo.id !== args.mensajeId) return;

    const ultimoAsesor = [...filas].reverse().find((m) => m.from_me && !m.automation_source);
    // El cliente está contestando el aviso de "ya quedó resuelto" del bot (nadie de ATC escribió después).
    const pendientes = await avisosPendientes(sb, conv.id);
    const preguntas = await preguntasPendientes(sb, conv.id);
    const ultimoAviso = [...pendientes.map((p) => p.avisado_at), ...preguntas.map((p) => p.preguntado_at)].sort().pop() ?? null;
    const contestaAviso = Boolean(ultimoAviso && (!ultimoAsesor || new Date(ultimoAsesor.created_at) < new Date(ultimoAviso)));
    const asesorReciente =
      ultimoAsesor && Date.now() - new Date(ultimoAsesor.created_at).getTime() < HORAS_SILENCIO_TRAS_ASESOR * 3600_000;

    if (contestaAviso) {
      if (!conv.atc_bot_atiende) await sb.from("chat_conversations").update({ atc_bot_atiende: true }).eq("id", conv.id);
    } else if (conv.atc_bot_atiende) {
      // Un asesor escribió después del último mensaje del bot: la charla pasa a él.
      const ultimoBot = [...filas].reverse().find((m) => m.automation_source === AUTOMATION_SOURCE_BOT);
      if (ultimoAsesor && (!ultimoBot || ultimoAsesor.created_at > ultimoBot.created_at)) {
        await sb.from("chat_conversations").update({ atc_bot_atiende: false }).eq("id", conv.id);
        return;
      }
    } else {
      // ¿El bot toma esta conversación? Sólo si nadie la está atendiendo.
      const enHorario = enHorarioAtencion();
      if (cfg.solo_fuera_de_horario && enHorario) return;
      if (asesorReciente) {
        // Si vino transferida de otra cola (ej: comercial) y el último asesor que escribió es de
        // antes de la transferencia, nadie de ATC la tomó todavía: la atiende el bot.
        const transferidaAt = await entroTransferidaDeOtraCola(sb, cfg, conv.id);
        if (!transferidaAt || !ultimoAsesor || new Date(ultimoAsesor.created_at) > new Date(transferidaAt)) return;
      }
      if (conv.atc_bot_pidio_asesor_at && Date.now() - new Date(conv.atc_bot_pidio_asesor_at).getTime() < HORAS_SILENCIO_TRAS_ASESOR * 3600_000) return;
      await sb.from("chat_conversations").update({ atc_bot_atiende: true }).eq("id", conv.id);
    }

    await transcribirAudiosRecientes(sb, filas);
    const ctxBase = await contextoDelCliente(sb, args.empresaId, conv.contact_id);

    // Número sin proyecto (no es cliente con sistema cargado): Nora saluda y lo pasa a un asesor.
    if (!(ctxBase.proyectos ?? []).length && !contestaAviso) {
      const h = Number(new Intl.DateTimeFormat("en-US", { timeZone: "America/Asuncion", hour: "numeric", hour12: false }).format(new Date())) % 24;
      const saludo = h < 12 ? "Buen día" : h < 19 ? "Buenas tardes" : "Buenas noches";
      const texto = `${saludo}! Le saluda Nora, la asistente virtual de Neura 😊 Enseguida le comunico con un asesor para ayudarle.`;
      const dataSchema = await fetchDataSchemaForEmpresaId(args.empresaId);
      const pool = getChatPostgresPool();
      await sendConversationText({
        supabase: sb,
        pool,
        tenantPg: Boolean(pool && isLikelyUnexposedTenantChatSchema(dataSchema)),
        dataSchema,
        empresaId: args.empresaId,
        conversationId: conv.id,
        contactId: conv.contact_id,
        channelId: conv.channel_id,
        text: texto,
        senderType: "ai",
        automationSource: AUTOMATION_SOURCE_BOT,
      });
      const lo = filas
        .filter((m) => !m.from_me)
        .slice(-4)
        .map((m) => {
          const tr = (m.raw_payload as { erp?: { transcripcion?: string } } | null)?.erp?.transcripcion;
          return (tr || m.content || "").trim();
        })
        .filter(Boolean)
        .join(" / ");
      await sb
        .from("chat_conversations")
        .update({ atc_bot_atiende: false, atc_bot_pidio_asesor_at: new Date().toISOString() })
        .eq("id", conv.id);
      await avisarAsesores(sb, cfg, conv, ctxBase.clienteNombre ?? ctxBase.contactoNombre ?? "Número sin proyecto", {
        motivo: "número sin proyecto cargado",
        resumen: (lo ? `Escribió: ${lo}` : "Escribió al WhatsApp de soporte.").slice(0, 500),
        urgente: false,
      });
      return;
    }
    const enRevision = pendientes.map((p) => ({ numero: p.numero, asunto: p.asunto }));
    const subestados = await subestadosTicket(sb, args.empresaId).catch(() => [] as SubestadoTicket[]);
    const recibiendo = await ticketsRecibiendoDatos(sb, conv.id).catch(() => [] as { ticket_id: string; numero: number }[]);
    const ctx = {
      ...ctxBase,
      subestadosTicket: subestados.map((s) => ({ nombre: s.nombre, tipo: s.tipo })),
      ticketsFaltaInfo: preguntas.map((p) => ({ numero: p.numero, preguntas: p.preguntas })),
      ticketsRecibiendoDatos: recibiendo.map((r) => ({ numero: r.numero, asunto: "" })),
      ticketsEnRevision: enRevision,
      resolucionesTickets: await resolucionesRecientes(sb, cfg, conv.id).catch(() => []),
      ticketsAbiertos: ctxBase.clienteId
        ? await ticketsAbiertosDelCliente(sb, args.empresaId, ctxBase.clienteId, new Set(enRevision.map((t) => t.numero))).catch(() => [])
        : [],
    };
    // ¿Hoy ya saludó alguien nuestro? (Nora, o un asesor con un saludo; los avisos automáticos de ticket no cuentan)
    const inicioHoyPy = new Date(`${new Intl.DateTimeFormat("en-CA", { timeZone: "America/Asuncion" }).format(new Date())}T00:00:00-03:00`).toISOString();
    const { data: nuestrosHoy } = await sb
      .from("chat_messages")
      .select("content, automation_source")
      .eq("conversation_id", conv.id)
      .eq("from_me", true)
      .gte("created_at", inicioHoyPy)
      .limit(50);
    const saludadoHoy = ((nuestrosHoy ?? []) as { content: string | null; automation_source: string | null }[]).some(
      (m) => m.automation_source === AUTOMATION_SOURCE_BOT || /\b(buen[oa]s?\s+(d[ií]as?|tardes|noches)|le saluda|hola)\b/i.test(m.content ?? "")
    );
    const decision = await pensarRespuesta({
      charla: charlaDesdeMensajes(filas),
      ctx,
      enHorario: enHorarioAtencion(),
      instruccionesExtra: cfg.instrucciones,
      saludadoHoy,
    });

    // Mientras pensaba llegó otro mensaje del cliente: esa otra vuelta responde con todo junto.
    // (Evita respuestas dobles, tickets repetidos y avisos duplicados cuando escribe en ráfaga.)
    {
      const { data: ult } = await sb
        .from("chat_messages")
        .select("id, from_me")
        .eq("conversation_id", conv.id)
        .eq("from_me", false)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      const ultimoCliente = ult as { id: string } | null;
      if (ultimoCliente && ultimoCliente.id !== ultimo.id) return;
    }

    // Datos nuevos para tickets abiertos: van como nota (con fotos) en vez de abrir tickets repetidos.
    if (decision.notas_tickets.length && ctx.clienteId) {
      const { data: abiertos } = await sb
        .from("soporte_tickets")
        .select("id, numero")
        .eq("empresa_id", args.empresaId)
        .eq("cliente_id", ctx.clienteId)
        .in("numero", decision.notas_tickets.map((n) => n.numero));
      const idDe = new Map(((abiertos ?? []) as { id: string; numero: number }[]).map((t) => [t.numero, t.id]));
      const desdeFotos = new Date(Date.now() - 2 * 3600_000).toISOString();
      for (const n of decision.notas_tickets) {
        const id = idDe.get(n.numero);
        if (id) await agregarNotaATicket(sb, cfg, conv.id, id, n.nota, desdeFotos).catch((e) => console.error(LOG, "nota ticket", e instanceof Error ? e.message : e));
      }
    }
    // Respuestas a preguntas de desarrollo: van al ticket (con las fotos) y el ticket vuelve a "En proceso".
    for (const r of decision.respuestas_tickets) {
      const p = preguntas.find((x) => x.numero === r.numero);
      if (p) await registrarRespuestaCliente(sb, cfg, conv.id, p, r.respuesta).catch((e) => console.error(LOG, "respuesta ticket", e instanceof Error ? e.message : e));
    }
    // Tickets avisados como resueltos: el cliente confirmó (se cierran) o sigue fallando (se reabren).
    let pasar = decision.pasar_a_asesor;
    for (const p of pendientes) {
      const ok = decision.tickets_confirmados.includes(p.numero);
      const mal = !ok && decision.tickets_con_problema.includes(p.numero);
      if (!ok && !mal) continue;
      await moverTicket(
        sb,
        cfg,
        { id: p.ticket_id, estado_codigo: p.estado_codigo },
        ok ? "cerrado" : "reabierto",
        ok ? "El cliente confirmó por WhatsApp que funciona bien." : "El cliente avisó por WhatsApp que sigue con problema."
      );
      await sb
        .from("atc_bot_ticket_avisos")
        .update({ resultado: ok ? "confirmado" : "con_problema", resultado_at: new Date().toISOString() })
        .eq("ticket_id", p.ticket_id);
    }
    // Si el tema quedó en un ticket (nuevo, reabierto o con nota), no se pasa a un asesor por cosas
    // de sistema: lo trabaja desarrollo. Sólo sigue el pase si es por algo que necesita a una persona.
    if (
      pasar &&
      !pasar.urgente &&
      (decision.tickets.length > 0 || decision.notas_tickets.length > 0 || decision.tickets_con_problema.length > 0) &&
      !/asesor|persona|llam|pago|pag[oó]|comprobante|transfer|campa|capacit|reuni|molest|reclam|precio|baja|contrat|acceso|contrase|usuario/i.test(`${pasar.motivo}`)
    ) {
      console.info(LOG, "pase a asesor evitado (quedó en ticket):", pasar.motivo);
      pasar = null;
      decision.respuesta = sinMencionarAsesor(decision.respuesta);
    }
    // Tickets (uno por pedido). Sin cliente identificado no se puede: pasa a un asesor.
    if (decision.tickets.length && !ctx.clienteId && !pasar) {
      pasar = { motivo: "cliente no identificado", resumen: "Reportó algo para ticket pero no se reconoció el cliente.", urgente: false };
    }
    if (decision.tickets.length && ctx.clienteId) {
      for (const t of decision.tickets) {
        const r = await crearTipificacionConTicket(
          {
            ok: true,
            empresaId: args.empresaId,
            usuarioId: cfg.usuario_bot_id ?? "",
            rol: null,
            puedeConfigurar: false,
            veDashboard: false,
            sb,
          },
          {
            clienteId: ctx.clienteId,
            tipoGestion: t.tipo === "error" ? "Error" : "Cambio",
            observacion: `Nora: ${t.titulo}`.slice(0, 5000),
            usuario: { id: cfg.usuario_bot_id, nombre: "Nora" },
            authUser: null,
            datosTicket: { proyecto_id: t.proyecto_id, clasificacion_codigo: t.clasificacion, descripcion: `${t.titulo.replace(/\*\*/g, "").trim()}\n\n${t.descripcion}` },
            exigirProyecto: false,
            origen: "conversacion",
            conversationId: conv.id,
          }
        ).catch((e) => ({ ok: false as const, mensaje: e instanceof Error ? e.message : String(e), status: 500 }));
        if (!r.ok) {
          console.error(LOG, "ticket", r.mensaje);
          continue;
        }
        // Las fotos/PDF que mandó el cliente en esta charla van adjuntas al ticket (desarrollo las necesita).
        await adjuntarAlTicket(
          sb,
          cfg,
          r.ticket_id,
          await adjuntosDelCliente(sb, conv.id, new Date(Date.now() - 6 * 3600_000).toISOString())
        ).catch(() => 0);
        // Motivo (Estado / Sub-estado) como lo cargan los asesores, para que no quede "Sub-estado no cargado".
        const sub = subestados.find((s) => s.nombre === t.subestado);
        if (sub) {
          await sb
            .from("tipificaciones")
            .update({ tipo_gestion: sub.familia, resultado: sub.nombre, familia_id: sub.familia_id, estado_id: sub.estado_id })
            .eq("empresa_id", args.empresaId)
            .eq("id", r.tipificacion_id);
        }
      }
    }

    if (decision.respuesta) {
      const dataSchema = await fetchDataSchemaForEmpresaId(args.empresaId);
      const pool = getChatPostgresPool();
      await sendConversationText({
        supabase: sb,
        pool,
        tenantPg: Boolean(pool && isLikelyUnexposedTenantChatSchema(dataSchema)),
        dataSchema,
        empresaId: args.empresaId,
        conversationId: conv.id,
        contactId: conv.contact_id,
        channelId: conv.channel_id,
        text: decision.respuesta,
        senderType: "ai",
        automationSource: AUTOMATION_SOURCE_BOT,
      });
    }

    // Tema terminado: finaliza el chat (se vuelve a abrir solo si el cliente escribe de nuevo).
    // No si pasa a un asesor, si quedan tickets por confirmar o si un pedido de asesor sigue sin respuesta.
    const quedanPorConfirmar =
      pendientes.some((p) => !decision.tickets_confirmados.includes(p.numero) && !decision.tickets_con_problema.includes(p.numero)) ||
      preguntas.some((p) => !decision.respuestas_tickets.some((r) => r.numero === p.numero));
    // Si después del pedido de asesor se le avisó que lo suyo quedó resuelto y ahora lo confirma,
    // ese pedido ya no está pendiente: el tema terminó.
    const resueltoTrasPedido = Boolean(
      conv.atc_bot_pidio_asesor_at &&
        pendientes.some(
          (p) => decision.tickets_confirmados.includes(p.numero) && new Date(p.avisado_at) > new Date(conv.atc_bot_pidio_asesor_at as string)
        )
    );
    const pidioAsesorSinRespuesta = Boolean(
      !resueltoTrasPedido &&
      conv.atc_bot_pidio_asesor_at &&
        Date.now() - new Date(conv.atc_bot_pidio_asesor_at).getTime() < HORAS_SILENCIO_TRAS_ASESOR * 3600_000 &&
        (!ultimoAsesor || new Date(ultimoAsesor.created_at) < new Date(conv.atc_bot_pidio_asesor_at))
    );
    if (decision.cerrar_chat && decision.respuesta && !pasar && !quedanPorConfirmar && !pidioAsesorSinRespuesta) {
      await finalizarChat(sb, cfg, conv, decision.cerrar_chat);
      if (resueltoTrasPedido) await sb.from("chat_conversations").update({ atc_bot_pidio_asesor_at: null }).eq("id", conv.id);
    }

    if (pasar) {
      await sb
        .from("chat_conversations")
        .update({ atc_bot_atiende: false, atc_bot_pidio_asesor_at: new Date().toISOString() })
        .eq("id", conv.id);
      await avisarAsesores(sb, cfg, conv, ctx.clienteNombre ?? ctx.contactoNombre ?? "Cliente", pasar);
    }
  } catch (e) {
    console.error(LOG, "error", e instanceof Error ? e.message : String(e));
  }
}
