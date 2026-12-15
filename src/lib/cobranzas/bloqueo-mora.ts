import "server-only";
import { createServiceRoleClient } from "@/lib/supabase/service-admin";
import { getChatServiceClientForEmpresa } from "@/app/api/chat/_chat-service-client";
import { nombreClienteDisplay } from "@/lib/clientes/display-name";
import { ESCUCHA_VIGENCIA_DIAS } from "@/lib/proyectos/acceso-sistema";

/**
 * Bloqueo automático de sistemas por falta de pago.
 *
 * Regla (definida con el negocio, dic-2026):
 *  · Entra el cliente activo con al menos una cuota de mensualidad VENCIDA de un plan
 *    SaaS (ERP) o Web. Contable y el resto no entran: no tienen sistema que bloquear.
 *  · Cada cuota tiene su corte: el primer día 13 posterior a su vencimiento. Antes del
 *    corte no se bloquea a nadie.
 *  · Pasado el corte: sin promesa de pago → se bloquea. Con promesa → se espera a la fecha
 *    prometida y se bloquea al día siguiente si la cuota sigue vencida. Vale la última
 *    promesa cargada (renovarla posterga).
 *  · Al quedar sin cuotas vencidas, lo que bloqueó la automatización se desbloquea solo.
 *    Los bloqueos hechos a mano no se tocan.
 *
 * `BLOQUEO_MORA_MODO=activo` bloquea de verdad; cualquier otro valor es simulación:
 * calcula, registra y avisa, pero no toca ningún proyecto.
 */

type Sb = Awaited<ReturnType<typeof getChatServiceClientForEmpresa>>;

export const DIA_CORTE = 13;
const TIPOS_BLOQUEABLES = new Set(["saas", "web"]);
const ESTADOS_NO_DEUDA = new Set(["pagado", "anulado", "corregida nc"]);
const PAGE = 800;

export type ModoBloqueoMora = "simulacion" | "activo";

export function modoBloqueoMora(): ModoBloqueoMora {
  return (process.env.BLOQUEO_MORA_MODO ?? "").trim().toLowerCase() === "activo" ? "activo" : "simulacion";
}

export type MotivoMora = "sin_promesa" | "promesa_incumplida";
/** Qué puede hacer la automatización con ese cliente. */
export type AccionMora = "bloquear" | "ya_bloqueado" | "sin_dominio" | "sin_proyecto" | "no_responde";

export type ClienteMora = {
  cliente_id: string;
  cliente: string;
  servicio: string; // "ERP", "Web" o "ERP + Web"
  cuotas_vencidas: number;
  deuda: number;
  vencimiento_mas_viejo: string;
  corte: string;
  promesa_fecha: string | null;
  motivo: MotivoMora;
  accion: AccionMora;
  dominios: string[];
  /** Proyectos que la automatización bloquearía (tienen dominio que responde y no están bloqueados). */
  proyectos_a_bloquear: string[];
};

export type EvaluacionMora = {
  fecha: string;
  /** Les toca bloqueo en `fecha`. */
  caen: ClienteMora[];
  /** Con cuota vencida pero todavía cubiertos (promesa vigente o antes del corte). */
  cubiertos: Array<Pick<ClienteMora, "cliente_id" | "cliente" | "servicio" | "cuotas_vencidas" | "deuda" | "promesa_fecha" | "corte">>;
};

const ymd = (s: unknown) => (s ? String(s).slice(0, 10) : "");

/** Suma días a un YYYY-MM-DD (calendario, sin zona). */
export function sumarDias(fecha: string, dias: number): string {
  const d = new Date(`${fecha}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + dias);
  return d.toISOString().slice(0, 10);
}

/** Primer día 13 POSTERIOR al vencimiento (vence el 10 → 13 del mismo mes; vence el 13 o después → 13 del mes siguiente). */
export function corteDe(vencimiento: string): string {
  const [y, m, d] = vencimiento.split("-").map((x) => parseInt(x, 10));
  if (d < DIA_CORTE) return `${y}-${String(m).padStart(2, "0")}-${DIA_CORTE}`;
  const sig = new Date(Date.UTC(y, m, 1)); // m es 1-based → esto ya es el mes siguiente
  return `${sig.getUTCFullYear()}-${String(sig.getUTCMonth() + 1).padStart(2, "0")}-${DIA_CORTE}`;
}

async function todas<T = Record<string, unknown>>(armar: (desde: number, hasta: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await armar(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    const chunk = (data ?? []) as T[];
    out.push(...chunk);
    if (chunk.length < PAGE) break;
  }
  return out;
}

function enTandas<T>(xs: T[], n = 100): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

type CuotaVencida = { cliente_id: string; saldo: number; vencimiento: string; tipo: string };

/** Cuotas de mensualidad SaaS/Web con saldo y vencidas a `fecha` (opcionalmente de un solo cliente). */
async function cuotasVencidas(sb: Sb, empresaId: string, fecha: string, clienteId?: string): Promise<CuotaVencida[]> {
  const facturas = await todas<Record<string, unknown>>((a, b) => {
    let q = sb
      .from("facturas")
      .select("id, cliente_id, suscripcion_id, saldo, estado, fecha_vencimiento")
      .eq("empresa_id", empresaId)
      .gt("saldo", 0)
      .not("suscripcion_id", "is", null)
      .lt("fecha_vencimiento", fecha);
    if (clienteId) q = q.eq("cliente_id", clienteId);
    return q.order("id", { ascending: true }).range(a, b);
  });
  const vivas = facturas.filter((f) => !ESTADOS_NO_DEUDA.has(String(f.estado ?? "").trim().toLowerCase()) && ymd(f.fecha_vencimiento));
  if (vivas.length === 0) return [];

  const suscIds = [...new Set(vivas.map((f) => String(f.suscripcion_id)))];
  const planDeSusc = new Map<string, string>();
  for (const t of enTandas(suscIds)) {
    const { data, error } = await sb.from("suscripciones").select("id, plan_id").in("id", t);
    if (error) throw new Error(error.message);
    for (const s of (data ?? []) as Record<string, unknown>[]) if (s.plan_id) planDeSusc.set(String(s.id), String(s.plan_id));
  }
  const tipoDePlan = new Map<string, string>();
  for (const t of enTandas([...new Set(planDeSusc.values())])) {
    const { data, error } = await sb.from("planes").select("id, tipo_servicio").in("id", t);
    if (error) throw new Error(error.message);
    for (const p of (data ?? []) as Record<string, unknown>[]) tipoDePlan.set(String(p.id), String(p.tipo_servicio ?? "").trim().toLowerCase());
  }

  const out: CuotaVencida[] = [];
  for (const f of vivas) {
    const tipo = tipoDePlan.get(planDeSusc.get(String(f.suscripcion_id)) ?? "") ?? "";
    if (!TIPOS_BLOQUEABLES.has(tipo)) continue;
    out.push({ cliente_id: String(f.cliente_id ?? ""), saldo: Number(f.saldo) || 0, vencimiento: ymd(f.fecha_vencimiento), tipo });
  }
  return out.filter((c) => c.cliente_id);
}

type ProyectoAcceso = { id: string; cliente_id: string; dominios: string[]; suspendido: boolean; auto: boolean };

async function proyectosDe(sb: Sb, empresaId: string, clienteIds: string[]): Promise<ProyectoAcceso[]> {
  const out: ProyectoAcceso[] = [];
  for (const t of enTandas(clienteIds)) {
    const { data, error } = await sb
      .from("proyectos")
      .select("id, cliente_id, acceso_dominios, acceso_suspendido, acceso_suspendido_auto")
      .eq("empresa_id", empresaId)
      .in("cliente_id", t);
    if (error) throw new Error(error.message);
    for (const p of (data ?? []) as Record<string, unknown>[]) {
      out.push({
        id: String(p.id),
        cliente_id: String(p.cliente_id ?? ""),
        dominios: Array.isArray(p.acceso_dominios) ? (p.acceso_dominios as unknown[]).map((d) => String(d)) : [],
        suspendido: p.acceso_suspendido === true,
        auto: p.acceso_suspendido_auto === true,
      });
    }
  }
  return out;
}

/** Dominios que consultaron su estado hace poco: son los únicos que obedecen el bloqueo. */
async function dominiosQueResponden(sb: Sb, dominios: string[]): Promise<Set<string>> {
  const set = new Set<string>();
  const desde = new Date(Date.now() - ESCUCHA_VIGENCIA_DIAS * 86_400_000).toISOString();
  for (const t of enTandas([...new Set(dominios)])) {
    const { data, error } = await sb.from("acceso_sistema_consultas").select("host").in("host", t).gte("ultima_consulta", desde);
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as Record<string, unknown>[]) set.add(String(r.host));
  }
  return set;
}

/** A quién le toca bloqueo en `fecha` y quién sigue cubierto. Solo lee. */
export async function evaluarMora(sb: Sb, empresaId: string, fecha: string): Promise<EvaluacionMora> {
  const cuotas = await cuotasVencidas(sb, empresaId, fecha);
  const porCliente = new Map<string, CuotaVencida[]>();
  for (const c of cuotas) porCliente.set(c.cliente_id, [...(porCliente.get(c.cliente_id) ?? []), c]);
  const ids = [...porCliente.keys()];
  if (ids.length === 0) return { fecha, caen: [], cubiertos: [] };

  const clientes = new Map<string, Record<string, unknown>>();
  for (const t of enTandas(ids)) {
    const { data, error } = await sb
      .from("clientes")
      .select("id, tipo_cliente, empresa, nombre_contacto, nombre, razon_social, estado, deleted_at")
      .eq("empresa_id", empresaId)
      .in("id", t);
    if (error) throw new Error(error.message);
    for (const c of (data ?? []) as Record<string, unknown>[]) clientes.set(String(c.id), c);
  }

  // Última promesa pendiente de cada cliente (por fecha de carga), igual que Cobranzas.
  const promesa = new Map<string, { fecha: string; creada: string }>();
  for (const t of enTandas(ids)) {
    const { data, error } = await sb
      .from("cobranza_promesas")
      .select("cliente_id, fecha_promesa, created_at")
      .eq("empresa_id", empresaId)
      .eq("estado", "pendiente")
      .in("cliente_id", t);
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as Record<string, unknown>[]) {
      const cid = String(r.cliente_id ?? "");
      const f = ymd(r.fecha_promesa);
      if (!cid || !f) continue;
      const creada = String(r.created_at ?? "");
      const prev = promesa.get(cid);
      if (!prev || creada > prev.creada) promesa.set(cid, { fecha: f, creada });
    }
  }

  const proyectos = await proyectosDe(sb, empresaId, ids);
  const responden = await dominiosQueResponden(sb, proyectos.flatMap((p) => p.dominios));

  const caen: ClienteMora[] = [];
  const cubiertos: EvaluacionMora["cubiertos"] = [];
  for (const [cid, cs] of porCliente) {
    const c = clientes.get(cid);
    if (!c || c.deleted_at != null || String(c.estado ?? "activo").trim().toLowerCase() !== "activo") continue;

    const masVieja = cs.map((x) => x.vencimiento).sort()[0]!;
    const corte = corteDe(masVieja);
    const prom = promesa.get(cid)?.fecha ?? null;
    const tipos = new Set(cs.map((x) => x.tipo));
    const base = {
      cliente_id: cid,
      cliente: nombreClienteDisplay(c, cid.slice(0, 8)),
      servicio: tipos.has("saas") && tipos.has("web") ? "ERP + Web" : tipos.has("web") ? "Web" : "ERP",
      cuotas_vencidas: cs.length,
      deuda: Math.round(cs.reduce((a, x) => a + x.saldo, 0)),
      promesa_fecha: prom,
      corte,
    };

    // Cubierto: todavía no llegó su corte, o tiene promesa hasta hoy inclusive.
    if (fecha < corte || (prom !== null && prom >= fecha)) {
      cubiertos.push(base);
      continue;
    }

    const suyos = proyectos.filter((p) => p.cliente_id === cid);
    const conDominio = suyos.filter((p) => p.dominios.length > 0);
    const bloqueables = conDominio.filter((p) => !p.suspendido && p.dominios.some((d) => responden.has(d)));
    const accion: AccionMora =
      bloqueables.length > 0
        ? "bloquear"
        : suyos.some((p) => p.suspendido)
          ? "ya_bloqueado"
          : suyos.length === 0
            ? "sin_proyecto"
            : conDominio.length === 0
              ? "sin_dominio"
              : "no_responde";

    caen.push({
      ...base,
      vencimiento_mas_viejo: masVieja,
      motivo: prom === null ? "sin_promesa" : "promesa_incumplida",
      accion,
      dominios: [...new Set(conDominio.flatMap((p) => p.dominios))],
      proyectos_a_bloquear: bloqueables.map((p) => p.id),
    });
  }

  const orden = (a: { cuotas_vencidas: number; deuda: number }, b: { cuotas_vencidas: number; deuda: number }) =>
    b.cuotas_vencidas - a.cuotas_vencidas || b.deuda - a.deuda;
  caen.sort(orden);
  cubiertos.sort(orden);
  return { fecha, caen, cubiertos };
}

async function registrarEvento(sb: Sb, empresaId: string, proyectoId: string, accion: "bloquear" | "desbloquear", dominios: string[]) {
  // usuario_id nulo = lo hizo la automatización. Es auditoría: si falla no se deshace la acción.
  const { error } = await sb.from("proyecto_acceso_eventos").insert({ empresa_id: empresaId, proyecto_id: proyectoId, accion, dominios, usuario_id: null });
  if (error) console.error("[bloqueo-mora] no se pudo registrar el evento", error.message);
}

/** Bloquea los proyectos de los clientes que caen. Devuelve los clientes efectivamente bloqueados. */
export async function aplicarBloqueos(sb: Sb, empresaId: string, caen: ClienteMora[]): Promise<ClienteMora[]> {
  const hechos: ClienteMora[] = [];
  const ahora = new Date().toISOString();
  for (const c of caen) {
    if (c.accion !== "bloquear") continue;
    let alguno = false;
    for (const pid of c.proyectos_a_bloquear) {
      const { data, error } = await sb
        .from("proyectos")
        .update({ acceso_suspendido: true, acceso_suspendido_at: ahora, acceso_suspendido_por: null, acceso_suspendido_auto: true })
        .eq("empresa_id", empresaId)
        .eq("id", pid)
        .or("acceso_suspendido.is.null,acceso_suspendido.eq.false") // no pisar un bloqueo manual hecho en el medio
        .select("id, acceso_dominios");
      if (error) {
        console.error("[bloqueo-mora] no se pudo bloquear", pid, error.message);
        continue;
      }
      for (const row of (data ?? []) as Record<string, unknown>[]) {
        alguno = true;
        await registrarEvento(sb, empresaId, String(row.id), "bloquear", (row.acceso_dominios as string[] | null) ?? []);
      }
    }
    if (alguno) hechos.push(c);
  }
  return hechos;
}

/** Clientes cuya ÚLTIMA promesa pendiente (por fecha de carga) vence hoy o después. */
async function clientesConPromesaVigente(sb: Sb, empresaId: string, clienteIds: string[], fecha: string): Promise<Set<string>> {
  const ultima = new Map<string, { fecha: string; creada: string }>();
  for (const t of enTandas(clienteIds)) {
    const { data, error } = await sb
      .from("cobranza_promesas")
      .select("cliente_id, fecha_promesa, created_at")
      .eq("empresa_id", empresaId)
      .eq("estado", "pendiente")
      .in("cliente_id", t);
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as Record<string, unknown>[]) {
      const cid = String(r.cliente_id ?? "");
      const f = ymd(r.fecha_promesa);
      if (!cid || !f) continue;
      const creada = String(r.created_at ?? "");
      const prev = ultima.get(cid);
      if (!prev || creada > prev.creada) ultima.set(cid, { fecha: f, creada });
    }
  }
  return new Set([...ultima].filter(([, v]) => v.fecha >= fecha).map(([k]) => k));
}

/**
 * Levanta los bloqueos AUTOMÁTICOS de los clientes que ya no tienen cuotas vencidas.
 * Si se pasa `clienteId` revisa solo a ese cliente (al registrar un pago).
 * Devuelve los ids de proyecto desbloqueados.
 */
export async function desbloquearAlDia(sb: Sb, empresaId: string, fecha: string, clienteId?: string): Promise<string[]> {
  let q = sb
    .from("proyectos")
    .select("id, cliente_id, acceso_dominios")
    .eq("empresa_id", empresaId)
    .eq("acceso_suspendido", true)
    .eq("acceso_suspendido_auto", true);
  if (clienteId) q = q.eq("cliente_id", clienteId);
  const { data, error } = await q;
  if (error) throw new Error(error.message);
  const bloqueados = (data ?? []) as Record<string, unknown>[];
  if (bloqueados.length === 0) return [];

  const conDeuda = new Set((await cuotasVencidas(sb, empresaId, fecha, clienteId)).map((c) => c.cliente_id));
  // La promesa de pago se respeta siempre: con promesa vigente (hasta hoy inclusive) el sistema
  // se devuelve aunque siga la deuda. Si la promesa vence sin pago, el cron lo vuelve a bloquear.
  const conPromesa = await clientesConPromesaVigente(sb, empresaId, [...conDeuda], fecha);
  const liberados: string[] = [];
  for (const p of bloqueados) {
    const cid = String(p.cliente_id ?? "");
    if (conDeuda.has(cid) && !conPromesa.has(cid)) continue;
    const { data: upd, error: err } = await sb
      .from("proyectos")
      .update({ acceso_suspendido: false, acceso_suspendido_at: null, acceso_suspendido_por: null, acceso_suspendido_auto: false })
      .eq("empresa_id", empresaId)
      .eq("id", String(p.id))
      .eq("acceso_suspendido_auto", true)
      .select("id");
    if (err) {
      console.error("[bloqueo-mora] no se pudo desbloquear", p.id, err.message);
      continue;
    }
    if ((upd ?? []).length > 0) {
      liberados.push(String(p.id));
      await registrarEvento(sb, empresaId, String(p.id), "desbloquear", (p.acceso_dominios as string[] | null) ?? []);
    }
  }
  return liberados;
}

/** Al registrar un pago: si el cliente quedó al día, se le devuelve el sistema. Nunca lanza. */
export async function desbloquearClienteSiAlDia(empresaId: string, clienteId: string | null | undefined, hoy: string): Promise<void> {
  if (!clienteId) return;
  try {
    const sb = await getChatServiceClientForEmpresa(empresaId);
    await desbloquearAlDia(sb, empresaId, hoy, clienteId);
  } catch (e) {
    console.warn("[bloqueo-mora] desbloqueo al pagar", e instanceof Error ? e.message : e);
  }
}

/**
 * Al APROBAR una transferencia en Conciliación (recién ahí baja el saldo): revisa todos los
 * bloqueos automáticos de la empresa y levanta los de clientes que quedaron al día. Nunca lanza.
 */
export async function desbloquearAlDiaTrasAprobacion(empresaId: string, hoy: string): Promise<void> {
  try {
    const sb = await getChatServiceClientForEmpresa(empresaId);
    await desbloquearAlDia(sb, empresaId, hoy);
  } catch (e) {
    console.warn("[bloqueo-mora] desbloqueo al aprobar", e instanceof Error ? e.message : e);
  }
}

/**
 * Toma el turno del día para `tipo` (candado por la restricción única). Devuelve el id de
 * la corrida, o null si ya se hizo hoy.
 */
export async function tomarCorrida(sb: Sb, empresaId: string, fecha: string, tipo: "aviso" | "bloqueo", modo: ModoBloqueoMora): Promise<string | null> {
  const { data, error } = await sb.from("bloqueo_mora_corridas").insert({ empresa_id: empresaId, fecha, tipo, modo }).select("id").maybeSingle();
  if (error) {
    if ((error as { code?: string }).code === "23505") return null;
    throw new Error(error.message);
  }
  return data ? String((data as { id: string }).id) : null;
}

export async function guardarDetalleCorrida(sb: Sb, id: string, detalle: Record<string, unknown>): Promise<void> {
  const { error } = await sb.from("bloqueo_mora_corridas").update({ detalle }).eq("id", id);
  if (error) console.error("[bloqueo-mora] no se pudo guardar el detalle", error.message);
}

/**
 * Destinatarios del aviso. `BLOQUEO_MORA_AVISO_IDS` (uuids, coma) manda. Si no: en modo
 * activo, Juliana Contreras; en simulación, Alan Ayala (para revisar antes de activar).
 */
export async function destinatariosAvisoMora(empresaId: string, modo: ModoBloqueoMora): Promise<string[]> {
  const env = (process.env.BLOQUEO_MORA_AVISO_IDS ?? "").split(/[,;\s]+/).map((s) => s.trim()).filter((s) => /^[0-9a-f-]{36}$/i.test(s));
  if (env.length) return env;
  const { data } = await createServiceRoleClient().from("usuarios").select("id, nombre").eq("empresa_id", empresaId);
  const norm = (s: unknown) => String(s ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  const buscado = modo === "activo" ? ["juliana", "contreras"] : ["alan", "ayala"];
  return ((data ?? []) as { id: string; nombre: string | null }[]).filter((u) => buscado.every((b) => norm(u.nombre).includes(b))).map((u) => u.id);
}

const lista = (cs: { cliente: string }[], max = 6) =>
  cs.slice(0, max).map((c) => c.cliente).join(", ") + (cs.length > max ? ` y ${cs.length - max} más` : "");

/** Aviso de la campanita (con sonido). Nunca lanza. */
export async function notificarMora(
  sb: Sb,
  empresaId: string,
  modo: ModoBloqueoMora,
  aviso: { titulo: string; cuerpo: string; fecha: string }
): Promise<number> {
  try {
    const dest = await destinatariosAvisoMora(empresaId, modo);
    if (!dest.length) return 0;
    const prefijo = modo === "simulacion" ? "[Simulación] " : "";
    const rows = dest.map((uid) => ({
      empresa_id: empresaId,
      usuario_id: uid,
      tipo: "bloqueo_mora",
      titulo: `${prefijo}${aviso.titulo}`,
      cuerpo: aviso.cuerpo,
      metadata: { link: "/cobranzas/bloqueos", fecha: aviso.fecha, modo },
    }));
    const { error } = await sb.from("usuario_notificaciones").insert(rows);
    if (error) throw new Error(error.message);
    return rows.length;
  } catch (e) {
    console.warn("[bloqueo-mora] aviso", e instanceof Error ? e.message : e);
    return 0;
  }
}

export function textoAvisoVispera(ev: EvaluacionMora): { titulo: string; cuerpo: string } {
  const bloqueables = ev.caen.filter((c) => c.accion === "bloquear");
  const sinPoder = ev.caen.filter((c) => c.accion === "sin_dominio" || c.accion === "sin_proyecto" || c.accion === "no_responde");
  const partes: string[] = [];
  if (bloqueables.length) partes.push(`Se bloquean: ${lista(bloqueables)}.`);
  if (sinPoder.length) partes.push(`No se pueden bloquear (falta dominio o proyecto): ${lista(sinPoder)}.`);
  return {
    titulo: `Mañana se bloquean ${bloqueables.length} ${bloqueables.length === 1 ? "sistema" : "sistemas"} por falta de pago`,
    cuerpo: partes.join(" ") || "Sin clientes para bloquear.",
  };
}

export function textoAvisoBloqueo(hechos: ClienteMora[], sinPoder: ClienteMora[], modo: ModoBloqueoMora): { titulo: string; cuerpo: string } {
  const partes: string[] = [];
  if (hechos.length) partes.push(`${modo === "activo" ? "Bloqueados" : "Se habrían bloqueado"}: ${lista(hechos)}.`);
  if (sinPoder.length) partes.push(`No se pudieron bloquear (falta dominio o proyecto): ${lista(sinPoder)}.`);
  return {
    titulo:
      modo === "activo"
        ? `Se bloquearon ${hechos.length} ${hechos.length === 1 ? "sistema" : "sistemas"} por falta de pago`
        : `Hoy se habrían bloqueado ${hechos.length} ${hechos.length === 1 ? "sistema" : "sistemas"}`,
    cuerpo: partes.join(" "),
  };
}
