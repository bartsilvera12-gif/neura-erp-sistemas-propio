import { NextResponse } from "next/server";
import { accesoAtcBot } from "@/lib/atc-bot/acceso";

export const dynamic = "force-dynamic";

/**
 * POST /api/atc-bot/conversaciones/[id] { modo: "asesor" | "bot" }
 *  - asesor: "Tomar conversación" → el bot deja de responder.
 *  - bot: "Pasar al bot" → el bot vuelve a responder desde el próximo mensaje del cliente.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const a = await accesoAtcBot(request);
  if (!a.ok) return NextResponse.json({ ok: false, error: a.mensaje }, { status: a.status });
  if (!a.esAtc && !a.esAdmin) return NextResponse.json({ ok: false, error: "Sin permiso" }, { status: 403 });
  const { id } = await params;
  const body = (await request.json().catch(() => ({}))) as { modo?: string };
  if (body.modo !== "asesor" && body.modo !== "bot") {
    return NextResponse.json({ ok: false, error: "Modo inválido" }, { status: 400 });
  }
  const { data: conv } = await a.sb
    .from("chat_conversations")
    .select("id, queue_id")
    .eq("id", id)
    .eq("empresa_id", a.empresaId)
    .maybeSingle();
  if (!conv) return NextResponse.json({ ok: false, error: "No existe esa conversación" }, { status: 404 });
  if ((conv as { queue_id: string | null }).queue_id !== a.cfg.queue_id) {
    return NextResponse.json({ ok: false, error: "El bot sólo atiende la cola de Atención al Cliente" }, { status: 400 });
  }
  const cambios =
    body.modo === "bot"
      ? { atc_bot_atiende: true, atc_bot_pidio_asesor_at: null }
      : { atc_bot_atiende: false };
  const { error } = await a.sb.from("chat_conversations").update(cambios).eq("id", id).eq("empresa_id", a.empresaId);
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true, modo: body.modo });
}
