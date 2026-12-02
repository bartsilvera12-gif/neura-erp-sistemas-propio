/**
 * Atención IA — I6: identificación server-side del "kind" de un usuario.
 *
 * Reemplaza `user_metadata.agent_kind` (que el propio usuario puede modificar
 * vía `supabase.auth.updateUser`) por un lookup contra la tabla
 * `soporte_identidades_servicio` (ver migración 20261202140001).
 *
 * Diseño no-invasivo:
 *  - NO cambia la firma de `getAuthUserForApiRoute(request)`.
 *  - Expone una función NUEVA `getAgentIdentity(usuario_id)` que los
 *    handlers nuevos pueden invocar.
 *  - Default seguro: si la tabla no existe, si pg no responde, o si el
 *    feature flag `NEURA_ATENCION_IA_SECURITY_ENABLED` NO es "true",
 *    devuelve `null` → "actor humano por default". Esto preserva 100 %
 *    la operativa existente hasta que el flag se active.
 *  - Cache en proceso de 60 s para no pegarle a la DB en cada request.
 *
 * Secretos: la función NO lee passwords ni tokens. Sólo lee la tabla de
 * identidades (que vive en `neura`, visible al service-role).
 */

import type { SupabaseClient } from "@supabase/supabase-js";

export type AgentKind = "agente_atencion" | "agente_tecnico" | "bot_interno";

export interface AgentIdentity {
  usuario_id: string;
  agent_kind: AgentKind;
  empresa_id: string;
  activa: boolean;
}

interface CacheEntry {
  value: AgentIdentity | null;
  at: number;
}

const CACHE_TTL_MS = 60_000;
const cache = new Map<string, CacheEntry>();

export function _resetAgentIdentityCacheForTests(): void {
  cache.clear();
}

export function isAtencionIaSecurityEnabled(): boolean {
  return process.env.NEURA_ATENCION_IA_SECURITY_ENABLED === "true";
}

/**
 * Devuelve la identidad de servicio asociada a `usuario_id`, o `null` si
 * es un humano (sin fila en la tabla).
 *
 * PRECONDICIÓN: `svc` debe ser un cliente del SCHEMA institucional
 * (el que tiene `usuarios`, `empresas`, `soporte_identidades_servicio`).
 *
 * Fallbacks seguros:
 *  - Flag off → null.
 *  - Tabla inexistente → null (silencioso; logs al stderr).
 *  - Error de DB → null (silencioso; nunca bloquea un request).
 */
export async function getAgentIdentity(
  svc: SupabaseClient,
  usuario_id: string,
): Promise<AgentIdentity | null> {
  if (!isAtencionIaSecurityEnabled()) return null;
  if (!usuario_id) return null;

  const hit = cache.get(usuario_id);
  const now = Date.now();
  if (hit && now - hit.at < CACHE_TTL_MS) return hit.value;

  try {
    const { data, error } = await svc
      .from("soporte_identidades_servicio")
      .select("usuario_id, agent_kind, empresa_id, activa")
      .eq("usuario_id", usuario_id)
      .maybeSingle();
    if (error) {
      // Error silencioso → humano por default. No cachear negativos permanentes
      // (TTL igual se aplica al null cacheado).
      console.warn("[atencion_ia:getAgentIdentity] db error → null", { message: error.message });
      cache.set(usuario_id, { value: null, at: now });
      return null;
    }
    const value: AgentIdentity | null = data && data.activa !== false
      ? {
          usuario_id: data.usuario_id,
          agent_kind: data.agent_kind as AgentKind,
          empresa_id: data.empresa_id,
          activa: data.activa !== false,
        }
      : null;
    cache.set(usuario_id, { value, at: now });
    return value;
  } catch (err) {
    console.warn("[atencion_ia:getAgentIdentity] excepción → null", { err: String((err as any)?.message || err) });
    cache.set(usuario_id, { value: null, at: now });
    return null;
  }
}

/**
 * Chequeo defensivo: nunca confiar en `user_metadata.agent_kind` como
 * fuente de identidad. Devuelve true si el usuario tiene seteado algo
 * en user_metadata relacionado con agent_kind — para loggear la tentativa
 * sin usarla.
 */
export function hasSuspiciousUserMetadataAgentClaim(user: { user_metadata?: any } | null | undefined): boolean {
  const meta = user?.user_metadata;
  if (!meta || typeof meta !== "object") return false;
  return typeof (meta as any).agent_kind === "string";
}
