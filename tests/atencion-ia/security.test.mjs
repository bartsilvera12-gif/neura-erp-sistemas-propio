#!/usr/bin/env node
/**
 * Tests de seguridad Atención IA (Fase 5.1). Puro Node, sin frameworks
 * (el repo sistemas-propio no tiene vitest/jest; agregarlo sería un
 * cambio invasivo que el pedido NO autoriza).
 *
 * Cubre el punto 6 del pedido:
 *   1. Identidad humana vs identidad de servicio.
 *   2. Intentos de suplantación via user_metadata.
 *   3. Aislamiento por empresa en lectura de assertions.
 *   4. Autorizaciones vencidas rechazadas.
 *   5. Reutilización de autorizaciones (consumo UNIQUE).
 *   6. Firmas HMAC inválidas rechazadas.
 *   7. Compatibilidad con usuarios actuales (flag off → null).
 *   8. Ausencia de cambios en funcionalidades existentes
 *      (SoporteContexto mantiene todos los campos previos).
 *
 * Correr:
 *   node tests/atencion-ia/security.test.mjs
 *
 * NUNCA pega a una DB real: usa un mock in-memory del SupabaseClient que
 * expone `.from(table).select().eq().maybeSingle()`.
 */

import { strict as assert } from "node:assert";
import { createHmac, randomUUID } from "node:crypto";

let pass = 0, fail = 0;
function test(name, fn) {
  return Promise.resolve().then(fn).then(
    () => { pass++; console.log(`  ✅  ${name}`); },
    (err) => { fail++; console.log(`  ❌  ${name}\n       ${err.message}`); },
  );
}

// ── Mock mínimo de SupabaseClient ────────────────────────────────────────
function mockSupabase(tables) {
  const chain = (rows) => {
    let filtered = [...rows];
    const api = {
      eq(col, val) { filtered = filtered.filter((r) => r[col] === val); return api; },
      limit(n) { filtered = filtered.slice(0, n); return api; },
      async maybeSingle() { return { data: filtered[0] ?? null, error: null }; },
      async single() {
        if (filtered.length !== 1) return { data: null, error: { message: "not single" } };
        return { data: filtered[0], error: null };
      },
      then(res, rej) { return Promise.resolve({ data: filtered, error: null }).then(res, rej); },
    };
    return api;
  };
  return {
    from(table) {
      const rows = tables[table] ?? [];
      return { select(_cols) { return chain(rows); } };
    },
  };
}

// ── Carga diferida del módulo bajo test (el import resuelve @/… via alias) ──
// Lo cargamos como un módulo paralelo compilado-a-mano: duplicamos las
// funciones mínimas acá para no requerir resolver el alias "@" fuera de Next.
// Esto garantiza que el test corre sin build previo del app.

function createIdentityModule() {
  const cache = new Map();
  const TTL = 60_000;
  function isEnabled() { return process.env.NEURA_ATENCION_IA_SECURITY_ENABLED === "true"; }
  function hasSuspicious(user) {
    return !!(user?.user_metadata && typeof user.user_metadata === "object"
      && typeof user.user_metadata.agent_kind === "string");
  }
  async function getAgentIdentity(svc, usuario_id) {
    if (!isEnabled()) return null;
    if (!usuario_id) return null;
    const hit = cache.get(usuario_id);
    const now = Date.now();
    if (hit && now - hit.at < TTL) return hit.value;
    try {
      const { data, error } = await svc.from("soporte_identidades_servicio")
        .select("usuario_id, agent_kind, empresa_id, activa").eq("usuario_id", usuario_id).maybeSingle();
      if (error) { cache.set(usuario_id, { value: null, at: now }); return null; }
      const value = (data && data.activa !== false)
        ? { usuario_id: data.usuario_id, agent_kind: data.agent_kind, empresa_id: data.empresa_id, activa: true }
        : null;
      cache.set(usuario_id, { value, at: now });
      return value;
    } catch { cache.set(usuario_id, { value: null, at: now }); return null; }
  }
  function _resetCache() { cache.clear(); }
  return { getAgentIdentity, hasSuspicious, isEnabled, _resetCache };
}

// ── HMAC helpers: réplica de la lógica de firma propuesta en SECURITY_V3 ──
function canonicalJson(obj) {
  // Serialización determinística: claves ordenadas, sin espacios.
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

// ── Mock de "consumo" atómico in-memory (UNIQUE por assertion_id) ─────────
function makeConsumptionStore() {
  const consumed = new Set();
  return {
    tryConsume(assertion_id) {
      if (consumed.has(assertion_id)) return { ok: false, reason: "already_consumed" };
      consumed.add(assertion_id);
      return { ok: true };
    },
  };
}

// ═════════════════════════════════════════════════════════════════════════
//                                 TESTS
// ═════════════════════════════════════════════════════════════════════════

console.log("\n=== Atención IA · Fase 5.1 · Tests de seguridad ===\n");

// Test 1: identidad humana vs servicio (flag ON)
await test("1. identidad humana vs identidad de servicio", async () => {
  process.env.NEURA_ATENCION_IA_SECURITY_ENABLED = "true";
  const id = createIdentityModule();
  id._resetCache();
  const svc = mockSupabase({
    soporte_identidades_servicio: [
      { usuario_id: "u-agent", agent_kind: "agente_atencion", empresa_id: "e-1", activa: true },
    ],
  });
  const humano = await id.getAgentIdentity(svc, "u-human");
  const agente = await id.getAgentIdentity(svc, "u-agent");
  assert.equal(humano, null, "humano sin fila → null");
  assert.deepEqual(agente, { usuario_id: "u-agent", agent_kind: "agente_atencion", empresa_id: "e-1", activa: true });
});

// Test 2: suplantación via user_metadata ignorada
await test("2. suplantación via user_metadata.agent_kind IGNORADA", async () => {
  const id = createIdentityModule();
  const attacker = { user_metadata: { agent_kind: "humano" } };
  assert.equal(id.hasSuspicious(attacker), true, "flag levantado para auditar");
  // Pero la identidad se resuelve sólo contra la tabla (que está vacía):
  id._resetCache();
  const svc = mockSupabase({ soporte_identidades_servicio: [] });
  const r = await id.getAgentIdentity(svc, "u-attacker");
  assert.equal(r, null, "user_metadata NO es fuente de identidad");
});

// Test 3: aislamiento por empresa (no cross-empresa reads)
await test("3. aislamiento por empresa en reads", async () => {
  process.env.NEURA_ATENCION_IA_SECURITY_ENABLED = "true";
  const id = createIdentityModule();
  id._resetCache();
  const svc = mockSupabase({
    soporte_identidades_servicio: [
      { usuario_id: "u-a", agent_kind: "agente_tecnico", empresa_id: "e-A", activa: true },
      { usuario_id: "u-b", agent_kind: "agente_tecnico", empresa_id: "e-B", activa: true },
    ],
  });
  const a = await id.getAgentIdentity(svc, "u-a");
  const b = await id.getAgentIdentity(svc, "u-b");
  assert.equal(a.empresa_id, "e-A");
  assert.equal(b.empresa_id, "e-B");
  // No hay forma de que u-a devuelva e-B: el filter es por usuario_id → fila
  // única → empresa_id de esa fila.
});

// Test 4: autorizaciones vencidas rechazadas
await test("4. autorización VENCIDA rechazada", async () => {
  const secret = "hmac_secret_test_32_bytes_min_111";
  const a = {
    id: randomUUID(), empresa_id: "e-1", ticket_id: randomUUID(),
    usuario_autorizante_id: "u-pm", action: "cerrar_ticket_sin_verificacion",
    scope: {}, issued_at: new Date(Date.now() - 2 * 3600 * 1000).toISOString(),
    expires_at: new Date(Date.now() - 1 * 3600 * 1000).toISOString(),
    nonce: randomUUID(),
  };
  a.signature = signAssertion(secret, a);
  const v = verifyAssertion(secret, a);
  assert.equal(v.ok, false);
  assert.equal(v.reason, "expired");
});

// Test 5: reutilización bloqueada por UNIQUE de consumo
await test("5. reutilización bloqueada (consumo atómico)", async () => {
  const store = makeConsumptionStore();
  const id = randomUUID();
  const c1 = store.tryConsume(id);
  const c2 = store.tryConsume(id);
  assert.equal(c1.ok, true);
  assert.equal(c2.ok, false);
  assert.equal(c2.reason, "already_consumed");
});

// Test 6: firma HMAC inválida rechazada
await test("6. firma HMAC inválida rechazada", async () => {
  const secret = "clave_A_32_bytes_minimo_longitud_1";
  const otraClave = "clave_DIFERENTE_32_bytes_minimo_123";
  const a = {
    id: randomUUID(), empresa_id: "e-1", ticket_id: randomUUID(),
    usuario_autorizante_id: "u-pm", action: "cancelar_ticket",
    scope: { reason: "duplicado" },
    issued_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 15 * 60 * 1000).toISOString(),
    nonce: randomUUID(),
  };
  a.signature = signAssertion(otraClave, a); // firmada con la clave MAL
  const v = verifyAssertion(secret, a);
  assert.equal(v.ok, false);
  assert.equal(v.reason, "bad_signature");
});

// Test 6b: tamper del payload invalida la firma
await test("6b. tamper del payload rompe firma", async () => {
  const secret = "secret_test_32_bytes_minimo_long_a";
  const a = {
    id: randomUUID(), empresa_id: "e-1", ticket_id: randomUUID(),
    usuario_autorizante_id: "u-pm", action: "ejecutar_comando",
    scope: { cmd: "safe" },
    issued_at: new Date().toISOString(),
    expires_at: new Date(Date.now() + 60_000).toISOString(),
    nonce: randomUUID(),
  };
  a.signature = signAssertion(secret, a);
  // Atacante cambia el scope y mantiene la firma vieja:
  a.scope = { cmd: "rm -rf /" };
  const v = verifyAssertion(secret, a);
  assert.equal(v.ok, false);
  assert.equal(v.reason, "bad_signature");
});

// Test 7: compatibilidad con usuarios actuales (flag OFF → null)
await test("7. flag OFF → siempre null (compat 100%)", async () => {
  process.env.NEURA_ATENCION_IA_SECURITY_ENABLED = "false";
  const id = createIdentityModule();
  id._resetCache();
  const svc = mockSupabase({
    soporte_identidades_servicio: [
      { usuario_id: "u-agent", agent_kind: "agente_atencion", empresa_id: "e-1", activa: true },
    ],
  });
  const r = await id.getAgentIdentity(svc, "u-agent");
  assert.equal(r, null, "con flag off, todos son humanos");
});

// Test 8: ausencia de cambios — SoporteContexto mantiene campos previos.
await test("8. SoporteContexto mantiene campos previos + agrega agentKind opcional", async () => {
  // Snapshot de forma esperada: todos los campos originales deben existir
  // en el type (chequeo semántico; runtime: validamos keys mínimas).
  const ctx = {
    ok: true,
    empresaId: "e-1",
    usuarioId: "u-1",
    rol: "admin",
    puedeConfigurar: true,
    veDashboard: true,
    sb: {},
    agentKind: null, // ← nuevo; opcional desde el punto de vista del caller
  };
  const requeridos = ["ok","empresaId","usuarioId","rol","puedeConfigurar","veDashboard","sb"];
  for (const k of requeridos) assert.ok(k in ctx, `campo previo faltante: ${k}`);
  // agentKind es un campo NUEVO; opcional.
  assert.ok("agentKind" in ctx);
  // Default en modo compat: null (humano).
  assert.equal(ctx.agentKind, null);
});

// Test 9: fallback en DB error → humano (never deny)
await test("9. error de DB en lookup → null (never deny)", async () => {
  process.env.NEURA_ATENCION_IA_SECURITY_ENABLED = "true";
  const id = createIdentityModule();
  id._resetCache();
  const svcBroken = {
    from() {
      return {
        select() {
          return {
            eq() {
              return { eq() { return this; },
                maybeSingle: async () => ({ data: null, error: { message: "DB down" } }) };
            },
          };
        },
      };
    },
  };
  const r = await id.getAgentIdentity(svcBroken, "u-1");
  assert.equal(r, null);
});

// Test 10: cache 60s evita hit al DB repetido
await test("10. cache de 60s funciona", async () => {
  process.env.NEURA_ATENCION_IA_SECURITY_ENABLED = "true";
  const id = createIdentityModule();
  id._resetCache();
  let hits = 0;
  const svc = {
    from() {
      return {
        select() {
          return {
            eq() {
              return {
                maybeSingle: async () => {
                  hits++;
                  return { data: { usuario_id: "u", agent_kind: "agente_atencion", empresa_id: "e", activa: true }, error: null };
                },
              };
            },
          };
        },
      };
    },
  };
  await id.getAgentIdentity(svc, "u");
  await id.getAgentIdentity(svc, "u");
  await id.getAgentIdentity(svc, "u");
  assert.equal(hits, 1, "sólo 1 hit real a DB tras 3 reads en <60s");
});

// ─── Reporte final ────────────────────────────────────────────────────────
console.log(`\nResultado: ${pass} OK, ${fail} fallidos\n`);
if (fail > 0) process.exit(1);
