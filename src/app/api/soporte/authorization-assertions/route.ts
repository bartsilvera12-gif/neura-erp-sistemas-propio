/**
 * POST /api/soporte/authorization-assertions
 *
 * Emisión de una authorization assertion (Fase 5.3 / I10). Sólo desde
 * sesiones HUMANAS verificadas con permiso para la acción pedida. El
 * usuario_autorizante_id es el `auth.usuarioId` del servidor — jamás se
 * acepta del body. La firma HMAC se genera server-side con el secreto
 * `SOPORTE_ASSERTION_HMAC_KEY`.
 *
 * Body:
 *   { ticket_id, action, scope?, expires_in_seconds? }
 *
 * Respuesta 201:
 *   { id, empresa_id, ticket_id, action, scope, issued_at, expires_at,
 *     nonce, signature }  — el cliente nunca lo re-firma.
 */
import { requireSoporteApiHumano } from "@/lib/soporte/soporte-auth";
import { falla, ok, sinPermiso } from "@/lib/soporte/servidor";
import { createServiceRoleClient } from "@/lib/supabase/service-admin";
import { ASSERTION_ACTIONS, buildSignedAssertion, type AssertionAction } from "@/lib/soporte/authorizations";
import { registrarAuditoria } from "@/lib/soporte/authorizations-audit";

export async function POST(request: Request) {
  const auth = await requireSoporteApiHumano(request);
  if (!auth.ok) return sinPermiso(auth);

  let body: any;
  try { body = await request.json(); } catch { return falla("JSON inválido"); }

  const ticket_id = typeof body?.ticket_id === "string" ? body.ticket_id : "";
  const action = typeof body?.action === "string" ? body.action as AssertionAction : "" as AssertionAction;
  const scope = body?.scope && typeof body.scope === "object" ? body.scope : {};
  const expires_in_seconds = typeof body?.expires_in_seconds === "number" ? body.expires_in_seconds : undefined;

  if (!ticket_id) return falla("ticket_id requerido");
  if (!ASSERTION_ACTIONS.includes(action)) return falla(`action inválida; permitidas: ${ASSERTION_ACTIONS.join(",")}`);

  // Validar permiso específico para la acción.
  // Por simplicidad: PM / configurador pueden emitir todas; QA/dev no emiten
  // `cambiar_variable_servidor` / `cambiar_estructura` sin flag de configuración.
  const sensibles: AssertionAction[] = ["cambiar_variable_servidor", "cambiar_estructura", "corregir_datos_masivo"];
  if (sensibles.includes(action) && !auth.puedeConfigurar) {
    return sinPermiso({ ok: false, status: 403, message: `No tiene permiso para emitir '${action}'` });
  }

  const svc = createServiceRoleClient();
  // Ticket debe existir y pertenecer a la empresa del emisor.
  const { data: t, error: tErr } = await (svc as any)
    .from("soporte_tickets").select("id, empresa_id").eq("id", ticket_id).maybeSingle();
  if (tErr || !t || t.empresa_id !== auth.empresaId) return falla("ticket no encontrado en esta empresa");

  const assertion = buildSignedAssertion({
    empresa_id: auth.empresaId,
    ticket_id,
    usuario_autorizante_id: auth.usuarioId,
    action,
    scope,
    expires_in_seconds,
  });

  // Persistir en neura.soporte_authorization_assertions.
  const { error: insErr } = await (svc as any).schema("neura").from("soporte_authorization_assertions").insert({
    id: assertion.id,
    empresa_id: assertion.empresa_id,
    ticket_id: assertion.ticket_id,
    usuario_autorizante_id: assertion.usuario_autorizante_id,
    action: assertion.action,
    scope: assertion.scope,
    issued_at: assertion.issued_at,
    expires_at: assertion.expires_at,
    nonce: assertion.nonce,
    signature: assertion.signature,
  });
  if (insErr) return falla(`No se pudo emitir assertion: ${insErr.message}`);

  await registrarAuditoria(svc as any, {
    empresa_id: auth.empresaId,
    actor_usuario_id: auth.usuarioId,
    accion: "assertion_emitida",
    detalle: { assertion_id: assertion.id, action, ticket_id, scope },
  });

  return ok({
    id: assertion.id,
    empresa_id: assertion.empresa_id,
    ticket_id: assertion.ticket_id,
    // Fase 6 / 7mo hallazgo del lab: el `usuario_autorizante_id` DEBE viajar
    // en la respuesta porque forma parte del payload canónico firmado.
    // Sin él, consume() no puede re-computar la firma y responde bad_signature.
    usuario_autorizante_id: assertion.usuario_autorizante_id,
    action: assertion.action,
    scope: assertion.scope,
    issued_at: assertion.issued_at,
    expires_at: assertion.expires_at,
    nonce: assertion.nonce,
    signature: assertion.signature,
  });
}
