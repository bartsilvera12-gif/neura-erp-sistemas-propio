/**
 * POST /api/qa/runs/[id]/sync-crm-observacion
 *
 * Fuerza la sincronización de una observación en el tab QA del CRM para un
 * run ya terminado. Útil para runs que se corrieron antes del fix que
 * dispara el sync automáticamente en `already_finished`, o cuando el sync
 * original falló silenciosamente y nunca se insertó la observación.
 *
 * Idempotente: si ya existe observación para este run_id, no duplica
 * (chequeo por `url_referencia LIKE %/api/qa/runs/<runId>/report%` dentro
 * de `syncCrmObservacionDesdeRun`).
 *
 * Auth: misma gate que el panel QA (resolveQaAccess) — cualquier usuario
 * con acceso al QA Center puede disparar la re-sincronización.
 */
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { resolveQaAccess } from "@/lib/qa/authorize";
import { syncCrmObservacionDesdeRun } from "@/lib/qa/sync-crm-observacion";
import { errorResponse, successResponse } from "@/lib/api/response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json(errorResponse("id debe ser UUID"), { status: 400 });
  }

  const sb = await createSupabaseServerClient();
  const { data: { user } } = await sb.auth.getUser();
  if (!user?.email) {
    return NextResponse.json(errorResponse("no_auth"), { status: 401 });
  }
  const decision = await resolveQaAccess(sb, user.email);
  if (!decision.ok) {
    return NextResponse.json(errorResponse("sin_acceso_qa"), { status: 403 });
  }

  const result = await syncCrmObservacionDesdeRun({ runId: id });
  if (!result.ok) {
    console.error("[sync-crm-observacion manual] falló:", result.error);
    return NextResponse.json(errorResponse(result.error), { status: 500 });
  }
  return NextResponse.json(successResponse(result));
}
