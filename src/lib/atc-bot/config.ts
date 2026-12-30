import "server-only";
import type { AppSupabaseClient } from "@/lib/supabase/schema";

/**
 * Bot de IA de Atención al Cliente (ATC).
 *
 * Vive sólo en la cola "atencion al cliente" de Neura. Queda APAGADO hasta que
 * alguien lo prenda desde Conversaciones → Configuración → Bot ATC.
 */
export const EMPRESA_NEURA = "9fd29108-4b0f-4faf-9eee-c509f6227d47";
export const COLA_ATC_DEFAULT = "22c277ed-1250-4269-849c-772907128284";

/** Lo que escribe el bot queda con este automation_source (para distinguirlo en el hilo). */
export const AUTOMATION_SOURCE_BOT = "bot_atc";

/**
 * Usuarios con vista propia en la bandeja: pestaña "PM" (cola de project manager) además de
 * Asesor / Bot, y sin el acceso a la configuración del bot.
 */
export const VISTA_PM_POR_USUARIO: Record<string, { pmQueueId: string }> = {
  // Milagros Luján
  "5566a978-05b6-4300-8df1-b35e6b7d74dc": { pmQueueId: "18d6cd97-b793-4dfd-8add-d0584dc739c6" },
};

export type AtcBotConfig = {
  empresa_id: string;
  activo: boolean;
  queue_id: string;
  solo_fuera_de_horario: boolean;
  instrucciones: string | null;
  usuario_bot_id: string | null;
  /** Usuarios que reciben SIEMPRE el aviso de "necesita un asesor" (además del asesor del chat). */
  avisar_tambien: string[];
  updated_at: string | null;
};

const VACIA = (empresaId: string): AtcBotConfig => ({
  empresa_id: empresaId,
  activo: false,
  queue_id: COLA_ATC_DEFAULT,
  solo_fuera_de_horario: false,
  instrucciones: null,
  usuario_bot_id: null,
  avisar_tambien: [],
  updated_at: null,
});

/** Lee la configuración. Si la tabla todavía no existe o no hay fila, el bot está apagado. */
export async function leerConfigAtcBot(sb: AppSupabaseClient, empresaId: string): Promise<AtcBotConfig> {
  try {
    const { data, error } = await sb.from("atc_bot_config").select("*").eq("empresa_id", empresaId).maybeSingle();
    if (error || !data) return VACIA(empresaId);
    const r = data as Partial<AtcBotConfig>;
    return {
      empresa_id: empresaId,
      activo: r.activo === true,
      queue_id: r.queue_id || COLA_ATC_DEFAULT,
      solo_fuera_de_horario: r.solo_fuera_de_horario === true,
      instrucciones: r.instrucciones ?? null,
      usuario_bot_id: r.usuario_bot_id ?? null,
      avisar_tambien: Array.isArray(r.avisar_tambien) ? r.avisar_tambien.filter((x): x is string => typeof x === "string") : [],
      updated_at: r.updated_at ?? null,
    };
  } catch {
    return VACIA(empresaId);
  }
}

/** Horario de atención de los asesores (hora de Paraguay): lunes a viernes de 8 a 17 y sábados de 8 a 12. */
export function enHorarioAtencion(ahora = new Date()): boolean {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Asuncion",
    weekday: "short",
    hour: "numeric",
    hour12: false,
  }).formatToParts(ahora);
  const dia = partes.find((p) => p.type === "weekday")?.value ?? "";
  const hora = Number(partes.find((p) => p.type === "hour")?.value ?? "0") % 24;
  if (dia === "Sun") return false;
  if (dia === "Sat") return hora >= 8 && hora < 12;
  return hora >= 8 && hora < 17;
}

/** ¿El usuario es agente de la cola ATC? Sólo ellos (y los admin) ven el modo bot/asesor. */
export async function esAgenteAtc(
  sb: AppSupabaseClient,
  empresaId: string,
  usuarioId: string,
  queueId: string
): Promise<boolean> {
  const { data } = await sb
    .from("chat_agents")
    .select("id")
    .eq("empresa_id", empresaId)
    .eq("usuario_id", usuarioId)
    .eq("queue_id", queueId)
    .limit(1);
  return (data ?? []).length > 0;
}

const ROLES_ADMIN = new Set(["admin", "administrador", "super_admin", "owner"]);

export async function esAdminErp(sb: AppSupabaseClient, usuarioId: string): Promise<boolean> {
  const { data } = await sb.from("usuarios").select("rol").eq("id", usuarioId).maybeSingle();
  const rol = String((data as { rol?: string | null } | null)?.rol ?? "").trim().toLowerCase();
  return ROLES_ADMIN.has(rol);
}
