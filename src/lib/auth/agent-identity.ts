/**
 * Atención IA — Identidad de servicio server-side (Fase 5.1.1).
 *
 * CAMBIOS CLAVE respecto a Fase 5.1:
 *   · Eliminada la equivalencia null = humano. Ahora la resolución devuelve
 *     un **enum discriminado** con 8 estados mutuamente excluyentes.
 *   · Fail-closed: `error_resolution`, `unknown_identity` y `deactivated`
 *     NUNCA otorgan privilegios humanos. El caller decide bloqueo según
 *     el estado + el permiso requerido.
 *   · `getAgentIdentityFresh()` bypasea el cache — obligatorio antes de
 *     operaciones privilegiadas.
 *   · Chequeo opcional de `empresa_id` contra el contexto autenticado
 *     para evitar cruces entre empresas.
 *   · Los errores de DB jamás se cachean como "humano" (anteriormente
 *     se guardaba `null` que colapsaba con "humano por default").
 */

import type { SupabaseClient } from "@supabase/supabase-js";

// Fase 6 canonical: valores alineados con migración 20261202140007 y
// con los otros dos repos (neura-agente-soporte, neura-agente-atencion).
// Antes el ERP definía "agente_atencion"; se renombró a "atencion_ia" para
// unificar.
export type AgentKind = "atencion_ia" | "agente_tecnico" | "bot_interno";

/**
 * Enum discriminado de resolución de identidad. Mutuamente excluyente.
 */
export type IdentityResolution =
  | { status: "security_disabled" }                                        // Flag off: operativa legacy.
  | { status: "verified_human"; usuario_id: string }                       // Sin fila en identidades → humano (sólo con flag ON).
  | { status: "verified_agent"; usuario_id: string; agent_kind: AgentKind; empresa_id: string }
  | { status: "deactivated"; usuario_id: string; agent_kind: AgentKind; empresa_id: string }
  | { status: "unknown_identity"; reason: "no_usuario_id" | "no_sesion" }  // No se recibió identidad válida.
  | { status: "error_resolution"; message: string };                       // DB error / tabla inexistente.

export function isAtencionIaSecurityEnabled(): boolean {
  return process.env.NEURA_ATENCION_IA_SECURITY_ENABLED === "true";
}

interface CacheEntry {
  // IMPORTANTE: SÓLO se cachean estados determinísticos y verificados.
  // Nunca `error_resolution`, nunca "humano por fallback".
  value: Extract<IdentityResolution, { status: "verified_agent" | "deactivated" | "verified_human" }>;
  at: number;
}

const CACHE_TTL_MS = 60_000;
const cache = new Map<string, CacheEntry>();

export function _resetAgentIdentityCacheForTests(): void {
  cache.clear();
}

/**
 * Resuelve la identidad del usuario. Usa cache (TTL 60s) para operaciones
 * rutinarias (listar, leer). **Para operaciones privilegiadas usar
 * `getAgentIdentityFresh()`** — bypasea el cache.
 *
 * NO lanza; siempre devuelve un `IdentityResolution`.
 */
export async function getAgentIdentity(
  svc: SupabaseClient,
  usuario_id: string | null | undefined,
): Promise<IdentityResolution> {
  return _resolve(svc, usuario_id, { useCache: true });
}

/**
 * Como `getAgentIdentity` pero sin cache. Obligatorio antes de operaciones
 * privilegiadas: una identidad recién desactivada debe perder acceso en el
 * próximo request, no en 60 segundos.
 */
export async function getAgentIdentityFresh(
  svc: SupabaseClient,
  usuario_id: string | null | undefined,
): Promise<IdentityResolution> {
  return _resolve(svc, usuario_id, { useCache: false });
}

async function _resolve(
  svc: SupabaseClient,
  usuario_id: string | null | undefined,
  opts: { useCache: boolean },
): Promise<IdentityResolution> {
  if (!isAtencionIaSecurityEnabled()) {
    return { status: "security_disabled" };
  }
  if (!usuario_id) {
    return { status: "unknown_identity", reason: "no_usuario_id" };
  }
  if (opts.useCache) {
    const hit = cache.get(usuario_id);
    if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.value;
  }
  try {
    const { data, error } = await (svc as any)
      .schema("neura")
      .from("soporte_identidades_servicio")
      .select("usuario_id, agent_kind, empresa_id, activa")
      .eq("usuario_id", usuario_id)
      .maybeSingle();
    if (error) {
      // Fail-closed: NUNCA cacheamos esto como "humano". Devolvemos error
      // explícito para que el caller decida si denegar la operación.
      return { status: "error_resolution", message: error.message ?? "db_error" };
    }
    if (!data) {
      // Sin fila => humano verificado (con flag ON, la ausencia es señal
      // intencional). Es seguro cachearlo porque es un estado estable.
      const value: IdentityResolution = { status: "verified_human", usuario_id };
      cache.set(usuario_id, { value: value as any, at: Date.now() });
      return value;
    }
    const ak = data.agent_kind as AgentKind;
    const empresa_id = String(data.empresa_id);
    if (data.activa === false) {
      const value: IdentityResolution = { status: "deactivated", usuario_id, agent_kind: ak, empresa_id };
      // Cacheamos "deactivated" porque es un estado consistente; el bypass
      // fresh() permite revocación inmediata para operaciones privilegiadas.
      cache.set(usuario_id, { value: value as any, at: Date.now() });
      return value;
    }
    const value: IdentityResolution = { status: "verified_agent", usuario_id, agent_kind: ak, empresa_id };
    cache.set(usuario_id, { value: value as any, at: Date.now() });
    return value;
  } catch (err) {
    return {
      status: "error_resolution",
      message: String((err as any)?.message ?? err),
    };
  }
}

/**
 * Chequeo de aislamiento por empresa. Devuelve true sólo si:
 *   · La identidad está `verified_agent` (no humano, no deactivated).
 *   · Su `empresa_id` coincide con la pasada.
 *
 * Diseñado para ser llamado DESPUÉS de resolver permisos humanos, cuando
 * un agente intenta actuar: evita que un agente de empresa A opere sobre
 * datos de empresa B aunque su JWT sea técnicamente válido.
 */
export function agentBelongsToEmpresa(id: IdentityResolution, empresaId: string): boolean {
  return id.status === "verified_agent" && id.empresa_id === empresaId;
}

/**
 * Autorización para operación PRIVILEGIADA de un agente. Fail-closed por
 * construcción. Reglas:
 *   · security_disabled → `{ allow: false, reason: "security_disabled" }`
 *     (la operación privilegiada nueva requiere el flag ON; con flag OFF
 *     el agente no debería estar emitiéndola — si lo intenta se bloquea).
 *   · verified_agent con empresa correcta → `{ allow: true, agent_kind, empresa_id }`.
 *   · verified_human → `{ allow: false, reason: "humans_use_assertions" }`
 *     (humanos deben usar el flujo de assertions, no este gate).
 *   · deactivated → `{ allow: false, reason: "deactivated" }`.
 *   · error_resolution / unknown_identity → `{ allow: false, reason: "cannot_verify" }`.
 *   · Mismatch de empresa → `{ allow: false, reason: "empresa_mismatch" }`.
 */
export function allowPrivilegedAgentAction(
  id: IdentityResolution,
  ctx: { empresaId: string; requiredKinds?: AgentKind[] },
): { allow: true; agent_kind: AgentKind; empresa_id: string } | { allow: false; reason: string } {
  if (id.status === "security_disabled") return { allow: false, reason: "security_disabled" };
  if (id.status === "verified_human")    return { allow: false, reason: "humans_use_assertions" };
  if (id.status === "deactivated")       return { allow: false, reason: "deactivated" };
  if (id.status === "unknown_identity")  return { allow: false, reason: `unknown_identity:${id.reason}` };
  if (id.status === "error_resolution")  return { allow: false, reason: "cannot_verify" };
  // id.status === "verified_agent"
  if (id.empresa_id !== ctx.empresaId)   return { allow: false, reason: "empresa_mismatch" };
  if (ctx.requiredKinds && !ctx.requiredKinds.includes(id.agent_kind)) {
    return { allow: false, reason: `kind_not_allowed:${id.agent_kind}` };
  }
  return { allow: true, agent_kind: id.agent_kind, empresa_id: id.empresa_id };
}

/**
 * Chequeo defensivo: tentativa de suplantación vía `user_metadata.agent_kind`.
 * El campo es modificable por el propio usuario. NUNCA se lee para
 * identidad; sólo se loggea para alertar.
 */
export function hasSuspiciousUserMetadataAgentClaim(user: { user_metadata?: any } | null | undefined): boolean {
  const meta = user?.user_metadata;
  if (!meta || typeof meta !== "object") return false;
  return typeof (meta as any).agent_kind === "string";
}
