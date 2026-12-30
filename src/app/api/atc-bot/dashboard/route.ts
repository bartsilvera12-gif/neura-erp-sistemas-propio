import { NextResponse } from "next/server";
import { accesoAtcBot } from "@/lib/atc-bot/acceso";
import { AUTOMATION_SOURCE_BOT } from "@/lib/atc-bot/config";

export const dynamic = "force-dynamic";

const TZ = "America/Asuncion";
const diaPy = (d: Date | string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(typeof d === "string" ? new Date(d) : d);
/** Inicio del día de Paraguay (UTC-3) en ISO. */
const inicioDia = (f: string) => new Date(`${f}T00:00:00-03:00`).toISOString();

async function todo<T>(q: (desde: number, hasta: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < 100_000; i += 1000) {
    const { data, error } = await q(i, i + 999);
    if (error) throw new Error(error.message);
    const lote = (data ?? []) as T[];
    out.push(...lote);
    if (lote.length < 1000) break;
  }
  return out;
}

/**
 * GET /api/atc-bot/dashboard?dias=14
 * Tablero del bot de ATC: gasto, chats atendidos, derivaciones, tickets, cierres y avisos.
 */
export async function GET(request: Request) {
  const a = await accesoAtcBot(request);
  if (!a.ok) return NextResponse.json({ ok: false, error: a.mensaje }, { status: a.status });
  if (!a.esAtc && !a.esAdmin) return NextResponse.json({ ok: true, visible: false });
  const url = new URL(request.url);
  const dias = Math.min(90, Math.max(1, Number(url.searchParams.get("dias")) || 14));
  const hoy = diaPy(new Date());
  const desdeDia = diaPy(new Date(Date.now() - (dias - 1) * 86400_000));
  const desde = inicioDia(desdeDia);
  const emp = a.empresaId;
  const bot = a.cfg.usuario_bot_id;
  const sb = a.sb;

  try {
    const [gastos, mensajes, avisosAsesor, tickets, cierres, avisos, preguntas] = await Promise.all([
      todo<{ fecha: string; usd: number | string | null }>((i, j) =>
        sb.from("atc_bot_gastos").select("fecha, usd").eq("empresa_id", emp).order("id").range(i, j)
      ),
      todo<{ conversation_id: string; created_at: string }>((i, j) =>
        sb
          .from("chat_messages")
          .select("conversation_id, created_at")
          .eq("empresa_id", emp)
          .eq("automation_source", AUTOMATION_SOURCE_BOT)
          .gte("created_at", desde)
          .order("created_at")
          .range(i, j)
      ),
      todo<{ created_at: string; cuerpo: string | null; metadata: Record<string, unknown> | null }>((i, j) =>
        sb
          .from("usuario_notificaciones")
          .select("created_at, cuerpo, metadata")
          .eq("empresa_id", emp)
          .eq("metadata->>atc_pide_asesor", "true")
          .gte("created_at", desde)
          .order("created_at")
          .range(i, j)
      ),
      bot
        ? todo<{ id: string; numero: number; asunto: string | null; estado_codigo: string; created_at: string }>((i, j) =>
            sb
              .from("soporte_tickets")
              .select("id, numero, asunto, estado_codigo, created_at")
              .eq("empresa_id", emp)
              .eq("created_by", bot)
              .gte("created_at", desde)
              .order("created_at", { ascending: false })
              .range(i, j)
          )
        : Promise.resolve([]),
      bot
        ? todo<{ conversation_id: string; closure_state_label: string | null; closure_substate_label: string | null; closed_at: string }>((i, j) =>
            sb
              .from("chat_conversation_closures")
              .select("conversation_id, closure_state_label, closure_substate_label, closed_at")
              .eq("empresa_id", emp)
              .eq("closed_by_usuario_id", bot)
              .gte("closed_at", desde)
              .range(i, j)
          )
        : Promise.resolve([]),
      todo<{ numero: number | null; enviado: boolean; resultado: string | null; avisado_at: string }>((i, j) =>
        sb.from("atc_bot_ticket_avisos").select("numero, enviado, resultado, avisado_at").eq("empresa_id", emp).gte("avisado_at", desde).range(i, j)
      ),
      todo<{ numero: number | null; enviado: boolean; respondido_at: string | null; preguntado_at: string }>((i, j) =>
        sb.from("atc_bot_ticket_preguntas").select("numero, enviado, respondido_at, preguntado_at").eq("empresa_id", emp).gte("preguntado_at", desde).range(i, j)
      ),
    ]);

    // Gasto
    const mes = hoy.slice(0, 7);
    let gHoy = 0, gMes = 0, gTotal = 0, gPeriodo = 0;
    const gastoDia = new Map<string, number>();
    for (const g of gastos) {
      const u = Number(g.usd ?? 0);
      if (!Number.isFinite(u)) continue;
      gTotal += u;
      if (g.fecha === hoy) gHoy += u;
      if (String(g.fecha).startsWith(mes)) gMes += u;
      if (g.fecha >= desdeDia) {
        gPeriodo += u;
        gastoDia.set(g.fecha, (gastoDia.get(g.fecha) ?? 0) + u);
      }
    }

    // Chats atendidos (conversaciones donde respondió el bot) y mensajes por día
    const chats = new Set<string>();
    const chatsDia = new Map<string, Set<string>>();
    const msjDia = new Map<string, number>();
    for (const m of mensajes) {
      chats.add(m.conversation_id);
      const d = diaPy(m.created_at);
      if (!chatsDia.has(d)) chatsDia.set(d, new Set());
      chatsDia.get(d)!.add(m.conversation_id);
      msjDia.set(d, (msjDia.get(d) ?? 0) + 1);
    }

    // Derivaciones a asesor (una notificación por destinatario: se cuentan únicas)
    const vistos = new Set<string>();
    const derivaciones: { conversation_id: string; at: string; motivo: string; urgente: boolean }[] = [];
    for (const n of avisosAsesor) {
      const cid = String(n.metadata?.conversation_id ?? "");
      const clave = `${cid}|${n.cuerpo ?? ""}`;
      if (vistos.has(clave)) continue;
      vistos.add(clave);
      derivaciones.push({
        conversation_id: cid,
        at: n.created_at,
        motivo: String(n.metadata?.motivo ?? n.cuerpo ?? ""),
        urgente: Boolean(n.metadata?.urgente),
      });
    }
    const chatsDerivados = new Set(derivaciones.map((d) => d.conversation_id));
    const sinAsesor = [...chats].filter((c) => !chatsDerivados.has(c)).length;
    const derivDia = new Map<string, number>();
    for (const d of derivaciones) {
      const k = diaPy(d.at);
      derivDia.set(k, (derivDia.get(k) ?? 0) + 1);
    }

    // Nombres de los clientes de las derivaciones recientes
    const recientes = derivaciones.slice(-15).reverse();
    const ids = [...new Set(recientes.map((r) => r.conversation_id).filter(Boolean))];
    const nombres = new Map<string, string>();
    if (ids.length) {
      const { data: cs } = await sb.from("chat_conversations").select("id, contact_id").in("id", ids);
      const contactIds = ((cs ?? []) as { id: string; contact_id: string | null }[]).map((c) => c.contact_id).filter(Boolean) as string[];
      const { data: cts } = contactIds.length ? await sb.from("chat_contacts").select("id, name, phone_number").in("id", contactIds) : { data: [] };
      const porContacto = new Map(((cts ?? []) as { id: string; name: string | null; phone_number: string | null }[]).map((c) => [c.id, c.name || c.phone_number || "Cliente"]));
      for (const c of (cs ?? []) as { id: string; contact_id: string | null }[]) nombres.set(c.id, porContacto.get(c.contact_id ?? "") ?? "Cliente");
    }

    // Cierres por tipo
    const cierresTipo = new Map<string, number>();
    for (const c of cierres) {
      const k = [c.closure_state_label, c.closure_substate_label].filter(Boolean).join(" / ") || "Sin tipo";
      cierresTipo.set(k, (cierresTipo.get(k) ?? 0) + 1);
    }

    // Serie diaria
    const serie: { fecha: string; usd: number; chats: number; mensajes: number; derivados: number }[] = [];
    for (let i = dias - 1; i >= 0; i--) {
      const f = diaPy(new Date(Date.now() - i * 86400_000));
      if (serie.some((s) => s.fecha === f)) continue;
      serie.push({
        fecha: f,
        usd: Math.round((gastoDia.get(f) ?? 0) * 100) / 100,
        chats: chatsDia.get(f)?.size ?? 0,
        mensajes: msjDia.get(f) ?? 0,
        derivados: derivDia.get(f) ?? 0,
      });
    }

    const red = (n: number) => Math.round(n * 100) / 100;
    const enviados = avisos.filter((x) => x.enviado);
    return NextResponse.json({
      ok: true,
      visible: true,
      activo: a.cfg.activo,
      dias,
      gasto: {
        hoy: red(gHoy),
        mes: red(gMes),
        total: red(gTotal),
        periodo: red(gPeriodo),
        porChat: chats.size ? Math.round((gPeriodo / chats.size) * 1000) / 1000 : null,
      },
      chats: { atendidos: chats.size, sinAsesor, derivados: chatsDerivados.size, mensajes: mensajes.length, derivaciones: derivaciones.length, urgentes: derivaciones.filter((d) => d.urgente).length },
      tickets: {
        creados: tickets.length,
        porEstado: Object.entries(tickets.reduce<Record<string, number>>((acc, t) => ((acc[t.estado_codigo] = (acc[t.estado_codigo] ?? 0) + 1), acc), {})).map(([estado, n]) => ({ estado, n })),
        ultimos: tickets.slice(0, 10).map((t) => ({ id: t.id, numero: t.numero, asunto: t.asunto ?? "", estado: t.estado_codigo, created_at: t.created_at })),
      },
      cierres: { total: cierres.length, porTipo: [...cierresTipo].map(([tipo, n]) => ({ tipo, n })).sort((x, y) => y.n - x.n) },
      avisos: {
        enviados: enviados.length,
        confirmados: enviados.filter((x) => x.resultado === "confirmado").length,
        conProblema: enviados.filter((x) => x.resultado === "con_problema").length,
        esperando: enviados.filter((x) => !x.resultado).length,
      },
      preguntas: {
        enviadas: preguntas.filter((p) => p.enviado).length,
        respondidas: preguntas.filter((p) => p.respondido_at).length,
      },
      derivacionesRecientes: recientes.map((r) => ({ ...r, cliente: nombres.get(r.conversation_id) ?? "Cliente" })),
      serie,
    });
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
