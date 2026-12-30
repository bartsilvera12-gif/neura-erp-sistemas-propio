import { NextResponse } from "next/server";
import { accesoAtcBot } from "@/lib/atc-bot/acceso";
import { VISTA_PM_POR_USUARIO } from "@/lib/atc-bot/config";

export const dynamic = "force-dynamic";

/**
 * GET /api/atc-bot/estado
 * Para la bandeja: si el usuario ve el modo bot/asesor, si el bot está prendido y qué
 * conversaciones lleva el bot ahora.
 */
export async function GET(request: Request) {
  const a = await accesoAtcBot(request);
  if (!a.ok) return NextResponse.json({ ok: false, error: a.mensaje }, { status: a.status });
  if (!a.esAtc && !a.esAdmin) return NextResponse.json({ ok: true, visible: false });
  const { data } = await a.sb
    .from("chat_conversations")
    .select("id")
    .eq("empresa_id", a.empresaId)
    .eq("atc_bot_atiende", true)
    .neq("status", "closed")
    .limit(500);

  // Vista PM (sólo para quien la tiene): chats suyos con mensajes sin leer, por pestaña.
  const pm = VISTA_PM_POR_USUARIO[a.usuarioId];
  let noLeidos: { pm: number; asesor: number } | null = null;
  if (pm) {
    const { data: ags } = await a.sb.from("chat_agents").select("id").eq("empresa_id", a.empresaId).eq("usuario_id", a.usuarioId);
    const agentIds = ((ags ?? []) as { id: string }[]).map((x) => x.id);
    noLeidos = { pm: 0, asesor: 0 };
    if (agentIds.length) {
      const { data: nl } = await a.sb
        .from("chat_conversations")
        .select("queue_id")
        .eq("empresa_id", a.empresaId)
        .in("assigned_agent_id", agentIds)
        .in("status", ["open", "pending"])
        .eq("atc_bot_atiende", false)
        .gt("unread_count", 0)
        .limit(1000);
      for (const r of (nl ?? []) as { queue_id: string | null }[]) {
        if (r.queue_id === pm.pmQueueId) noLeidos.pm++;
        else noLeidos.asesor++;
      }
    }
  }
  return NextResponse.json({
    ok: true,
    visible: true,
    activo: a.cfg.activo,
    queue_id: a.cfg.queue_id,
    bot_ids: ((data ?? []) as { id: string }[]).map((r) => r.id),
    pm_queue_id: VISTA_PM_POR_USUARIO[a.usuarioId]?.pmQueueId ?? null,
    puede_configurar: !VISTA_PM_POR_USUARIO[a.usuarioId],
    no_leidos: noLeidos,
  });
}
