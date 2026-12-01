import { NextResponse } from "next/server";
import { authenticateRunner } from "@/lib/qa/runner-auth";
import { handleFinishRun } from "@/lib/qa/handlers";
import { buildQaNonceStore, buildQaRepo } from "@/lib/qa/route-helpers";
import { syncCrmObservacionDesdeRun } from "@/lib/qa/sync-crm-observacion";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const nonceStore = buildQaNonceStore();
  if (!nonceStore) {
    return NextResponse.json({ error: "QA_DB_URL no configurada o Postgres inalcanzable", code: "internal" }, { status: 500 });
  }
  const auth = await authenticateRunner(request, nonceStore);
  if (!auth.ok) return auth.response;
  const repo = buildQaRepo();
  if (!repo) {
    return NextResponse.json({ error: "QA_DB_URL no configurada o Postgres inalcanzable", code: "internal" }, { status: 500 });
  }
  const { id } = await context.params;
  const result = await handleFinishRun({
    runId: id,
    runnerId: auth.runnerId,
    body: auth.bodyJson(),
    repo,
  });

  // Side-effect: si el run quedó marcado como finished en esta llamada y el
  // proyecto QA tiene vinculación con un proyecto del CRM, sincronizar una
  // observación con el PDF del reporte. Fail-safe: cualquier error se loguea
  // pero NO revierte el finish del run.
  if (result.ok && result.body.outcome === "finished") {
    try {
      const sync = await syncCrmObservacionDesdeRun({ runId: id });
      if (!sync.ok) {
        console.error("[qa finish] sync_crm_observacion falló:", sync.error);
      } else if (sync.created) {
        console.log(
          `[qa finish] sync_crm_observacion ok: obs=${sync.observacionId} proyecto=${sync.proyectoId} empresa=${sync.empresaId}`
        );
      }
    } catch (err) {
      console.error("[qa finish] sync_crm_observacion excepción:", err);
    }
  }

  return NextResponse.json(result.body, { status: result.status });
}
