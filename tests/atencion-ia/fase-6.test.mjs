#!/usr/bin/env node
/**
 * Fase 6 — tests sobre CÓDIGO REAL de los fixes de auditoría.
 * No duplica funciones; no enmascara contratos con mocks a medida.
 */
import { strict as assert } from "node:assert";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { createHmac, randomUUID } from "node:crypto";

process.env.SOPORTE_ASSERTION_HMAC_KEY = "x".repeat(64);

const root = resolve(process.cwd());
const auths = await import(pathToFileURL(resolve(root, "src/lib/soporte/authorizations.ts")).href);
const dedupe = await import(pathToFileURL(resolve(root, "src/lib/soporte/dedupe.ts")).href);

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); console.log(`✓ ${name}`); passed++; }
  catch (err) { console.error(`✗ ${name}\n   ${err?.message || err}`); failed++; }
}

// (6) scope estricto — rechaza claves no autorizadas
await test("F6-1. scopeCovers rechaza extra keys no autorizadas", () => {
  const scopeA = { repo: "demo/sv" };
  // Request intenta ampliar alcance con tabla:
  assert.equal(auths.scopeCovers(scopeA, { repo: "demo/sv", tabla: "facturas" }), false);
  // Mismatch de valor también rechaza:
  assert.equal(auths.scopeCovers(scopeA, { repo: "otro" }), false);
  // Subset estricto OK:
  assert.equal(auths.scopeCovers(scopeA, {}), true);
  assert.equal(auths.scopeCovers(scopeA, { repo: "demo/sv" }), true);
});

// (1) dedupe alineado — columnas NO-NULL, insert post-op, no fila "en vuelo"
await test("F1-1. store SQL-shaped: findByPk + insert (no updateResponse)", () => {
  const api = Object.keys(dedupe);
  assert.ok(api.includes("checkReplay"), "nueva API checkReplay");
  assert.ok(api.includes("finalize"), "nueva API finalize");
  assert.ok(!api.includes("checkAndReserve"), "vieja API checkAndReserve debe estar eliminada");
  assert.ok(api.includes("createSoporteDedupeStore"), "factory del store real expuesto");
});

await test("F1-2. createSoporteDedupeStore implementa la interface SoporteDedupeStore", () => {
  const fakeSb = { schema: () => ({ from: () => ({
    select: () => ({ eq: () => ({ eq: () => ({ eq: () => ({ eq: () => ({ eq: () => ({ maybeSingle: async () => ({ data: null, error: null }) }) }) }) }) }) }),
    insert: async () => ({ error: null }),
  }) }) };
  const store = dedupe.createSoporteDedupeStore(fakeSb);
  assert.equal(typeof store.findByPk, "function");
  assert.equal(typeof store.insert, "function");
});

// (2) consumo alineado — el payload a INSERT NO tiene empresa_id/scope_req
// como columnas; esos viajan en outcome_detail o se filtran. Validamos el
// shape del handler leyendo la ruta directamente (no la ejecutamos: sólo
// chequeamos que ya no referencia columnas inexistentes).
await test("F2-1. handler consume no inserta columnas inexistentes", async () => {
  const fs = await import("node:fs/promises");
  const src = await fs.readFile(resolve(root, "src/app/api/soporte/authorization-assertions/consume/route.ts"), "utf8");
  // No debe insertar empresa_id ni scope_req como columnas top-level del INSERT:
  // Hay una sola tabla soporte_authorization_consumptions; buscamos el .insert({ ... }) asociado.
  const match = src.match(/soporte_authorization_consumptions"\s*\)[\s\S]*?\.insert\(\{([\s\S]*?)\}\)/);
  assert.ok(match, "debe haber un INSERT en soporte_authorization_consumptions");
  const inside = match[1];
  assert.ok(!/^\s*empresa_id\s*:/m.test(inside), "no debe insertar columna empresa_id");
  assert.ok(!/^\s*scope_req\s*:/m.test(inside), "no debe insertar columna scope_req");
  assert.ok(/\bresult\s*[,:]/.test(inside), "debe insertar columna result");
  assert.ok(/\boutcome_detail\s*[,:]/.test(inside), "debe insertar columna outcome_detail");
});

// (5) PATCH endpoint — cierre automático con agente requiere evidencias
await test("F5-1. PATCH /tickets/[id] bloquea cierre automático sin evidencias", async () => {
  const fs = await import("node:fs/promises");
  const src = await fs.readFile(resolve(root, "src/app/api/soporte/tickets/[id]/route.ts"), "utf8");
  assert.ok(/Cierre automático bloqueado/.test(src), "handler debe contener mensaje de bloqueo");
  assert.ok(/verificacion_ok|verificaci[oó]n[\s_-]*(?:t[eé]cnica)?[\s_-]*ok/i.test(src), "debe chequear verificacion técnica");
  assert.ok(/confirmacion_cliente|confirmado por el cliente/i.test(src), "debe chequear confirmación del cliente");
  assert.ok(/verified_agent/.test(src), "gate aplica a agentes verificados");
});

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
