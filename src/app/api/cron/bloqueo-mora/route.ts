import { NextRequest, NextResponse } from "next/server";
import { getChatServiceClientForEmpresa } from "@/app/api/chat/_chat-service-client";
import { hoyAsuncionYmd } from "@/lib/cobranzas/cobranzas-data";
import { TZ_PY } from "@/lib/format/hora-py";
import {
  aplicarBloqueos,
  desbloquearAlDia,
  evaluarMora,
  guardarDetalleCorrida,
  modoBloqueoMora,
  notificarMora,
  sumarDias,
  textoAvisoBloqueo,
  textoAvisoVispera,
  tomarCorrida,
  type ClienteMora,
} from "@/lib/cobranzas/bloqueo-mora";
import { registrarCorridaDelDia } from "@/lib/cobranzas/recordatorios";
import { sendTextViaBaileysBridge } from "@/lib/chat/outbound-send-dispatch";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";

export const runtime = "nodejs";

/**
 * Cron del bloqueo por falta de pago. Protegido por `CRON_SECRET` (Bearer).
 *
 * Corre cada 15 minutos (tarea programada de Coolify). Cada parte se cuida sola.
 *  · Siempre: desbloquea lo que la automatización bloqueó y ya está al día o con promesa vigente.
 *  · Siempre (desde las 08:00 PY): bloquea a quienes les toca y todavía no están bloqueados.
 *  · Una vez por día: registra la corrida y avisa quiénes caen mañana. El candado es
 *    `bloqueo_mora_corridas` (único por día y tipo).
 *
 * `BLOQUEO_MORA_MODO=activo` bloquea de verdad. Sin eso es simulación: no toca proyectos.
 * `?dryRun=1` solo calcula y devuelve; no escribe nada ni toma el turno del día.
 */
const NEURA_EMPRESA_ID = "9fd29108-4b0f-4faf-9eee-c509f6227d47";
const HORA_DESDE = 8;

function isAuthorized(req: NextRequest): boolean {
  const expected = process.env.CRON_SECRET?.trim();
  if (!expected) return false;
  return (req.headers.get("authorization") ?? "") === `Bearer ${expected}`;
}

function horaPy(now: Date): number {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ_PY, hour: "2-digit", hour12: false }).format(now)) % 24;
}

const resumen = (c: ClienteMora) => ({
  cliente_id: c.cliente_id,
  cliente: c.cliente,
  servicio: c.servicio,
  cuotas_vencidas: c.cuotas_vencidas,
  deuda: c.deuda,
  promesa_fecha: c.promesa_fecha,
  motivo: c.motivo,
  accion: c.accion,
  dominios: c.dominios,
});

const SIN_PODER = new Set(["sin_dominio", "sin_proyecto", "no_responde"]);

async function handle(req: NextRequest) {
  if (!isAuthorized(req)) return NextResponse.json({ ok: false, error: "no autorizado" }, { status: 401 });
  const dryRun = ["1", "true", "yes"].includes((new URL(req.url).searchParams.get("dryRun") ?? "").trim().toLowerCase());

  const empresaId = (process.env.BLOQUEO_MORA_EMPRESA_ID ?? "").trim() || NEURA_EMPRESA_ID;
  const modo = modoBloqueoMora();
  const now = new Date();
  const hoy = hoyAsuncionYmd(now);

  try {
    const sb = await getChatServiceClientForEmpresa(empresaId);

    // 1) Desbloqueos: en cada llamada (el que pagó no espera al día siguiente).
    const desbloqueados = dryRun ? [] : await desbloquearAlDia(sb, empresaId, hoy);

    const salida: Record<string, unknown> = { ok: true, modo, dry_run: dryRun, hoy, desbloqueados: desbloqueados.length };
    if (horaPy(now) < HORA_DESDE && !dryRun) return NextResponse.json({ ...salida, nota: "antes de las 08:00: solo desbloqueos" });

    const evHoy = await evaluarMora(sb, empresaId, hoy);
    const evAyer = await evaluarMora(sb, empresaId, sumarDias(hoy, -1));
    const evManana = await evaluarMora(sb, empresaId, sumarDias(hoy, 1));
    const yaCaianAyer = new Set(evAyer.caen.map((c) => c.cliente_id));
    const caenHoy = new Set(evHoy.caen.map((c) => c.cliente_id));

    if (dryRun) {
      return NextResponse.json({ ...salida, caen_hoy: evHoy.caen.map(resumen), caen_manana_nuevos: evManana.caen.filter((c) => !caenHoy.has(c.cliente_id)).map(resumen) });
    }

    // 2) Bloqueo del día.
    const corridaBloqueo = await tomarCorrida(sb, empresaId, hoy, "bloqueo", modo);
    if (corridaBloqueo) {
      const candidatos = evHoy.caen.filter((c) => c.accion === "bloquear");
      const hechos = modo === "activo" ? await aplicarBloqueos(sb, empresaId, candidatos) : candidatos;
      const sinPoder = evHoy.caen.filter((c) => SIN_PODER.has(c.accion));
      await guardarDetalleCorrida(sb, corridaBloqueo, {
        bloqueados: hechos.map(resumen),
        no_se_pudo: sinPoder.map(resumen),
        ya_bloqueados: evHoy.caen.filter((c) => c.accion === "ya_bloqueado").map(resumen),
      });
      // Se avisa solo lo NUEVO de hoy: en simulación nadie queda bloqueado y, sin este filtro,
      // el mismo cliente sonaría todos los días.
      const hechosNuevos = modo === "activo" ? hechos : hechos.filter((c) => !yaCaianAyer.has(c.cliente_id));
      const sinPoderNuevos = sinPoder.filter((c) => !yaCaianAyer.has(c.cliente_id));
      if (hechosNuevos.length || sinPoderNuevos.length) {
        await notificarMora(sb, empresaId, modo, { ...textoAvisoBloqueo(hechosNuevos, sinPoderNuevos, modo), fecha: hoy });
      }
      salida.bloqueados = hechos.length;
      salida.no_se_pudo = sinPoder.length;
    } else if (modo === "activo") {
      // Corridas siguientes del día: bloquea a quien haya quedado bloqueable
      // desde la corrida anterior (le cargaron el dominio, venció su promesa, etc.).
      const hechos = await aplicarBloqueos(sb, empresaId, evHoy.caen.filter((c) => c.accion === "bloquear"));
      if (hechos.length) {
        const { data: fila } = await sb.from("bloqueo_mora_corridas").select("id, detalle").eq("empresa_id", empresaId).eq("fecha", hoy).eq("tipo", "bloqueo").maybeSingle();
        const f = fila as { id: string; detalle: Record<string, unknown[]> | null } | null;
        if (f) await guardarDetalleCorrida(sb, f.id, { ...(f.detalle ?? {}), bloqueados: [...((f.detalle?.bloqueados as unknown[]) ?? []), ...hechos.map(resumen)] });
        await notificarMora(sb, empresaId, modo, { ...textoAvisoBloqueo(hechos, [], modo), fecha: hoy });
      }
      salida.bloqueados = hechos.length;
    } else {
      salida.bloqueo = "ya corrió hoy";
    }

    // 3) Aviso de la víspera: los que caen mañana y hoy todavía no.
    const corridaAviso = await tomarCorrida(sb, empresaId, hoy, "aviso", modo);
    if (corridaAviso) {
      const nuevosManana = evManana.caen.filter((c) => !caenHoy.has(c.cliente_id));
      await guardarDetalleCorrida(sb, corridaAviso, { caen_manana: nuevosManana.map(resumen) });
      if (nuevosManana.length) {
        await notificarMora(sb, empresaId, modo, { ...textoAvisoVispera({ ...evManana, caen: nuevosManana }), fecha: sumarDias(hoy, 1) });
      }
      salida.avisados_para_manana = nuevosManana.length;
    } else {
      salida.aviso = "ya corrió hoy";
    }

    // 4) Recordatorios de cobranza por WhatsApp — anota a quién le toca cada aviso hoy y, si el envío
    //    está activo (config de la pantalla), los envía de a pocos. Aislado: si falla, no afecta al bloqueo.
    try {
      salida.recordatorios = await registrarCorridaDelDia(await fetchDataSchemaForEmpresaId(empresaId), empresaId, now, sendTextViaBaileysBridge);
    } catch (e) {
      salida.recordatorios = { error: e instanceof Error ? e.message : String(e) };
    }

    return NextResponse.json(salida);
  } catch (e) {
    return NextResponse.json({ ok: false, modo, error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}

export async function GET(req: NextRequest) { return handle(req); }
export async function POST(req: NextRequest) { return handle(req); }
