import "server-only";
import { createServiceRoleClient } from "@/lib/supabase/service-admin";
import { getChatServiceClientForEmpresa } from "@/app/api/chat/_chat-service-client";
import { esRolAdminEmpresaOGlobal } from "@/lib/auth/rol-empresa";

/**
 * Avisos de la campanita para el flujo de Gastos 2.0 (solicitud → aprobación).
 *  · Al crear una solicitud  → avisa a Guillermo (aprobador).
 *  · (Fase 2) 2 días antes del vencimiento → avisa a Guillermo y Juliana.
 *
 * El `tipo` 'gasto_solicitud' / 'gasto_vencimiento' debe estar en el CHECK
 * chk_unotif_tipo (migración 20261201120000). Alta con service-role (fuera de RLS).
 * Best-effort: nunca lanza — si el aviso falla, la solicitud ya se guardó igual.
 *
 * Guillermo/Juliana se resuelven por nombre (ILIKE) dentro de la empresa, con
 * override opcional por env:
 *   GASTOS_APROBADOR_IDS        = uuids (coma) → destinatarios del alta
 *   GASTOS_VENCIMIENTO_IDS      = uuids (coma) → destinatarios de vencimientos
 */

type UsuarioCat = { id: string; nombre: string | null; rol: string | null; email: string | null };

const gs = (v: unknown) => `Gs. ${Math.round(Number(v) || 0).toLocaleString("es-PY")}`;
const idsEnv = (raw: string | undefined): string[] =>
  (raw ?? "").split(/[,;\s]+/).map((s) => s.trim()).filter((s) => /^[0-9a-f-]{36}$/i.test(s));

async function usuariosEmpresa(empresaId: string): Promise<UsuarioCat[]> {
  const catalog = createServiceRoleClient();
  const { data } = await catalog.from("usuarios").select("id, nombre, rol, email").eq("empresa_id", empresaId);
  return (data ?? []) as UsuarioCat[];
}

function admins(usuarios: UsuarioCat[]): string[] {
  return usuarios
    .filter((u) => {
      const rol = String(u.rol ?? "").trim();
      return rol === "super_admin" || esRolAdminEmpresaOGlobal(rol);
    })
    .map((u) => u.id);
}

/** IDs de usuarios cuyo nombre contiene alguno de `nombres` (case/acentos-insensible). */
export function usuariosPorNombre(usuarios: UsuarioCat[], nombres: string[]): string[] {
  const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  const buscar = nombres.map(norm);
  return usuarios
    .filter((u) => u.nombre && buscar.some((n) => norm(String(u.nombre)).includes(n)))
    .map((u) => u.id);
}

/** Destinatarios del alta de solicitud: env GASTOS_APROBADOR_IDS, o "Guillermo", o admins. */
export async function destinatariosAltaGasto(empresaId: string): Promise<string[]> {
  const env = idsEnv(process.env.GASTOS_APROBADOR_IDS);
  if (env.length) return env;
  const us = await usuariosEmpresa(empresaId);
  const guille = usuariosPorNombre(us, ["guillermo"]);
  return guille.length ? guille : admins(us);
}

/** Destinatarios de vencimientos: env GASTOS_VENCIMIENTO_IDS, o "Guillermo"+"Juliana", o admins. */
export async function destinatariosVencimientoGasto(empresaId: string): Promise<string[]> {
  const env = idsEnv(process.env.GASTOS_VENCIMIENTO_IDS);
  if (env.length) return env;
  const us = await usuariosEmpresa(empresaId);
  const objetivo = usuariosPorNombre(us, ["guillermo", "juliana"]);
  return objetivo.length ? objetivo : admins(us);
}

/**
 * Directorio (aprobación final): env GASTOS_DIRECTORIO_IDS, o Bartolomé + Iván Guillén
 * por nombre, o los administradores si no se encuentra a ninguno.
 */
export async function destinatariosDirectorioGasto(empresaId: string): Promise<string[]> {
  const env = idsEnv(process.env.GASTOS_DIRECTORIO_IDS);
  if (env.length) return env;
  const us = await usuariosEmpresa(empresaId);
  const norm = (x: string | null) => String(x ?? "").toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");
  const dir = us.filter((u) => {
    const n = norm(u.nombre);
    // "alan ayala": sumado a pedido suyo para ver el aviso emergente (2-dic-2026); sacarlo cuando lo pida.
    return n.includes("bartolome") || (n.includes("ivan") && n.includes("guillen")) || n.includes("alan ayala");
  }).map((u) => u.id);
  return dir.length ? dir : admins(us);
}

/** Aviso a Directorio: un gasto tiene el visto bueno y espera su aprobación final. */
export async function notificarDirectorioGasto(
  empresaId: string,
  g: { gastoId: string; tipoGasto: string | null; descripcion: string | null; totalGs: number; vistoBuenoPor: string | null },
  actorId: string | null
): Promise<void> {
  try {
    const dest = await destinatariosDirectorioGasto(empresaId);
    if (!dest.length) return;
    const partes = [g.tipoGasto, g.descripcion, gs(g.totalGs)].filter(Boolean).join(" · ");
    const rows = dest.map((uid) => ({
      empresa_id: empresaId,
      usuario_id: uid,
      tipo: "gasto_solicitud",
      titulo: "Gasto por aprobar (Directorio)",
      cuerpo: `${partes}${g.vistoBuenoPor ? ` — visto bueno de ${g.vistoBuenoPor}` : ""}.`,
      actor_id: actorId,
      metadata: { gasto_id: g.gastoId, etapa: "directorio", bandeja: "solicitudes", link: `/gastos?ver=${g.gastoId}` },
    }));
    const sb = await getChatServiceClientForEmpresa(empresaId);
    await sb.from("usuario_notificaciones").insert(rows);
  } catch (e) {
    console.warn("[notificarDirectorioGasto]", e instanceof Error ? e.message : e);
  }
}

type GastoAviso = {
  gastoId: string;
  tipoGasto: string | null;
  descripcion: string | null;
  totalGs: number;
  recurrencia: "unico" | "mensual";
  fechaVencimiento?: string | null;
};

/** Aviso in-app al crear una solicitud de gasto (campanita + sonido). */
export async function notificarSolicitudGasto(
  empresaId: string,
  g: GastoAviso,
  actorId: string | null
): Promise<void> {
  try {
    const dest = (await destinatariosAltaGasto(empresaId)).filter((uid) => uid && uid !== actorId);
    if (!dest.length) return;
    const partes = [g.tipoGasto, g.descripcion, gs(g.totalGs)].filter(Boolean);
    const recordatorio = g.recurrencia === "mensual" && g.fechaVencimiento ? ` · vence ${g.fechaVencimiento}` : "";
    const rows = dest.map((uid) => ({
      empresa_id: empresaId,
      usuario_id: uid,
      tipo: "gasto_solicitud",
      titulo: "Nueva solicitud de gasto",
      cuerpo: `${partes.join(" · ")}${recordatorio} — por aprobar.`,
      actor_id: actorId,
      metadata: { gasto_id: g.gastoId, bandeja: "solicitudes", link: "/gastos?tab=solicitudes" },
    }));
    const sb = await getChatServiceClientForEmpresa(empresaId);
    await sb.from("usuario_notificaciones").insert(rows);
  } catch (e) {
    console.warn("[notificarSolicitudGasto]", e instanceof Error ? e.message : e);
  }
}

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
/** 'YYYY-MM' → "diciembre 2026". */
export function nombrePeriodoGasto(periodo: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})/.exec(periodo ?? "");
  return m ? `${MESES[Number(m[2]) - 1] ?? m[2]} ${m[1]}` : "";
}

/**
 * Gasto mensual: llegó el vencimiento y nació el gasto de este mes → se le avisa al
 * encargado (Guillermo) para que lo revise; después lo aprueba Directorio, como siempre.
 */
export async function notificarRevisionMensualGasto(
  empresaId: string,
  g: { gastoId: string; tipoGasto: string | null; descripcion: string | null; totalGs: number; periodo: string | null; fechaVencimiento?: string | null }
): Promise<void> {
  try {
    const dest = await destinatariosAltaGasto(empresaId);
    if (!dest.length) return;
    const partes = [g.tipoGasto, g.descripcion, gs(g.totalGs)].filter(Boolean).join(" · ");
    const mes = nombrePeriodoGasto(g.periodo);
    const fv = /^(\d{4})-(\d{2})-(\d{2})/.exec(g.fechaVencimiento ?? "");
    const vence = fv ? `${fv[3]}/${fv[2]}` : "";
    const rows = dest.map((uid) => ({
      empresa_id: empresaId,
      usuario_id: uid,
      tipo: "gasto_solicitud",
      titulo: "Gasto mensual por revisar",
      cuerpo: `${partes}${mes ? ` — ${mes}` : ""}. ${vence ? `Vence el ${vence}` : "Está por vencer"}: revisalo y dale el visto bueno.`,
      metadata: { gasto_id: g.gastoId, bandeja: "solicitudes", link: `/gastos?ver=${g.gastoId}` },
    }));
    const sb = await getChatServiceClientForEmpresa(empresaId);
    await sb.from("usuario_notificaciones").insert(rows);
  } catch (e) {
    console.warn("[notificarRevisionMensualGasto]", e instanceof Error ? e.message : e);
  }
}

/** Aviso de vencimiento (2 días antes) de un gasto mensual → Guillermo y Juliana. */
export async function notificarVencimientoGasto(
  empresaId: string,
  g: { gastoId: string; tipoGasto: string | null; descripcion: string | null; totalGs: number; fechaVencimiento: string | null }
): Promise<void> {
  try {
    const dest = await destinatariosVencimientoGasto(empresaId);
    if (!dest.length) return;
    const partes = [g.tipoGasto, g.descripcion, gs(g.totalGs)].filter(Boolean);
    const cuando = g.fechaVencimiento ? `vence ${g.fechaVencimiento}` : "por vencer";
    const rows = dest.map((uid) => ({
      empresa_id: empresaId,
      usuario_id: uid,
      tipo: "gasto_vencimiento",
      titulo: "Gasto mensual por vencer",
      cuerpo: `${partes.join(" · ")} — ${cuando}.`,
      metadata: { gasto_id: g.gastoId, bandeja: "gastos", link: "/gastos" },
    }));
    const sb = await getChatServiceClientForEmpresa(empresaId);
    await sb.from("usuario_notificaciones").insert(rows);
  } catch (e) {
    console.warn("[notificarVencimientoGasto]", e instanceof Error ? e.message : e);
  }
}

/** Nombre de un usuario de la empresa (para dejar registrado quién solicitó / aprobó / rechazó). */
export async function nombreUsuarioGasto(empresaId: string, usuarioId: string | null): Promise<string | null> {
  if (!usuarioId) return null;
  try {
    const us = await usuariosEmpresa(empresaId);
    return us.find((u) => u.id === usuarioId)?.nombre ?? null;
  } catch {
    return null;
  }
}

/** Le avisa a quien pidió el gasto que fue aprobado o rechazado (con el motivo). */
export async function notificarResolucionGasto(
  empresaId: string,
  g: { gastoId: string; solicitanteId: string | null; tipoGasto: string | null; descripcion: string | null; totalGs: number; aprobado: boolean; motivo?: string | null },
  actorId: string | null
): Promise<void> {
  try {
    if (!g.solicitanteId || g.solicitanteId === actorId) return;
    const partes = [g.tipoGasto, g.descripcion, gs(g.totalGs)].filter(Boolean).join(" · ");
    const sb = await getChatServiceClientForEmpresa(empresaId);
    await sb.from("usuario_notificaciones").insert([{
      empresa_id: empresaId,
      usuario_id: g.solicitanteId,
      tipo: "gasto_solicitud",
      titulo: g.aprobado ? "Tu solicitud de gasto fue aprobada" : "Tu solicitud de gasto fue rechazada",
      cuerpo: g.aprobado ? `${partes}.` : `${partes} — motivo: ${g.motivo ?? ""}`,
      actor_id: actorId,
      metadata: { gasto_id: g.gastoId, bandeja: "reporte", link: "/reportes/gastos" },
    }]);
  } catch (e) {
    console.warn("[notificarResolucionGasto]", e instanceof Error ? e.message : e);
  }
}
