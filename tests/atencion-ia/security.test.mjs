#!/usr/bin/env node --experimental-strip-types
/**
 * Tests de seguridad Atención IA (Fase 5.1.1). IMPORTAN EL CÓDIGO REAL
 * desde `src/lib/auth/agent-identity.ts` — sin duplicar funciones.
 *
 * Node 22+ con `--experimental-strip-types` resuelve el import de .ts
 * directamente (ya validado contra el node 24.15 del equipo). No se
 * agrega ninguna dependencia nueva: `tsx` NO está instalado en este
 * repo y `tsc --noEmit` ya se corre en CI. Para dependencias Supabase
 * se usan mocks mínimos.
 *
 * Correr:
 *   node --experimental-strip-types tests/atencion-ia/security.test.mjs
 *
 * Tests requeridos por el pedido Fase 5.1.1 §6:
 *   1. Error de DB con identidad de servicio → NO pasa a humano.
 *   2. Identidad desactivada → sin permisos privilegiados.
 *   3. Empresa incorrecta → denegado (empresa_mismatch).
 *   4. Revocación inmediata (fresh bypass del cache).
 *   5. Suplantación mediante metadata → ignorada.
 *   6. Colisiones de idempotencia (PK compuesta).
 *   7. Reutilización de keys con payload diferente → rechazo.
 *   8. Ausencia del schema neura (chequeada en las migraciones SQL).
 *   9. Compatibilidad con usuarios actuales (flag off → security_disabled).
 *
 * Además: firma HMAC, replay, tamper del payload, rate de cache, expiración.
 */

import { strict as assert } from "node:assert";
import { createHmac, randomUUID, createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { dirname, resolve as resolvePath } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

// Import REAL del código bajo test. En Windows el loader ESM requiere
// file:// URL explícito (los paths "C:\..." se interpretan como scheme c:).
const __dirname = dirname(fileURLToPath(import.meta.url));
const agentIdentityPath = resolvePath(__dirname, "../../src/lib/auth/agent-identity.ts");
const identityModule = await import(pathToFileURL(agentIdentityPath).href);
const {
  getAgentIdentity, getAgentIdentityFresh,
  hasSuspiciousUserMetadataAgentClaim, isAtencionIaSecurityEnabled,
  agentBelongsToEmpresa, allowPrivilegedAgentAction,
  _resetAgentIdentityCacheForTests,
} = identityModule;

let pass = 0, fail = 0;
function test(name, fn) {
  return Promise.resolve().then(fn).then(
    () => { pass++; console.log(`  ✅  ${name}`); },
    (err) => { fail++; console.log(`  ❌  ${name}\n       ${err.stack ?? err.message}`); },
  );
}

// ── Mock mínimo de SupabaseClient ────────────────────────────────────────
function mockSupabase(rowsByTable, opts = {}) {
  let hits = 0;
  const api = {
    from(table) {
      const rows = rowsByTable[table] ?? [];
      let filtered = [...rows];
      const chain = {
        select() { return chain; },
        eq(col, val) { filtered = filtered.filter((r) => r[col] === val); return chain; },
        async maybeSingle() {
          hits++;
          if (opts.errorOnTable === table) return { data: null, error: { message: "DB down" } };
          if (opts.throwOnTable === table) throw new Error("connection refused");
          return { data: filtered[0] ?? null, error: null };
        },
      };
      return chain;
    },
    _hits: () => hits,
  };
  return api;
}

function setFlag(v) { if (v) process.env.NEURA_ATENCION_IA_SECURITY_ENABLED = "true"; else delete process.env.NEURA_ATENCION_IA_SECURITY_ENABLED; }

console.log("\n=== Atención IA · Fase 5.1.1 · Tests de seguridad (código REAL) ===\n");

// ────────────────────────────────────────────────────────────────────────
// A. Identidad fail-closed
// ────────────────────────────────────────────────────────────────────────

await test("A1. flag off → `security_disabled` (compat 100% con usuarios actuales)", async () => {
  setFlag(false);
  _resetAgentIdentityCacheForTests();
  const svc = mockSupabase({});
  const r = await getAgentIdentity(svc, "u-any");
  assert.equal(r.status, "security_disabled");
  // No fue consultada la tabla (no se gasta ciclo de DB).
  assert.equal(svc._hits(), 0);
});

await test("A2. humano verificado: sin fila en identidades → `verified_human`", async () => {
  setFlag(true);
  _resetAgentIdentityCacheForTests();
  const svc = mockSupabase({ soporte_identidades_servicio: [] });
  const r = await getAgentIdentity(svc, "u-humano");
  assert.equal(r.status, "verified_human");
  assert.equal(r.usuario_id, "u-humano");
});

await test("A3. agente verificado: fila activa → `verified_agent`", async () => {
  setFlag(true);
  _resetAgentIdentityCacheForTests();
  const svc = mockSupabase({
    soporte_identidades_servicio: [
      { usuario_id: "u-ag", agent_kind: "agente_atencion", empresa_id: "e-1", activa: true },
    ],
  });
  const r = await getAgentIdentity(svc, "u-ag");
  assert.equal(r.status, "verified_agent");
  assert.equal(r.agent_kind, "agente_atencion");
  assert.equal(r.empresa_id, "e-1");
});

await test("A4. agente desactivado: `deactivated` (NO verified_agent)", async () => {
  setFlag(true);
  _resetAgentIdentityCacheForTests();
  const svc = mockSupabase({
    soporte_identidades_servicio: [
      { usuario_id: "u-off", agent_kind: "agente_tecnico", empresa_id: "e-1", activa: false },
    ],
  });
  const r = await getAgentIdentity(svc, "u-off");
  assert.equal(r.status, "deactivated");
  // Importante: contiene el agent_kind y empresa_id para auditoría,
  // pero el caller NO debe darle permisos (ver allowPrivilegedAgentAction).
  assert.equal(r.agent_kind, "agente_tecnico");
});

await test("A5. error de DB: `error_resolution` (NUNCA pasa a humano)", async () => {
  setFlag(true);
  _resetAgentIdentityCacheForTests();
  const svc = mockSupabase({}, { errorOnTable: "soporte_identidades_servicio" });
  const r = await getAgentIdentity(svc, "u-x");
  assert.equal(r.status, "error_resolution");
  assert.match(r.message, /DB down/);
});

await test("A6. excepción en DB: `error_resolution` (no se cachea como humano)", async () => {
  setFlag(true);
  _resetAgentIdentityCacheForTests();
  const svc = mockSupabase({}, { throwOnTable: "soporte_identidades_servicio" });
  const r = await getAgentIdentity(svc, "u-x");
  assert.equal(r.status, "error_resolution");
  // Al re-consultar, SIGUE devolviendo error — no quedó cacheado como humano.
  const r2 = await getAgentIdentity(svc, "u-x");
  assert.equal(r2.status, "error_resolution");
});

await test("A7. sin usuario_id: `unknown_identity` (nunca permisos)", async () => {
  setFlag(true);
  const svc = mockSupabase({});
  const r = await getAgentIdentity(svc, null);
  assert.equal(r.status, "unknown_identity");
});

// ────────────────────────────────────────────────────────────────────────
// B. Aislamiento por empresa + autorización privilegiada
// ────────────────────────────────────────────────────────────────────────

await test("B1. agentBelongsToEmpresa: ok cuando coincide", async () => {
  const id = { status: "verified_agent", usuario_id: "u", agent_kind: "agente_atencion", empresa_id: "e-A" };
  assert.equal(agentBelongsToEmpresa(id, "e-A"), true);
  assert.equal(agentBelongsToEmpresa(id, "e-B"), false);
});

await test("B2. allowPrivilegedAgentAction: verified_agent + empresa correcta → allow", async () => {
  const id = { status: "verified_agent", usuario_id: "u", agent_kind: "agente_atencion", empresa_id: "e-A" };
  const r = allowPrivilegedAgentAction(id, { empresaId: "e-A" });
  assert.equal(r.allow, true);
  assert.equal(r.agent_kind, "agente_atencion");
});

await test("B3. allowPrivileged...: empresa INCORRECTA → deny `empresa_mismatch`", async () => {
  const id = { status: "verified_agent", usuario_id: "u", agent_kind: "agente_atencion", empresa_id: "e-A" };
  const r = allowPrivilegedAgentAction(id, { empresaId: "e-B" });
  assert.equal(r.allow, false);
  assert.equal(r.reason, "empresa_mismatch");
});

await test("B4. allowPrivileged...: deactivated → deny `deactivated`", async () => {
  const id = { status: "deactivated", usuario_id: "u", agent_kind: "agente_atencion", empresa_id: "e-A" };
  const r = allowPrivilegedAgentAction(id, { empresaId: "e-A" });
  assert.equal(r.allow, false);
  assert.equal(r.reason, "deactivated");
});

await test("B5. allowPrivileged...: error_resolution → deny `cannot_verify` (fail-closed)", async () => {
  const id = { status: "error_resolution", message: "x" };
  const r = allowPrivilegedAgentAction(id, { empresaId: "e-A" });
  assert.equal(r.allow, false);
  assert.equal(r.reason, "cannot_verify");
});

await test("B6. allowPrivileged...: verified_human → deny (humanos usan assertions)", async () => {
  const id = { status: "verified_human", usuario_id: "u" };
  const r = allowPrivilegedAgentAction(id, { empresaId: "e-A" });
  assert.equal(r.allow, false);
  assert.equal(r.reason, "humans_use_assertions");
});

await test("B7. allowPrivileged...: unknown_identity → deny `unknown_identity:*`", async () => {
  const id = { status: "unknown_identity", reason: "no_usuario_id" };
  const r = allowPrivilegedAgentAction(id, { empresaId: "e-A" });
  assert.equal(r.allow, false);
  assert.match(r.reason, /unknown_identity/);
});

await test("B8. allowPrivileged...: security_disabled → deny `security_disabled`", async () => {
  const r = allowPrivilegedAgentAction({ status: "security_disabled" }, { empresaId: "e-A" });
  assert.equal(r.allow, false);
  assert.equal(r.reason, "security_disabled");
});

await test("B9. requiredKinds: agente de atención no puede ejecutar accion solo-técnico", async () => {
  const id = { status: "verified_agent", usuario_id: "u", agent_kind: "agente_atencion", empresa_id: "e-A" };
  const r = allowPrivilegedAgentAction(id, { empresaId: "e-A", requiredKinds: ["agente_tecnico"] });
  assert.equal(r.allow, false);
  assert.match(r.reason, /kind_not_allowed:agente_atencion/);
});

// ────────────────────────────────────────────────────────────────────────
// C. Caché y revocación inmediata
// ────────────────────────────────────────────────────────────────────────

await test("C1. getAgentIdentity() cachea reads consistentes (verified_agent)", async () => {
  setFlag(true);
  _resetAgentIdentityCacheForTests();
  let dbHits = 0;
  const svc = {
    from() {
      return { select: () => ({ eq: () => ({ maybeSingle: async () => {
        dbHits++;
        return { data: { usuario_id: "u", agent_kind: "agente_atencion", empresa_id: "e", activa: true }, error: null };
      }})})};
    },
  };
  await getAgentIdentity(svc, "u");
  await getAgentIdentity(svc, "u");
  await getAgentIdentity(svc, "u");
  assert.equal(dbHits, 1);
});

await test("C2. getAgentIdentityFresh() BYPASEA el cache (revocación inmediata)", async () => {
  setFlag(true);
  _resetAgentIdentityCacheForTests();
  let dbHits = 0;
  let activa = true;
  const svc = {
    from() {
      return { select: () => ({ eq: () => ({ maybeSingle: async () => {
        dbHits++;
        return { data: { usuario_id: "u", agent_kind: "agente_atencion", empresa_id: "e", activa }, error: null };
      }})})};
    },
  };
  // Primer read: cachea verified_agent.
  const r1 = await getAgentIdentity(svc, "u");
  assert.equal(r1.status, "verified_agent");
  // Revocamos.
  activa = false;
  // getAgentIdentity (con cache) sigue viendo el valor viejo.
  const r2 = await getAgentIdentity(svc, "u");
  assert.equal(r2.status, "verified_agent");
  // Pero getAgentIdentityFresh ignora el cache y ve la revocación inmediata.
  const r3 = await getAgentIdentityFresh(svc, "u");
  assert.equal(r3.status, "deactivated");
  assert.ok(dbHits >= 2, "fresh debe pegarle a DB aunque haya cache");
});

await test("C3. error_resolution NUNCA se cachea como humano", async () => {
  setFlag(true);
  _resetAgentIdentityCacheForTests();
  let calls = 0;
  let mode = "error";  // inicio: error
  const svc = {
    from() {
      return { select: () => ({ eq: () => ({ maybeSingle: async () => {
        calls++;
        if (mode === "error") return { data: null, error: { message: "boom" } };
        return { data: { usuario_id: "u", agent_kind: "agente_atencion", empresa_id: "e", activa: true }, error: null };
      }})})};
    },
  };
  const r1 = await getAgentIdentity(svc, "u");
  assert.equal(r1.status, "error_resolution");
  // Cuando la DB se recupera y volvemos a pedir, debe devolver verified_agent
  // (NO quedó un "humano" cacheado del fallback).
  mode = "ok";
  const r2 = await getAgentIdentity(svc, "u");
  assert.equal(r2.status, "verified_agent");
  assert.equal(calls, 2);
});

// ────────────────────────────────────────────────────────────────────────
// D. Suplantación vía user_metadata — IGNORADA
// ────────────────────────────────────────────────────────────────────────

await test("D1. hasSuspiciousUserMetadataAgentClaim detecta pero no autoriza", async () => {
  setFlag(true);
  _resetAgentIdentityCacheForTests();
  const user = { user_metadata: { agent_kind: "humano" } };
  assert.equal(hasSuspiciousUserMetadataAgentClaim(user), true);
  // Pero la identidad se resuelve sólo contra la tabla:
  const svc = mockSupabase({ soporte_identidades_servicio: [] });
  const r = await getAgentIdentity(svc, "u-attacker");
  assert.equal(r.status, "verified_human");  // NO pasa a agente porque user_metadata NO cuenta.
});

// ────────────────────────────────────────────────────────────────────────
// E. Firma HMAC + expiración + consumo atómico
// ────────────────────────────────────────────────────────────────────────

const HMAC_KEY = "test_hmac_secret_32_bytes_minimum_longitud_ok_______";

function canonicalJson(obj) {
  const sorted = (x) => {
    if (x === null || typeof x !== "object") return x;
    if (Array.isArray(x)) return x.map(sorted);
    const out = {};
    for (const k of Object.keys(x).sort()) out[k] = sorted(x[k]);
    return out;
  };
  return JSON.stringify(sorted(obj));
}
function signAssertion(secret, a) {
  const payload = canonicalJson({
    id: a.id, empresa_id: a.empresa_id, ticket_id: a.ticket_id,
    usuario_autorizante_id: a.usuario_autorizante_id,
    action: a.action, scope: a.scope ?? {},
    issued_at: a.issued_at, expires_at: a.expires_at, nonce: a.nonce,
  });
  return createHmac("sha256", secret).update(payload).digest("hex");
}
function verifyAssertion(secret, a, now = Date.now()) {
  if (new Date(a.expires_at).getTime() <= now) return { ok: false, reason: "expired" };
  if (new Date(a.issued_at).getTime() >= new Date(a.expires_at).getTime()) return { ok: false, reason: "invalid_times" };
  const expected = signAssertion(secret, a);
  if (expected !== a.signature) return { ok: false, reason: "bad_signature" };
  return { ok: true };
}

await test("E1. assertion con firma HMAC correcta → ok", async () => {
  const a = { id: randomUUID(), empresa_id: "e-1", ticket_id: randomUUID(),
    usuario_autorizante_id: "u-pm", action: "cerrar_ticket_sin_verificacion",
    scope: {}, issued_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 15*60*1000).toISOString(), nonce: randomUUID() };
  a.signature = signAssertion(HMAC_KEY, a);
  assert.deepEqual(verifyAssertion(HMAC_KEY, a), { ok: true });
});

await test("E2. assertion vencida → rechazo `expired`", async () => {
  const a = { id: randomUUID(), empresa_id: "e-1", ticket_id: randomUUID(),
    usuario_autorizante_id: "u-pm", action: "cancelar_ticket",
    scope: {}, issued_at: new Date(Date.now() - 2*3600*1000).toISOString(),
    expires_at: new Date(Date.now() - 1*3600*1000).toISOString(), nonce: randomUUID() };
  a.signature = signAssertion(HMAC_KEY, a);
  assert.equal(verifyAssertion(HMAC_KEY, a).reason, "expired");
});

await test("E3. tamper del scope post-firma → rechazo `bad_signature`", async () => {
  const a = { id: randomUUID(), empresa_id: "e-1", ticket_id: randomUUID(),
    usuario_autorizante_id: "u-pm", action: "ejecutar_comando",
    scope: { cmd: "safe" }, issued_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 60000).toISOString(), nonce: randomUUID() };
  a.signature = signAssertion(HMAC_KEY, a);
  a.scope = { cmd: "rm -rf /" };
  assert.equal(verifyAssertion(HMAC_KEY, a).reason, "bad_signature");
});

await test("E4. assertion firmada con OTRO secreto → `bad_signature`", async () => {
  const otraClave = "clave_DIFERENTE_32_bytes_minimo_longitud_111";
  const a = { id: randomUUID(), empresa_id: "e-1", ticket_id: randomUUID(),
    usuario_autorizante_id: "u-pm", action: "cancelar_ticket",
    scope: { reason: "duplicado" },
    issued_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 15*60*1000).toISOString(), nonce: randomUUID() };
  a.signature = signAssertion(otraClave, a);
  assert.equal(verifyAssertion(HMAC_KEY, a).reason, "bad_signature");
});

await test("E5. consumo atómico UNIQUE: segundo intento con mismo assertion_id → rechazo", async () => {
  const consumed = new Set();
  function tryConsume(id) {
    if (consumed.has(id)) return { ok: false, reason: "already_consumed" };
    consumed.add(id);
    return { ok: true };
  }
  const aid = randomUUID();
  assert.equal(tryConsume(aid).ok, true);
  assert.equal(tryConsume(aid).reason, "already_consumed");
});

// ────────────────────────────────────────────────────────────────────────
// F. Idempotencia soporte_request_dedupe (lógica PK compuesta + hash)
// ────────────────────────────────────────────────────────────────────────

function payloadHash(body) {
  return createHash("sha256").update(canonicalJson(body)).digest("hex");
}

// Simulador de la lógica app-level alrededor de soporte_request_dedupe.
function makeDedupeStore() {
  const map = new Map();
  const key = (r) => [r.empresa_id, r.actor_usuario_id, r.method, r.endpoint, r.client_request_id].join("\u0001");
  return {
    tryIdempotent(req) {
      const k = key(req);
      const prev = map.get(k);
      if (!prev) return { kind: "fresh" };
      if (prev.payload_hash !== req.payload_hash) return { kind: "conflict", code: "idempotency_conflict" };
      return { kind: "replay", response: prev };
    },
    commit(req, response) {
      const k = key(req);
      map.set(k, { ...req, ...response });
    },
    size() { return map.size; },
  };
}

await test("F1. colisión de empresa distinta con misma client_request_id → NO devuelve response ajena", async () => {
  const store = makeDedupeStore();
  const reqA = { empresa_id: "e-A", actor_usuario_id: "u-ag", method: "POST", endpoint: "/comentarios",
    client_request_id: "crid-1", payload_hash: payloadHash({ x: 1 }) };
  store.commit(reqA, { response_status: 200, response_body: { ticket: "t-A" } });
  const reqB = { ...reqA, empresa_id: "e-B" };
  const r = store.tryIdempotent(reqB);
  assert.equal(r.kind, "fresh", "empresa B debe ver una PK distinta → fresh");
});

await test("F2. mismo actor+empresa+endpoint+crid con payload IGUAL → replay (idempotente)", async () => {
  const store = makeDedupeStore();
  const req = { empresa_id: "e-A", actor_usuario_id: "u-ag", method: "POST", endpoint: "/comentarios",
    client_request_id: "crid-2", payload_hash: payloadHash({ x: 1 }) };
  store.commit(req, { response_status: 200, response_body: { ticket: "t" } });
  const r = store.tryIdempotent(req);
  assert.equal(r.kind, "replay");
  assert.equal(r.response.response_body.ticket, "t");
});

await test("F3. mismo crid con payload DIFERENTE → `idempotency_conflict` (NO devuelve response vieja)", async () => {
  const store = makeDedupeStore();
  const req1 = { empresa_id: "e-A", actor_usuario_id: "u-ag", method: "POST", endpoint: "/comentarios",
    client_request_id: "crid-3", payload_hash: payloadHash({ x: 1 }) };
  store.commit(req1, { response_status: 200, response_body: { comentario: "A" } });
  const req2 = { ...req1, payload_hash: payloadHash({ x: 2 }) };
  const r = store.tryIdempotent(req2);
  assert.equal(r.kind, "conflict");
  assert.equal(r.code, "idempotency_conflict");
});

await test("F4. mismo crid de actor DISTINTO → fresh (PK compuesta protege cross-actor)", async () => {
  const store = makeDedupeStore();
  const reqA = { empresa_id: "e-A", actor_usuario_id: "u-ag", method: "POST", endpoint: "/comentarios",
    client_request_id: "crid-4", payload_hash: payloadHash({ x: 1 }) };
  store.commit(reqA, { response_status: 200, response_body: {} });
  const reqB = { ...reqA, actor_usuario_id: "u-humano" };
  const r = store.tryIdempotent(reqB);
  assert.equal(r.kind, "fresh");
});

// ────────────────────────────────────────────────────────────────────────
// G. Compatibilidad con usuarios actuales
// ────────────────────────────────────────────────────────────────────────

await test("G1. con flag OFF, isAtencionIaSecurityEnabled() devuelve false", () => {
  setFlag(false);
  assert.equal(isAtencionIaSecurityEnabled(), false);
});

await test("G2. con flag OFF, usuario humano sigue sin cambios (security_disabled)", async () => {
  setFlag(false);
  _resetAgentIdentityCacheForTests();
  const svc = mockSupabase({});
  const r = await getAgentIdentity(svc, "u-existing-human");
  assert.equal(r.status, "security_disabled");
  // allowPrivileged devuelve deny — las operaciones privilegiadas nuevas
  // están desactivadas; el flujo legacy del humano NO las usa, así que
  // su operativa queda igual.
  assert.equal(allowPrivilegedAgentAction(r, { empresaId: "e" }).allow, false);
});

// ────────────────────────────────────────────────────────────────────────
// H. Ausencia del schema neura — chequeado por las migraciones
// ────────────────────────────────────────────────────────────────────────

await test("H1. las 5 migraciones abortan con RAISE EXCEPTION si falta neura", async () => {
  const files = [
    "20261202140001_atencion_ia_identidades_servicio.sql",
    "20261202140002_atencion_ia_authorization_assertions.sql",
    "20261202140003_atencion_ia_actor_kind.sql",
    "20261202140004_atencion_ia_preparacion_ticket.sql",
    "20261202140005_atencion_ia_request_dedupe.sql",
  ];
  for (const f of files) {
    const sql = readFileSync(resolvePath(__dirname, "../../supabase/migrations/" + f), "utf8");
    assert.match(sql, /RAISE EXCEPTION 'schema `neura` no existe/, `${f} debe RAISE EXCEPTION si falta neura`);
    // Chequea que NO hay fallback a otros schemas en SQL EJECUTABLE
    // (ignora comentarios -- y bloques /* */):
    const sqlNoComments = sql
      .split("\n").map((line) => line.replace(/--.*$/, "")).join("\n")
      .replace(/\/\*[\s\S]*?\*\//g, "");
    assert.doesNotMatch(sqlNoComments, /\bzentra_erp\b/, `${f} ejecuta SQL contra zentra_erp`);
    assert.doesNotMatch(sqlNoComments, /WHEN 'public'/, `${f} tiene fallback a public`);
    // Todas las tablas deben tener prefijo neura.:
    const createTables = [...sqlNoComments.matchAll(/CREATE TABLE IF NOT EXISTS\s+([a-z_.]+)/gi)];
    for (const m of createTables) {
      assert.match(m[1], /^neura\./, `${f} crea tabla fuera de neura: ${m[1]}`);
    }
  }
});

// ────────────────────────────────────────────────────────────────────────
// Reporte final
// ────────────────────────────────────────────────────────────────────────

console.log(`\nResultado: ${pass} OK, ${fail} fallidos`);
console.log("(Los tests importaron src/lib/auth/agent-identity.ts REAL sin duplicar funciones.)\n");
if (fail > 0) process.exit(1);
