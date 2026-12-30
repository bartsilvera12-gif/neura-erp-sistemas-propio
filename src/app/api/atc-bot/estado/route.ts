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
  return NextResponse.json({
    ok: true,
    visible: true,
    activo: a.cfg.activo,
    queue_id: a.cfg.queue_id,
    bot_ids: ((data ?? []) as { id: string }[]).map((r) => r.id),
    pm_queue_id: VISTA_PM_POR_USUARIO[a.usuarioId]?.pmQueueId ?? null,
    puede_configurar: !VISTA_PM_POR_USUARIO[a.usuarioId],
  });
}
