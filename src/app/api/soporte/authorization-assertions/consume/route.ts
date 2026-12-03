/**
 * POST /api/soporte/authorization-assertions/consume
 *
 * Consumo atómico de una assertion (Fase 5.3 / I11). Verifica firma +
 * vigencia + empresa + ticket + action + scope e INSERTA en
 * `neura.soporte_authorization_consumptions` con `UNIQUE(assertion_id)`:
 *   - Primer intento → 200 `{ outcome: "consumed" }`
 *   - Segundo intento → 409 `{ outcome: "already_consumed" }`
 *
 * Body:
 *   { assertion: {...}, consumed_by, scope_req? }
 *
 * `consumed_by` se autoriza contra `auth.usuarioId` (agente verificado).
 */
import { NextResponse } from "next/server";
import { requireSoporteApiAgente } from "@/lib/soporte/soporte-auth";
import { falla, ok, sinPermiso } from "@/lib/soporte/servidor";
import { createServiceRoleClient } from "@/lib/supabase/service-admin";
import { verifyAssertion, scopeCovers, type AssertionRow } from "@/lib/soporte/authorizations";
import { registrarAuditoria } from "@/lib/soporte/authorizations-audit";

export async function POST(request: Request) {
  const auth = await requireSoporteApiAgente(request, ["atencion_ia", "agente_tecnico"]);
  if (!auth.ok) return sinPermiso(auth);

  let body: any;
  try { body = await request.json(); } catch { return falla("JSON inválido"); }

  const a: AssertionRow | undefined = body?.assertion;
  if (!a || typeof a !== "object") return falla("assertion requerida");
  const scope_req = body?.scope_req && typeof body.scope_req === "object" ? body.scope_req : {};

  // Verificación local (firma + vigencia + empresa + ticket + action).
  const res = verifyAssertion(a, {
    empresa_id: auth.empresaId,
    ticket_id: a.ticket_id,
    action: a.action,
  });
  if (!res.ok) return falla(`assertion inválida: ${res.reason}`, 403);

  // Scope: la assertion debe CUBRIR lo solicitado.
  if (!scopeCovers(a.scope, scope_req)) {
    return falla("scope de la assertion no cubre el scope requerido", 403);
  }

  const svc = createServiceRoleClient();
  // Confirmar que la assertion existe en DB (defensa contra firmas con secreto expuesto).
  const { data: row, error: selErr } = await (svc as any).schema("neura")
    .from("soporte_authorization_assertions")
    .select("id, empresa_id, signature, usuario_autorizante_id")
    .eq("id", a.id)
    .eq("empresa_id", auth.empresaId)
    .maybeSingle();
  if (selErr) return falla(`lookup falló: ${selErr.message}`);
  if (!row || row.signature !== a.signature) return falla("assertion no reconocida", 403);

  // INSERT atómico — PK(assertion_id) hace que el 2.º caiga como duplicado.
  // Columnas reales (migración 20261202140002):
  //   assertion_id PK, consumed_at (default now), consumed_by NOT NULL,
  //   result ('success'|'failure') NOT NULL, outcome_detail jsonb nullable.
  const result_value = typeof body?.result === "string" && (body.result === "success" || body.result === "failure")
    ? body.result : "success";
  const outcome_detail = {
    scope_req,
    agent_kind: auth.agentIdentity.status === "verified_agent" ? auth.agentIdentity.agent_kind : null,
    caller_detail: body?.outcome_detail ?? null,
  };
  const { error: cErr } = await (svc as any).schema("neura")
    .from("soporte_authorization_consumptions").insert({
      assertion_id: a.id,
      consumed_by: auth.usuarioId,
      result: result_value,
      outcome_detail,
    });

  if (cErr) {
    const msg = String(cErr.message || "");
    if (msg.toLowerCase().includes("duplicate") || msg.includes("23505")) {
      await registrarAuditoria(svc as any, {
        empresa_id: auth.empresaId, actor_usuario_id: auth.usuarioId,
        accion: "assertion_consumo_duplicado",
        detalle: { assertion_id: a.id, scope_req },
      });
      // Fase 6 / 8vo hallazgo del lab: el helper `ok()` IGNORA status custom.
      // Un `return ok(..., 409)` sale como 200. Para devolver el 409 real
      // (requerido por el contrato idempotencia), construimos la respuesta
      // directo con NextResponse.
      return NextResponse.json(
        { success: true, data: { outcome: "already_consumed" } },
        { status: 409 },
      );
    }
    return falla(`consume falló: ${msg}`);
  }

  await registrarAuditoria(svc as any, {
    empresa_id: auth.empresaId, actor_usuario_id: auth.usuarioId,
    accion: "assertion_consumida",
    detalle: { assertion_id: a.id, action: a.action, scope_req },
  });
  return ok({ outcome: "consumed" });
}
