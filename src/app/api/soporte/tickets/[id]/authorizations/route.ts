/**
 * GET /api/soporte/tickets/[id]/authorizations?action=<X>
 *
 * Listado de assertions vigentes (no consumidas, no expiradas) para un
 * ticket + acción. Lo consume Neurita / Atención IA para saber si puede
 * ejecutar una operación privilegiada. Resultados aislados por empresa.
 */
import { requireSoporteApiAgente } from "@/lib/soporte/soporte-auth";
import { falla, ok, sinPermiso } from "@/lib/soporte/servidor";
import { createServiceRoleClient } from "@/lib/supabase/service-admin";
import { ASSERTION_ACTIONS, type AssertionAction } from "@/lib/soporte/authorizations";

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireSoporteApiAgente(request, ["atencion_ia", "agente_tecnico"]);
  if (!auth.ok) return sinPermiso(auth);

  const { id: ticketId } = await params;
  const url = new URL(request.url);
  const actionQS = url.searchParams.get("action") as AssertionAction | null;
  if (!actionQS || !ASSERTION_ACTIONS.includes(actionQS)) {
    return falla(`action inválida; permitidas: ${ASSERTION_ACTIONS.join(",")}`);
  }

  const svc = createServiceRoleClient();
  const nowIso = new Date().toISOString();

  // Paso 1: assertions emitidas para este ticket+action que no vencieron.
  const { data: rows, error } = await (svc as any).schema("neura")
    .from("soporte_authorization_assertions")
    .select("id, empresa_id, ticket_id, usuario_autorizante_id, action, scope, issued_at, expires_at, nonce, signature")
    .eq("empresa_id", auth.empresaId)
    .eq("ticket_id", ticketId)
    .eq("action", actionQS)
    .gt("expires_at", nowIso);
  if (error) return falla(error.message);
  const ids = (rows ?? []).map((r: any) => r.id);
  if (ids.length === 0) return ok({ authorizations: [] });

  // Paso 2: descartar las ya consumidas.
  const { data: consumed, error: cErr } = await (svc as any).schema("neura")
    .from("soporte_authorization_consumptions")
    .select("assertion_id")
    .in("assertion_id", ids);
  if (cErr) return falla(cErr.message);
  const consumedSet = new Set((consumed ?? []).map((r: any) => r.assertion_id));
  const authorizations = (rows ?? []).filter((r: any) => !consumedSet.has(r.id));
  return ok({ authorizations });
}
