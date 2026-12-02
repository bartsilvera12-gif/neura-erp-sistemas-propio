/**
 * Soporte · idempotencia server-side (Fase 5.3 / I14 — contrato Fase 6).
 *
 * Alineado BIT-A-BIT con la migración 20261202140005_atencion_ia_request_dedupe.sql.
 *
 * Columnas reales de `neura.soporte_request_dedupe`:
 *   empresa_id, actor_usuario_id, method, endpoint, client_request_id (PK),
 *   payload_hash, response_status (NOT NULL int), response_body (NOT NULL jsonb),
 *   created_at, expires_at.
 *
 * El diseño de la migración NO soporta estado "en vuelo": la operación real se
 * ejecuta en la MISMA TX que el INSERT final. Dedupe contract:
 *
 *   1. checkReplay(ctx): SELECT por PK + payload_hash.
 *      - MATCH exacto (PK + payload_hash) → `{ outcome: "replay", status, body }`
 *      - MATCH PK pero payload_hash distinto → `{ outcome: "conflict", reason: "payload_mismatch" }`
 *      - NO MATCH → `{ outcome: "proceed" }`
 *   2. caller ejecuta la operación real.
 *   3. finalize(): INSERT con response_status + response_body. Si otro worker
 *      insertó primero (PK colisiona), el INSERT falla — el caller debe
 *      re-leer con checkReplay y devolver lo guardado (race-recovery).
 *
 * Sin filas NULL, sin estado en vuelo. Si dos workers ejecutan la misma op
 * en paralelo: ambos ven NO MATCH, ambos ejecutan, el segundo falla al INSERT
 * (PK violation) y entra en race-recovery (lee la respuesta del ganador).
 * Esto es aceptable para operaciones idempotentes a nivel ERP (pero el caller
 * puede no serlo — por eso el 2° worker RE-LEE y sirve la misma respuesta).
 */

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface DedupeContext {
  empresa_id: string;
  actor_usuario_id: string;
  method: "POST" | "PATCH" | "PUT" | "DELETE";
  endpoint: string;
  client_request_id: string;
  body: unknown;
}

export type ReplayOutcome =
  | { outcome: "proceed"; payload_hash: string }
  | { outcome: "replay"; status: number; body: unknown }
  | { outcome: "conflict"; reason: "payload_mismatch" };

export type FinalizeOutcome =
  | { outcome: "stored" }
  | { outcome: "raced"; status: number; body: unknown }
  | { outcome: "conflict"; reason: "payload_mismatch" };

export interface SoporteDedupeStore {
  /**
   * SELECT exacto por PK compuesta.
   * - devuelve la fila si existe; null si no.
   */
  findByPk(input: {
    empresa_id: string; actor_usuario_id: string; method: string;
    endpoint: string; client_request_id: string;
  }): Promise<{ payload_hash: string; response_status: number; response_body: unknown } | null>;

  /**
   * INSERT. Falla con `23505 unique_violation` si alguien ganó la carrera.
   */
  insert(row: {
    empresa_id: string; actor_usuario_id: string; method: string; endpoint: string;
    client_request_id: string; payload_hash: string;
    response_status: number; response_body: unknown;
  }): Promise<{ inserted: boolean; raced: boolean }>;
}

export function canonicalHashBody(body: unknown): string {
  const sortedStr = (x: unknown): string => {
    if (x === null || typeof x !== "object") return JSON.stringify(x);
    if (Array.isArray(x)) return "[" + x.map(sortedStr).join(",") + "]";
    const obj = x as Record<string, unknown>;
    return "{" + Object.keys(obj).sort().map(k => JSON.stringify(k) + ":" + sortedStr(obj[k])).join(",") + "}";
  };
  return createHash("sha256").update(sortedStr(body)).digest("hex");
}

/**
 * Chequeo pre-op. Si devuelve `replay` el caller DEBE responder lo guardado
 * sin ejecutar nada. Si devuelve `conflict` el caller DEBE responder 409.
 * Si devuelve `proceed`, el `payload_hash` ya viene calculado para el INSERT.
 */
export async function checkReplay(
  store: SoporteDedupeStore,
  ctx: DedupeContext,
): Promise<ReplayOutcome> {
  if (!ctx.client_request_id || ctx.client_request_id.length < 8) {
    return { outcome: "proceed", payload_hash: "" };  // sin crid: no dedupe
  }
  const payload_hash = canonicalHashBody(ctx.body ?? null);
  const row = await store.findByPk({
    empresa_id: ctx.empresa_id,
    actor_usuario_id: ctx.actor_usuario_id,
    method: ctx.method,
    endpoint: ctx.endpoint,
    client_request_id: ctx.client_request_id,
  });
  if (!row) return { outcome: "proceed", payload_hash };
  if (row.payload_hash !== payload_hash) return { outcome: "conflict", reason: "payload_mismatch" };
  return { outcome: "replay", status: row.response_status, body: row.response_body };
}

/**
 * Persiste la respuesta final. Si otra request ganó la carrera (23505), se
 * re-lee la respuesta del ganador y se devuelve como `raced` para que el
 * caller la sirva en lugar de la que ejecutó aquí.
 */
export async function finalize(
  store: SoporteDedupeStore,
  ctx: DedupeContext,
  payload_hash: string,
  response_status: number,
  response_body: unknown,
): Promise<FinalizeOutcome> {
  if (!ctx.client_request_id || ctx.client_request_id.length < 8) {
    return { outcome: "stored" };  // sin crid: nada que persistir
  }
  const r = await store.insert({
    empresa_id: ctx.empresa_id, actor_usuario_id: ctx.actor_usuario_id,
    method: ctx.method, endpoint: ctx.endpoint,
    client_request_id: ctx.client_request_id,
    payload_hash, response_status, response_body,
  });
  if (r.inserted) return { outcome: "stored" };
  if (r.raced) {
    const winner = await store.findByPk({
      empresa_id: ctx.empresa_id, actor_usuario_id: ctx.actor_usuario_id,
      method: ctx.method, endpoint: ctx.endpoint, client_request_id: ctx.client_request_id,
    });
    if (!winner) throw new Error("race-recovery: INSERT falló pero SELECT no encontró fila");
    if (winner.payload_hash !== payload_hash) return { outcome: "conflict", reason: "payload_mismatch" };
    return { outcome: "raced", status: winner.response_status, body: winner.response_body };
  }
  throw new Error("insert devolvió estado inconsistente");
}

/** Store real contra Supabase (service role), schema `neura`. */
export function createSoporteDedupeStore(sb: SupabaseClient): SoporteDedupeStore {
  const tbl = () => (sb as any).schema("neura").from("soporte_request_dedupe");
  return {
    async findByPk(input) {
      const { data, error } = await tbl()
        .select("payload_hash, response_status, response_body")
        .eq("empresa_id", input.empresa_id)
        .eq("actor_usuario_id", input.actor_usuario_id)
        .eq("method", input.method)
        .eq("endpoint", input.endpoint)
        .eq("client_request_id", input.client_request_id)
        .maybeSingle();
      if (error) throw error;
      return data ?? null;
    },
    async insert(row) {
      const { error } = await tbl().insert(row);
      if (!error) return { inserted: true, raced: false };
      const code = String((error as any).code || "");
      const msg = String((error as any).message || "");
      if (code === "23505" || /duplicate/i.test(msg)) return { inserted: false, raced: true };
      throw error;
    },
  };
}
