/**
 * POST /api/qa/runs/[id]/abort
 *
 * Marca un run como `aborted` manualmente — útil cuando el runner se cuelga
 * (por ej. target_base_url malformada) y el run queda en `running` sin
 * poder cerrarse por su propio flow.
 *
 * Auth: resolveQaAccess (mismo gate que el panel QA).
 * Side-effect: UPDATE qa_center.runs SET status='aborted', finished_at=now()
 * sólo si el run está en estado abierto (queued/running). Idempotente.
 */
import { NextResponse } from "next/server";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { resolveQaAccess } from "@/lib/qa/authorize";
import { withQaClient } from "@/lib/qa/pg-pool";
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
  if (!user?.email) return NextResponse.json(errorResponse("no_auth"), { status: 401 });
  const decision = await resolveQaAccess(sb, user.email);
  if (!decision.ok) return NextResponse.json(errorResponse("sin_acceso_qa"), { status: 403 });

  try {
    const result = await withQaClient(async (c) => {
      const upd = await c.query(
        `UPDATE qa_center.runs
            SET status = 'aborted',
                finished_at = COALESCE(finished_at, now()),
                duration_ms = COALESCE(duration_ms, EXTRACT(EPOCH FROM (now() - started_at)) * 1000)::bigint,
                summary = COALESCE(summary, 'Abortado manualmente por admin.')
          WHERE id = $1 AND status IN ('queued', 'running')
          RETURNING id, status`,
        [id]
      );
      return upd.rows[0] ?? null;
    });
    if (!result) {
      return NextResponse.json(successResponse({ aborted: false, reason: "run_no_abierto" }));
    }
    return NextResponse.json(successResponse({ aborted: true, runId: result.id, status: result.status }));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.error("[runs/abort] excepción:", msg);
    return NextResponse.json(errorResponse(msg), { status: 500 });
  }
}
