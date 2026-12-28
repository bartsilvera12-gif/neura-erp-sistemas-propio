import { NextResponse } from "next/server";
import { accesoAtcBot } from "@/lib/atc-bot/acceso";

export const dynamic = "force-dynamic";

/** GET /api/atc-bot/clientes?q= → clientes para simular en la prueba del bot. */
export async function GET(request: Request) {
  const a = await accesoAtcBot(request);
  if (!a.ok) return NextResponse.json({ ok: false, error: a.mensaje }, { status: a.status });
  if (!a.esAtc && !a.esAdmin) return NextResponse.json({ ok: false, error: "Sin permiso" }, { status: 403 });
  const q = (new URL(request.url).searchParams.get("q") ?? "").trim().replace(/[%,()]/g, " ");
  let query = a.sb.from("clientes").select("id, nombre, empresa").eq("empresa_id", a.empresaId).is("deleted_at", null).limit(15);
  if (q) query = query.or(`nombre.ilike.%${q}%,empresa.ilike.%${q}%`);
  const { data, error } = await query;
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 400 });
  return NextResponse.json({
    ok: true,
    clientes: ((data ?? []) as { id: string; nombre: string | null; empresa: string | null }[]).map((c) => ({
      id: c.id,
      nombre: c.empresa?.trim() || c.nombre?.trim() || "Cliente",
    })),
  });
}
