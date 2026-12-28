import { NextResponse } from "next/server";
import { accesoAtcBot } from "@/lib/atc-bot/acceso";
import { enHorarioAtencion } from "@/lib/atc-bot/config";

export const dynamic = "force-dynamic";

/** GET /api/atc-bot/config → la configuración del bot (agentes de ATC y admin). */
export async function GET(request: Request) {
  const a = await accesoAtcBot(request);
  if (!a.ok) return NextResponse.json({ ok: false, error: a.mensaje }, { status: a.status });
  if (!a.esAtc && !a.esAdmin) return NextResponse.json({ ok: false, error: "Sin permiso" }, { status: 403 });
  return NextResponse.json({ ok: true, config: a.cfg, en_horario: enHorarioAtencion(), puede_editar: a.esAdmin || a.esAtc });
}

/** PATCH /api/atc-bot/config { activo?, solo_fuera_de_horario?, instrucciones? } */
export async function PATCH(request: Request) {
  const a = await accesoAtcBot(request);
  if (!a.ok) return NextResponse.json({ ok: false, error: a.mensaje }, { status: a.status });
  if (!a.esAtc && !a.esAdmin) return NextResponse.json({ ok: false, error: "Sin permiso" }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  const cambios: Record<string, unknown> = { updated_at: new Date().toISOString(), updated_by: a.usuarioId };
  if (typeof body.activo === "boolean") cambios.activo = body.activo;
  if (typeof body.solo_fuera_de_horario === "boolean") cambios.solo_fuera_de_horario = body.solo_fuera_de_horario;
  if (typeof body.instrucciones === "string") cambios.instrucciones = body.instrucciones.slice(0, 8000);
  const { error } = await a.sb
    .from("atc_bot_config")
    .upsert({ empresa_id: a.empresaId, queue_id: a.cfg.queue_id, ...cambios }, { onConflict: "empresa_id" });
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  return NextResponse.json({ ok: true });
}
