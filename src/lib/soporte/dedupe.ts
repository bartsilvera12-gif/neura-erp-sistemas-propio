/**
 * Soporte · idempotencia server-side (Fase 5.3 / I14).
 *
 * Tabla `neura.soporte_request_dedupe` con PK compuesta:
 *   (empresa_id, actor_usuario_id, method, endpoint, client_request_id)
 * + `payload_hash` para detectar RE-uso del mismo client_request_id con
 *   payload distinto (409 idempotency_conflict).
 *
 * Contrato:
 *   - checkAndReserve(): primer intento → { outcome: "proceed" }.
 *                        mismo crid + mismo payload → { outcome: "replay", response }
 *                        mismo crid + payload distinto → { outcome: "conflict" }
 *   - finalize(): guarda la response hash + body para que el replay devuelva
 *                 lo mismo. Si no se llama, la fila queda "en vuelo" y el
 *                 próximo intento con mismo crid+payload re-espera; el gc de
 *                 la tabla barre filas abandonadas tras `inFlightTtlMs`.
 *
 * Nota: la atomicidad real requiere PG (ON CONFLICT DO NOTHING + SELECT
 * dentro de la misma TX). Los tests aquí lo mockean para el camino lógico;
 * el commit incluye la migración 20261202140005_... que crea la tabla.
 */

import { createHash } from "node:crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface DedupeContext {
  empresa_id: string;
  actor_usuario_id: string;
  method: "POST" | "PATCH" | "PUT" | "DELETE";
  endpoint: string;              // p.ej. "/api/soporte/tickets/:id/comentarios"
  client_request_id: string;     // header `idempotency-key` del cliente
  body: unknown;                 // payload JSON (se hashea canónicamente)
}

export type ReserveOutcome =
  | { outcome: "proceed"; row_id: string }
  | { outcome: "replay"; status: number; response_body: unknown }
  | { outcome: "conflict"; reason: "payload_mismatch" | "in_flight_same_crid" };

export interface SoporteDedupeStore {
  /**
   * INSERT ... ON CONFLICT (pk) DO NOTHING RETURNING *.
   * Devuelve la fila insertada (first-writer) o la existente.
   */
  insertOrGet(input: {
    empresa_id: string; actor_usuario_id: string; method: string;
    endpoint: string; client_request_id: string; payload_hash: string;
  }): Promise<{ inserted: boolean; row: {
    id: string; payload_hash: string; status: number | null; response_body: unknown | null;
    created_at: string;
  }}>;
  updateResponse(id: string, status: number, body: unknown): Promise<void>;
}

export function canonicalHashBody(body: unknown): string {
  const sortedStr = (x: unknown): string => {
    if (x === null || typeof x !== "object") return JSON.stringify(x);
    if (Array.isArray(x)) return "[" + x.map(sortedStr).join(",") + "]";
    const obj = x as Record<string, unknown>;
    const keys = Object.keys(obj).sort();
    return "{" + keys.map(k => JSON.stringify(k) + ":" + sortedStr(obj[k])).join(",") + "}";
  };
  return createHash("sha256").update(sortedStr(body)).digest("hex");
}

const DEFAULT_IN_FLIGHT_TTL_MS = 60_000;

export async function checkAndReserve(
  store: SoporteDedupeStore,
  ctx: DedupeContext,
  opts: { inFlightTtlMs?: number } = {},
): Promise<ReserveOutcome> {
  if (!ctx.client_request_id || ctx.client_request_id.length < 8) {
    // Sin idempotency key: no dedupe server-side.
    return { outcome: "proceed", row_id: "" };
  }
  const payload_hash = canonicalHashBody(ctx.body ?? null);
  const { inserted, row } = await store.insertOrGet({
    empresa_id: ctx.empresa_id,
    actor_usuario_id: ctx.actor_usuario_id,
    method: ctx.method,
    endpoint: ctx.endpoint,
    client_request_id: ctx.client_request_id,
    payload_hash,
  });
  if (inserted) return { outcome: "proceed", row_id: row.id };
  if (row.payload_hash !== payload_hash) return { outcome: "conflict", reason: "payload_mismatch" };
  if (row.status === null) {
    // En vuelo: ¿expirado?
    const ttl = opts.inFlightTtlMs ?? DEFAULT_IN_FLIGHT_TTL_MS;
    if (Date.now() - new Date(row.created_at).getTime() > ttl) {
      // GC pasivo: lo tratamos como abandonado, re-reservamos con proceed.
      return { outcome: "proceed", row_id: row.id };
    }
    return { outcome: "conflict", reason: "in_flight_same_crid" };
  }
  return { outcome: "replay", status: row.status, response_body: row.response_body };
}

export async function finalize(
  store: SoporteDedupeStore,
  row_id: string,
  status: number,
  response_body: unknown,
): Promise<void> {
  if (!row_id) return;
  await store.updateResponse(row_id, status, response_body);
}

/**
 * Store real contra Supabase (service role). Opera SIEMPRE sobre schema `neura`.
 * Fail-closed: el caller se encarga del gate; aquí sólo encapsulamos SQL.
 */
export function createSoporteDedupeStore(sb: SupabaseClient): SoporteDedupeStore {
  const tbl = () => sb.schema("neura" as unknown as "public").from("soporte_request_dedupe");
  return {
    async insertOrGet(input) {
      // Paso 1: intentar INSERT. PG usa ON CONFLICT DO NOTHING vía la unique PK.
      const { data: inserted, error: insErr } = await tbl()
        .insert({ ...input, status: null, response_body: null })
        .select("id, payload_hash, status, response_body, created_at")
        .maybeSingle();
      if (!insErr && inserted) return { inserted: true, row: inserted as any };
      // Paso 2: ya existía → SELECT por PK.
      const { data: existing, error: selErr } = await tbl()
        .select("id, payload_hash, status, response_body, created_at")
        .eq("empresa_id", input.empresa_id)
        .eq("actor_usuario_id", input.actor_usuario_id)
        .eq("method", input.method)
        .eq("endpoint", input.endpoint)
        .eq("client_request_id", input.client_request_id)
        .maybeSingle();
      if (selErr || !existing) throw selErr ?? new Error("dedupe lookup failed");
      return { inserted: false, row: existing as any };
    },
    async updateResponse(id, status, body) {
      await tbl().update({ status, response_body: body, completed_at: new Date().toISOString() }).eq("id", id);
    },
  };
}
