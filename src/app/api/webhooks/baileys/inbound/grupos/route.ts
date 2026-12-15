/**
 * Nombres de los grupos de WhatsApp que manda el puente.
 *
 * El nombre de un grupo llega con cada mensaje, pero los chats de grupo que ya estaban en el inbox
 * quedaban con el nombre de algún integrante hasta que alguien volviera a escribir. El puente
 * manda la lista de sus grupos al conectarse, cada tanto y cuando un grupo cambia de nombre.
 *
 * Seguridad: mismo `x-bridge-secret` que el resto del puente.
 *
 * POST { empresaId, grupos: [{ id: "120363425155950362", nombre: "Ventas" }] }
 */
import { NextRequest, NextResponse } from "next/server";
import { getChatServiceClientForEmpresa } from "@/lib/supabase/chat-service-role-empresa";
import type { SupabaseAdmin } from "@/lib/chat/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const LOG = "[webhooks/baileys/inbound/grupos]";
const MAX_GRUPOS = 1000;

export async function POST(request: NextRequest) {
  const secret = (process.env.BAILEYS_BRIDGE_SECRET || "").trim();
  if (!secret) {
    console.error(LOG, "BAILEYS_BRIDGE_SECRET no configurado en el servidor");
    return NextResponse.json({ ok: false, error: "bridge_secret_not_configured" }, { status: 500 });
  }
  if ((request.headers.get("x-bridge-secret") || "").trim() !== secret) {
    return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  }

  const body = (await request.json().catch(() => null)) as {
    empresaId?: string;
    grupos?: { id?: string; nombre?: string }[];
  } | null;

  const empresaId = String(body?.empresaId ?? "").trim();
  const grupos = (Array.isArray(body?.grupos) ? body!.grupos! : [])
    .slice(0, MAX_GRUPOS)
    .map((g) => ({
      id: String(g?.id ?? "").replace(/\D+/g, ""),
      nombre: String(g?.nombre ?? "").trim().slice(0, 200),
    }))
    .filter((g) => /^120363\d{6,}$/.test(g.id) && g.nombre);
  if (!empresaId) {
    return NextResponse.json({ ok: false, error: "falta empresaId" }, { status: 400 });
  }
  if (grupos.length === 0) return NextResponse.json({ ok: true, renombrados: 0 });

  try {
    const supabase = (await getChatServiceClientForEmpresa(empresaId)) as unknown as SupabaseAdmin;
    const { data: filas, error } = await supabase
      .from("chat_contacts")
      .select("id, phone_number, name")
      .eq("empresa_id", empresaId)
      .in("phone_number", grupos.map((g) => g.id));
    if (error) throw new Error(error.message);

    const nombrePorId = new Map(grupos.map((g) => [g.id, g.nombre]));
    let renombrados = 0;
    for (const f of (filas ?? []) as { id: string; phone_number: string; name: string | null }[]) {
      const nombre = nombrePorId.get(String(f.phone_number));
      if (!nombre || nombre === f.name) continue;
      const { error: errUp } = await supabase
        .from("chat_contacts")
        .update({ name: nombre, updated_at: new Date().toISOString() })
        .eq("id", f.id)
        .eq("empresa_id", empresaId);
      if (errUp) console.warn(LOG, "renombrar_fallo", f.id, errUp.message);
      else renombrados++;
    }
    if (renombrados) console.info(LOG, "renombrados", { empresaId, renombrados });
    return NextResponse.json({ ok: true, renombrados });
  } catch (err) {
    console.error(LOG, "error", err instanceof Error ? err.message : err);
    return NextResponse.json({ ok: false, error: "internal_error" }, { status: 500 });
  }
}
