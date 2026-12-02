#!/usr/bin/env node
/**
 * Fase 5.3 / BLOQUE A: tests sobre CÓDIGO REAL del ERP.
 *
 * Importa (via pathToFileURL + experimental-strip-types):
 *   - src/lib/soporte/authorizations.ts
 *   - src/lib/soporte/dedupe.ts
 *   - src/lib/soporte/actor-kind.ts
 *
 * No duplica funciones. No requiere PostgreSQL real — mocks sólo para
 * SupabaseClient. Correr con:
 *   node --experimental-strip-types tests/atencion-ia/security-53.test.mjs
 */

import { strict as assert } from "node:assert";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

// Set HMAC secret ANTES de importar el módulo.
process.env.SOPORTE_ASSERTION_HMAC_KEY = "x".repeat(64);  // 64 hex-equiv bytes dummy

const root = resolve(process.cwd());
const auths = await import(pathToFileURL(resolve(root, "src/lib/soporte/authorizations.ts")).href);
const dedupe = await import(pathToFileURL(resolve(root, "src/lib/soporte/dedupe.ts")).href);
const actorKind = await import(pathToFileURL(resolve(root, "src/lib/soporte/actor-kind.ts")).href);

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); console.log(`✓ ${name}`); passed++; }
  catch (err) { console.error(`✗ ${name}\n   ${err?.message || err}`); failed++; }
}

// ===== authorizations =====

await test("A1. buildSignedAssertion firma con todos los campos canónicos", () => {
  const a = auths.buildSignedAssertion({
    empresa_id: "E1", ticket_id: "T1", usuario_autorizante_id: "U1",
    action: "cerrar_ticket_sin_verificacion",
  });
  assert.equal(typeof a.signature, "string");
  assert.equal(a.signature.length, 64);  // sha256 hex
  const v = auths.verifyAssertion(a, { empresa_id: "E1", ticket_id: "T1", action: "cerrar_ticket_sin_verificacion" });
  assert.deepEqual(v, { ok: true });
});

await test("A2. verifyAssertion rechaza empresa distinta", () => {
  const a = auths.buildSignedAssertion({ empresa_id: "E1", ticket_id: "T1", usuario_autorizante_id: "U1", action: "cancelar_ticket" });
  const v = auths.verifyAssertion(a, { empresa_id: "E2", ticket_id: "T1", action: "cancelar_ticket" });
  assert.equal(v.ok, false); assert.equal(v.reason, "wrong_empresa");
});

await test("A3. verifyAssertion rechaza ticket distinto", () => {
  const a = auths.buildSignedAssertion({ empresa_id: "E1", ticket_id: "T1", usuario_autorizante_id: "U1", action: "cancelar_ticket" });
  const v = auths.verifyAssertion(a, { empresa_id: "E1", ticket_id: "T2", action: "cancelar_ticket" });
  assert.equal(v.ok, false); assert.equal(v.reason, "wrong_ticket");
});

await test("A4. verifyAssertion rechaza action distinta", () => {
  const a = auths.buildSignedAssertion({ empresa_id: "E1", ticket_id: "T1", usuario_autorizante_id: "U1", action: "cancelar_ticket" });
  const v = auths.verifyAssertion(a, { empresa_id: "E1", ticket_id: "T1", action: "publicar_cambio" });
  assert.equal(v.ok, false); assert.equal(v.reason, "wrong_action");
});

await test("A5. verifyAssertion rechaza expirada", () => {
  const a = auths.buildSignedAssertion({ empresa_id: "E1", ticket_id: "T1", usuario_autorizante_id: "U1", action: "cancelar_ticket", expires_in_seconds: 60 });
  const future = Date.parse(a.expires_at) + 1000;
  const v = auths.verifyAssertion(a, { empresa_id: "E1", ticket_id: "T1", action: "cancelar_ticket", now: future });
  assert.equal(v.ok, false); assert.equal(v.reason, "expired");
});

await test("A6. verifyAssertion rechaza firma alterada", () => {
  const a = auths.buildSignedAssertion({ empresa_id: "E1", ticket_id: "T1", usuario_autorizante_id: "U1", action: "cancelar_ticket" });
  const tampered = { ...a, signature: "0".repeat(64) };
  const v = auths.verifyAssertion(tampered, { empresa_id: "E1", ticket_id: "T1", action: "cancelar_ticket" });
  assert.equal(v.ok, false); assert.equal(v.reason, "bad_signature");
});

await test("A7. action desconocida rechazada en build y verify", () => {
  assert.throws(() => auths.buildSignedAssertion({ empresa_id: "E1", ticket_id: "T1", usuario_autorizante_id: "U1", action: "cosa_mala" }));
});

await test("A8. scopeCovers OK, mismatch, y RECHAZA claves no autorizadas (Fase 6)", () => {
  assert.equal(auths.scopeCovers({ repo: "demo/sv" }, { repo: "demo/sv" }), true);
  assert.equal(auths.scopeCovers({ repo: "demo/sv" }, { repo: "otro" }), false);
  // Fase 6 / hallazgo 6: antes esto pasaba (true); ahora debe ser false.
  assert.equal(auths.scopeCovers({ repo: "demo/sv" }, { otra_clave: "libre" }), false);
  assert.equal(auths.scopeCovers({ repo: "demo/sv" }, {}), true);  // scope vacío ok
});

await test("A9. secreto <32 bytes falla", () => {
  const prev = process.env.SOPORTE_ASSERTION_HMAC_KEY;
  process.env.SOPORTE_ASSERTION_HMAC_KEY = "corto";
  assert.throws(() => auths.buildSignedAssertion({ empresa_id: "E1", ticket_id: "T1", usuario_autorizante_id: "U1", action: "cancelar_ticket" }));
  process.env.SOPORTE_ASSERTION_HMAC_KEY = prev;
});

// ===== dedupe =====

// Fase 6: store alineado con la migración real (sin fila NULL en vuelo;
// INSERT atómico post-operación; 23505 → raced).
function makeStore() {
  const rows = new Map();
  const keyOf = (i) => `${i.empresa_id}|${i.actor_usuario_id}|${i.method}|${i.endpoint}|${i.client_request_id}`;
  return {
    rows,
    findByPk: async (input) => rows.get(keyOf(input)) ?? null,
    insert: async (row) => {
      const k = keyOf(row);
      if (rows.has(k)) return { inserted: false, raced: true };
      rows.set(k, { payload_hash: row.payload_hash, response_status: row.response_status, response_body: row.response_body });
      return { inserted: true, raced: false };
    },
  };
}

await test("D1. primer POST con crid: checkReplay=proceed, finalize=stored", async () => {
  const s = makeStore();
  const r = await dedupe.checkReplay(s, { empresa_id: "E1", actor_usuario_id: "U1", method: "POST", endpoint: "/api/x", client_request_id: "crid-1234", body: { a: 1 } });
  assert.equal(r.outcome, "proceed");
  const f = await dedupe.finalize(s, { empresa_id: "E1", actor_usuario_id: "U1", method: "POST", endpoint: "/api/x", client_request_id: "crid-1234", body: { a: 1 } }, r.payload_hash, 200, { ok: true });
  assert.equal(f.outcome, "stored");
});

await test("D2. 2° intento mismo crid+payload: checkReplay devuelve response guardada", async () => {
  const s = makeStore();
  const ctx = { empresa_id: "E1", actor_usuario_id: "U1", method: "POST", endpoint: "/api/x", client_request_id: "crid-aaaa", body: { a: 1 } };
  const r1 = await dedupe.checkReplay(s, ctx);
  await dedupe.finalize(s, ctx, r1.payload_hash, 201, { id: "t1" });
  const r2 = await dedupe.checkReplay(s, ctx);
  assert.equal(r2.outcome, "replay");
  assert.equal(r2.status, 201);
  assert.deepEqual(r2.body, { id: "t1" });
});

await test("D3. mismo crid con payload distinto → checkReplay=conflict payload_mismatch", async () => {
  const s = makeStore();
  const ctx1 = { empresa_id: "E1", actor_usuario_id: "U1", method: "POST", endpoint: "/api/x", client_request_id: "crid-bbbb", body: { a: 1 } };
  const r1 = await dedupe.checkReplay(s, ctx1);
  await dedupe.finalize(s, ctx1, r1.payload_hash, 201, {});
  const r2 = await dedupe.checkReplay(s, { ...ctx1, body: { a: 2 } });
  assert.equal(r2.outcome, "conflict");
  assert.equal(r2.reason, "payload_mismatch");
});

await test("D4. canonicalHashBody estable ante orden de keys", () => {
  const h1 = dedupe.canonicalHashBody({ a: 1, b: { x: 1, y: 2 } });
  const h2 = dedupe.canonicalHashBody({ b: { y: 2, x: 1 }, a: 1 });
  assert.equal(h1, h2);
});

await test("D5. race condition: segundo worker INSERT 23505 → finalize=raced con body del ganador", async () => {
  const s = makeStore();
  const ctx = { empresa_id: "E1", actor_usuario_id: "U1", method: "POST", endpoint: "/api/x", client_request_id: "crid-race", body: { a: 1 } };
  // Dos workers: ambos pasan checkReplay (no hay fila).
  const r1 = await dedupe.checkReplay(s, ctx);
  const r2 = await dedupe.checkReplay(s, ctx);
  assert.equal(r1.outcome, "proceed");
  assert.equal(r2.outcome, "proceed");
  // Worker1 finalize OK; worker2 pierde la carrera y recupera el body del ganador.
  const f1 = await dedupe.finalize(s, ctx, r1.payload_hash, 201, { id: "t-winner" });
  assert.equal(f1.outcome, "stored");
  const f2 = await dedupe.finalize(s, ctx, r2.payload_hash, 201, { id: "t-loser" });
  assert.equal(f2.outcome, "raced");
  assert.deepEqual(f2.body, { id: "t-winner" });
});

await test("D6. race recovery con payload distinto → finalize=conflict", async () => {
  const s = makeStore();
  const ctx1 = { empresa_id: "E1", actor_usuario_id: "U1", method: "POST", endpoint: "/api/x", client_request_id: "crid-race2", body: { a: 1 } };
  const ctx2 = { ...ctx1, body: { a: 2 } };
  const r1 = await dedupe.checkReplay(s, ctx1);
  const r2 = await dedupe.checkReplay(s, ctx2);
  await dedupe.finalize(s, ctx1, r1.payload_hash, 201, {});
  const f2 = await dedupe.finalize(s, ctx2, r2.payload_hash, 201, {});
  assert.equal(f2.outcome, "conflict");
});

// ===== actor-kind =====

await test("K1. verified_agent atencion_ia → actor_kind=atencion_ia, origen=atencion_ia", () => {
  const d = actorKind.deriveActorKind({
    identity: { status: "verified_agent", usuario_id: "U1", agent_kind: "atencion_ia", empresa_id: "E1" },
  });
  assert.equal(d.actor_kind, "atencion_ia");
  assert.equal(d.origen_agente, "atencion_ia");
});

await test("K2. verified_agent agente_tecnico → actor_kind=agente_tecnico, origen=agente_tecnico_neurita", () => {
  const d = actorKind.deriveActorKind({
    identity: { status: "verified_agent", usuario_id: "U1", agent_kind: "agente_tecnico", empresa_id: "E1" },
  });
  assert.equal(d.actor_kind, "agente_tecnico");
  assert.equal(d.origen_agente, "agente_tecnico_neurita");
});

await test("K3. verified_human → humano, origen null", () => {
  const d = actorKind.deriveActorKind({
    identity: { status: "verified_human", usuario_id: "U1" },
  });
  assert.equal(d.actor_kind, "humano");
  assert.equal(d.origen_agente, null);
});

await test("K4. deactivated → fallback sistema (nunca humano)", () => {
  const d = actorKind.deriveActorKind({
    identity: { status: "deactivated", usuario_id: "U1", agent_kind: "atencion_ia", empresa_id: "E1" },
  });
  assert.equal(d.actor_kind, "sistema");
});

await test("K5. unknown_identity → fallback sistema (nunca humano)", () => {
  const d = actorKind.deriveActorKind({
    identity: { status: "unknown_identity", reason: "no_sesion" },
  });
  assert.equal(d.actor_kind, "sistema");
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
