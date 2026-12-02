/**
 * Soporte · autorizaciones humanas verificables (Fase 5.3 / I10-I11).
 *
 * Firma HMAC-SHA256 de las 9 campos canónicos de una assertion, con secreto
 * independiente del JWT (`SOPORTE_ASSERTION_HMAC_KEY`). La verificación es
 * atómica: dentro de la misma TX se valida firma + vigencia + alcance,
 * se inserta el consumption (UNIQUE assertion_id → segundo intento cae),
 * y recién entonces el handler ejecuta la operación privilegiada.
 *
 * No depende de PostgreSQL REAL para firmar/verificar — las funciones
 * son puras respecto al secreto. La atomicidad DE DB sí depende de PG;
 * los tests lo mockean para el camino lógico.
 */

import { createHmac, randomUUID } from "node:crypto";

export const ASSERTION_ACTIONS = [
  "cerrar_ticket_sin_verificacion",
  "cancelar_ticket",
  "reasignar",
  "ejecutar_comando",
  "publicar_cambio",
  "corregir_datos_masivo",
  "cambiar_estructura",
  "cambiar_variable_servidor",
] as const;
export type AssertionAction = (typeof ASSERTION_ACTIONS)[number];

export interface AssertionInput {
  empresa_id: string;
  ticket_id: string;
  usuario_autorizante_id: string;
  action: AssertionAction;
  scope?: Record<string, unknown>;
  expires_in_seconds?: number;  // default 900 (15 min)
}

export interface AssertionRow {
  id: string;
  empresa_id: string;
  ticket_id: string;
  usuario_autorizante_id: string;
  action: AssertionAction;
  scope: Record<string, unknown>;
  issued_at: string;
  expires_at: string;
  nonce: string;
  signature: string;
}

/**
 * Serialización determinística (claves ordenadas, sin espacios).
 */
export function canonicalJson(obj: unknown): string {
  const sorted = (x: unknown): unknown => {
    if (x === null || typeof x !== "object") return x;
    if (Array.isArray(x)) return x.map(sorted);
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(x as Record<string, unknown>).sort()) out[k] = sorted((x as Record<string, unknown>)[k]);
    return out;
  };
  return JSON.stringify(sorted(obj));
}

function hmacSecret(): string {
  const s = process.env.SOPORTE_ASSERTION_HMAC_KEY?.trim();
  if (!s || s.length < 32) {
    throw new Error("SOPORTE_ASSERTION_HMAC_KEY ausente o <32 bytes — requerida para firmar/verificar assertions");
  }
  return s;
}

export function signAssertion(a: Omit<AssertionRow, "signature">): string {
  const payload = canonicalJson({
    id: a.id, empresa_id: a.empresa_id, ticket_id: a.ticket_id,
    usuario_autorizante_id: a.usuario_autorizante_id,
    action: a.action, scope: a.scope ?? {},
    issued_at: a.issued_at, expires_at: a.expires_at, nonce: a.nonce,
  });
  return createHmac("sha256", hmacSecret()).update(payload).digest("hex");
}

export type VerifyResult =
  | { ok: true }
  | { ok: false; reason: "bad_signature" | "expired" | "invalid_times" | "wrong_empresa" | "wrong_ticket" | "wrong_action" | "unknown_action" | "missing_fields" };

export function verifyAssertion(
  a: AssertionRow,
  ctx: { empresa_id: string; ticket_id: string; action: AssertionAction; now?: number },
): VerifyResult {
  if (!a?.id || !a.empresa_id || !a.ticket_id || !a.action || !a.nonce || !a.signature || !a.issued_at || !a.expires_at) {
    return { ok: false, reason: "missing_fields" };
  }
  if (!ASSERTION_ACTIONS.includes(a.action)) return { ok: false, reason: "unknown_action" };
  const now = ctx.now ?? Date.now();
  const issued = Date.parse(a.issued_at);
  const expires = Date.parse(a.expires_at);
  if (!Number.isFinite(issued) || !Number.isFinite(expires) || issued >= expires) return { ok: false, reason: "invalid_times" };
  if (expires <= now) return { ok: false, reason: "expired" };
  if (a.empresa_id !== ctx.empresa_id) return { ok: false, reason: "wrong_empresa" };
  if (a.ticket_id !== ctx.ticket_id) return { ok: false, reason: "wrong_ticket" };
  if (a.action !== ctx.action) return { ok: false, reason: "wrong_action" };
  const expected = signAssertion({
    id: a.id, empresa_id: a.empresa_id, ticket_id: a.ticket_id,
    usuario_autorizante_id: a.usuario_autorizante_id,
    action: a.action, scope: a.scope,
    issued_at: a.issued_at, expires_at: a.expires_at, nonce: a.nonce,
  });
  // Comparación en tiempo constante.
  if (expected.length !== a.signature.length) return { ok: false, reason: "bad_signature" };
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ a.signature.charCodeAt(i);
  if (diff !== 0) return { ok: false, reason: "bad_signature" };
  return { ok: true };
}

/**
 * Builder de una assertion lista para INSERT. Genera id + nonce + firma.
 * Vencimiento default: 15 minutos. Cap duro: 60 minutos.
 */
export function buildSignedAssertion(input: AssertionInput): AssertionRow {
  if (!ASSERTION_ACTIONS.includes(input.action)) {
    throw new Error(`action inválida: ${input.action}`);
  }
  const secs = Math.max(60, Math.min(input.expires_in_seconds ?? 900, 3600));
  const now = new Date();
  const base: Omit<AssertionRow, "signature"> = {
    id: randomUUID(),
    empresa_id: input.empresa_id,
    ticket_id: input.ticket_id,
    usuario_autorizante_id: input.usuario_autorizante_id,
    action: input.action,
    scope: input.scope ?? {},
    issued_at: now.toISOString(),
    expires_at: new Date(now.getTime() + secs * 1000).toISOString(),
    nonce: randomUUID(),
  };
  return { ...base, signature: signAssertion(base) };
}

/**
 * Chequeo de scope (Fase 6, hallazgo 6): el `scopeReq` sólo es válido si
 * TODAS sus claves están en `scopeAssert` Y los valores coinciden
 * exactamente. Parámetros adicionales no autorizados → rechazo.
 *
 * Antes (Fase 5.3): se ignoraban claves no presentes en la assertion — una
 * assertion para {repo:"demo"} permitía pedir también {tabla:"X"}. CORREGIDO.
 *
 * Diseñado para: {"repo": "demo/sistema-ventas"} o {"tabla": "facturas"}.
 */
export function scopeCovers(scopeAssert: Record<string, unknown> = {}, scopeReq: Record<string, unknown>): boolean {
  for (const [k, v] of Object.entries(scopeReq)) {
    if (!(k in scopeAssert)) return false;  // Fase 6: clave no autorizada
    if (JSON.stringify(scopeAssert[k]) !== JSON.stringify(v)) return false;
  }
  return true;
}
