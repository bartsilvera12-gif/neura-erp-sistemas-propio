import type { Pool } from "pg";
import type { AppSupabaseClient } from "@/lib/supabase/schema";

/**
 * El fueguito de la lista ("falta respuesta") cuenta sólo respuestas de una persona.
 * En ATC el bot es el que atiende: si el bot ya le contestó al cliente después de su último
 * mensaje y NO pidió un asesor, el chat no está pendiente. Si pidió asesor, sigue el fueguito.
 */
type FilaBot = { conversation_id: string; bot_at: string | null; pidio_at: string | null };

function aplicar(filas: FilaBot[], awaitingById: Record<string, string | null>, clientTurnById: Record<string, string | null>) {
  for (const f of filas) {
    const desde = awaitingById[f.conversation_id];
    if (!desde || !f.bot_at) continue;
    const bot = new Date(f.bot_at).getTime();
    const cliente = new Date(desde).getTime();
    if (!(bot >= cliente)) continue;
    const pidio = f.pidio_at ? new Date(f.pidio_at).getTime() : null;
    if (pidio != null && pidio >= cliente) continue; // pidió un asesor: sigue pendiente
    awaitingById[f.conversation_id] = null;
    clientTurnById[f.conversation_id] = f.bot_at;
  }
}

const pendientes = (ids: string[], awaitingById: Record<string, string | null>) => ids.filter((id) => awaitingById[id]);

/** Versión Postgres directo (bandeja por pool). Si el schema no tiene el bot, no hace nada. */
export async function ajustarEsperaPorBotPg(
  pool: Pool,
  tablaConversaciones: string,
  tablaMensajes: string,
  empresaId: string,
  ids: string[],
  awaitingById: Record<string, string | null>,
  clientTurnById: Record<string, string | null>
): Promise<void> {
  const cand = pendientes(ids, awaitingById);
  if (!cand.length) return;
  try {
    const r = await pool.query(
      `SELECT c.id::text AS conversation_id, c.atc_bot_pidio_asesor_at AS pidio_at,
              (SELECT max(m.created_at) FROM ${tablaMensajes} m WHERE m.conversation_id = c.id AND m.automation_source = 'bot_atc') AS bot_at
         FROM ${tablaConversaciones} c
        WHERE c.empresa_id = $1::uuid AND c.id = ANY($2::uuid[])`,
      [empresaId, cand]
    );
    aplicar(
      (r.rows as { conversation_id: string; bot_at: Date | string | null; pidio_at: Date | string | null }[]).map((x) => ({
        conversation_id: x.conversation_id,
        bot_at: x.bot_at ? new Date(x.bot_at).toISOString() : null,
        pidio_at: x.pidio_at ? new Date(x.pidio_at).toISOString() : null,
      })),
      awaitingById,
      clientTurnById
    );
  } catch {
    /* schema sin bot de ATC */
  }
}

/** Versión por cliente Supabase. */
export async function ajustarEsperaPorBot(
  sb: AppSupabaseClient,
  empresaId: string,
  ids: string[],
  awaitingById: Record<string, string | null>,
  clientTurnById: Record<string, string | null>
): Promise<void> {
  const cand = pendientes(ids, awaitingById);
  if (!cand.length) return;
  try {
    const [{ data: cs, error }, { data: ms }] = await Promise.all([
      sb.from("chat_conversations").select("id, atc_bot_pidio_asesor_at").eq("empresa_id", empresaId).in("id", cand),
      sb
        .from("chat_messages")
        .select("conversation_id, created_at")
        .in("conversation_id", cand)
        .eq("automation_source", "bot_atc")
        .order("created_at", { ascending: false })
        .limit(500),
    ]);
    if (error) return;
    const ultimoBot = new Map<string, string>();
    for (const m of (ms ?? []) as { conversation_id: string; created_at: string }[]) {
      if (!ultimoBot.has(m.conversation_id)) ultimoBot.set(m.conversation_id, m.created_at);
    }
    aplicar(
      ((cs ?? []) as { id: string; atc_bot_pidio_asesor_at: string | null }[]).map((c) => ({
        conversation_id: c.id,
        bot_at: ultimoBot.get(c.id) ?? null,
        pidio_at: c.atc_bot_pidio_asesor_at,
      })),
      awaitingById,
      clientTurnById
    );
  } catch {
    /* schema sin bot de ATC */
  }
}
