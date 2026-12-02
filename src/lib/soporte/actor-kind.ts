/**
 * Soporte · identificación server-side del autor de un comentario (Fase 5.3 / I3).
 *
 * Deriva actor_kind desde el CONTEXTO del request, no desde campos enviados
 * por el cliente — evita que una cuenta humana insertar como "agente_tecnico"
 * o viceversa. Lo guarda en tabla PARALELA en schema `neura`:
 *   neura.soporte_comentario_actor (comentario_id, actor_kind, origen_agente,
 *                                   agent_version, inferido_de, created_at).
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import type { IdentityResolution } from "@/lib/auth/agent-identity";

export type ActorKind = "humano" | "atencion_ia" | "agente_tecnico" | "sistema";

export interface ActorContext {
  identity: IdentityResolution;
  /** Header `x-agent-version` para audit, opcional. */
  agent_version?: string | null;
}

export interface ActorDescriptor {
  actor_kind: ActorKind;
  origen_agente: string | null;   // "atencion_ia" / "agente_tecnico_neurita" / null
  agent_version: string | null;
  inferido_de: "identity.verified_agent" | "identity.verified_human" | "identity.security_disabled" | "fallback_sistema";
}

/**
 * Deriva el actor_kind a partir de la IdentityResolution.
 * Es el ÚNICO lugar que hace este mapeo — handlers nunca inventan actor_kind.
 */
export function deriveActorKind(ctx: ActorContext): ActorDescriptor {
  const { identity, agent_version = null } = ctx;
  switch (identity.status) {
    case "security_disabled":
      // Modo legacy: asumimos humano para no romper operativa; audit lo marca.
      return { actor_kind: "humano", origen_agente: null, agent_version, inferido_de: "identity.security_disabled" };
    case "verified_human":
      return { actor_kind: "humano", origen_agente: null, agent_version, inferido_de: "identity.verified_human" };
    case "verified_agent": {
      const kind: ActorKind = identity.agent_kind === "atencion_ia" ? "atencion_ia"
        : identity.agent_kind === "agente_tecnico" ? "agente_tecnico"
        : "sistema";
      const origen = identity.agent_kind === "atencion_ia" ? "atencion_ia"
        : identity.agent_kind === "agente_tecnico" ? "agente_tecnico_neurita"
        : "sistema";
      return { actor_kind: kind, origen_agente: origen, agent_version, inferido_de: "identity.verified_agent" };
    }
    default:
      // deactivated / unknown / error: no deberían llegar al INSERT; si pasa,
      // marcamos "sistema" para no claim humano.
      return { actor_kind: "sistema", origen_agente: null, agent_version, inferido_de: "fallback_sistema" };
  }
}

/**
 * Inserta en `neura.soporte_comentario_actor` el descriptor derivado.
 * Idempotente por PK (comentario_id). Fail-silent para no romper la operativa
 * legacy si la tabla aún no existe en el entorno (el flag OFF permite correr
 * sin la migración aplicada).
 */
export async function recordComentarioActor(
  sb: SupabaseClient,
  empresa_id: string,
  comentario_id: string,
  descriptor: ActorDescriptor,
): Promise<void> {
  try {
    await sb.schema("neura" as unknown as "public").from("soporte_comentario_actor").upsert({
      empresa_id,
      comentario_id,
      actor_kind: descriptor.actor_kind,
      origen_agente: descriptor.origen_agente,
      agent_version: descriptor.agent_version,
      inferido_de: descriptor.inferido_de,
    }, { onConflict: "empresa_id,comentario_id" });
  } catch (err) {
    console.warn("[soporte/actor-kind] recordComentarioActor fail-silent", { comentario_id, err: String((err as any)?.message || err) });
  }
}
