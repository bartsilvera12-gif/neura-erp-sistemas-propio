import { NextResponse } from "next/server";
import { accesoAtcBot } from "@/lib/atc-bot/acceso";

export const dynamic = "force-dynamic";

/** GET /api/atc-bot/gastos — lo que lleva gastado el bot de ATC: hoy (Paraguay), este mes y total. */
export async function GET(request: Request) {
  const a = await accesoAtcBot(request);
  if (!a.ok) return NextResponse.json({ ok: false, error: a.mensaje }, { status: a.status });
  if (!a.esAtc && !a.esAdmin) return NextResponse.json({ ok: true, visible: false });
  const filas: { fecha: string; usd: number | string | null }[] = [];
  for (let desde = 0; desde < 200_000; desde += 1000) {
    const { data, error } = await a.sb
      .from("atc_bot_gastos")
      .select("fecha, usd")
      .eq("empresa_id", a.empresaId)
      .order("id")
      .range(desde, desde + 999);
    if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
    const lote = (data ?? []) as { fecha: string; usd: number | string | null }[];
    filas.push(...lote);
    if (lote.length < 1000) break;
  }
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Asuncion" }).format(new Date());
  const mes = hoy.slice(0, 7);
  let h = 0, m = 0, t = 0, llamadasHoy = 0;
  for (const f of filas) {
    const u = Number(f.usd ?? 0);
    if (!Number.isFinite(u)) continue;
    t += u;
    if (f.fecha === hoy) { h += u; llamadasHoy++; }
    if (String(f.fecha).startsWith(mes)) m += u;
  }
  const red = (n: number) => Math.round(n * 100) / 100;
  return NextResponse.json({ ok: true, visible: true, hoy: red(h), mes: red(m), total: red(t), llamadas: filas.length, llamadas_hoy: llamadasHoy });
}
