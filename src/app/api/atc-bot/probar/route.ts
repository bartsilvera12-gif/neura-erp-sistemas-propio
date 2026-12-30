import { NextResponse } from "next/server";
import { accesoAtcBot } from "@/lib/atc-bot/acceso";
import { enHorarioAtencion } from "@/lib/atc-bot/config";
import { pensarRespuesta, type MensajeCharla } from "@/lib/atc-bot/motor";
import { anotarGastosA } from "@/lib/atc-bot/gastos";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * POST /api/atc-bot/probar { charla: MensajeCharla[], cliente_id?, fuera_de_horario? }
 * Prueba del bot: devuelve lo que respondería y haría, SIN mandar nada por WhatsApp
 * ni crear tickets.
 */
export async function POST(request: Request) {
  const a = await accesoAtcBot(request);
  if (!a.ok) return NextResponse.json({ ok: false, error: a.mensaje }, { status: a.status });
  if (!a.esAtc && !a.esAdmin) return NextResponse.json({ ok: false, error: "Sin permiso" }, { status: 403 });
  const body = (await request.json().catch(() => ({}))) as {
    charla?: MensajeCharla[];
    cliente_id?: string | null;
    fuera_de_horario?: boolean;
    instrucciones?: string | null;
  };
  const charla = (Array.isArray(body.charla) ? body.charla : [])
    .filter((m) => m && (m.de === "cliente" || m.de === "bot") && typeof m.texto === "string")
    .slice(-40);
  let clienteNombre: string | null = null;
  let proyectos: { id: string; titulo: string }[] = [];
  if (body.cliente_id) {
    const [{ data: cl }, { data: pr }] = await Promise.all([
      a.sb.from("clientes").select("nombre, empresa").eq("empresa_id", a.empresaId).eq("id", body.cliente_id).maybeSingle(),
      a.sb.from("proyectos").select("id, titulo").eq("empresa_id", a.empresaId).eq("cliente_id", body.cliente_id).limit(30),
    ]);
    const c = (cl ?? {}) as { nombre?: string | null; empresa?: string | null };
    clienteNombre = c.empresa?.trim() || c.nombre?.trim() || null;
    proyectos = ((pr ?? []) as { id: string; titulo: string | null }[]).map((p) => ({ id: p.id, titulo: p.titulo ?? "Sistema" }));
  }
  anotarGastosA(a.empresaId, "prueba");
  try {
    const decision = await pensarRespuesta({
      charla,
      ctx: { clienteNombre, contactoNombre: null, proyectos },
      enHorario: body.fuera_de_horario ? false : enHorarioAtencion(),
      instruccionesExtra: typeof body.instrucciones === "string" ? body.instrucciones : a.cfg.instrucciones,
    });
    const tituloProyecto = new Map(proyectos.map((p) => [p.id, p.titulo]));
    return NextResponse.json({
      ok: true,
      decision: {
        ...decision,
        tickets: decision.tickets.map((t) => ({ ...t, proyecto: t.proyecto_id ? tituloProyecto.get(t.proyecto_id) ?? null : null })),
      },
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : "Error" }, { status: 500 });
  }
}
