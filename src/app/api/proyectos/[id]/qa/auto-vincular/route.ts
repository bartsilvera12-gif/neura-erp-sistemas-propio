/**
 * POST /api/proyectos/[id]/qa/auto-vincular
 *
 * Toma la primera credencial COMPLETA del proyecto (url + usuario +
 * password + repositorio) y vincula el proyecto en QA Center. Idempotente.
 *
 * Diseño:
 *  - Auth del CRM (requireProyectosApiAccess): el user debe ver el proyecto
 *    en su empresa — no es super-admin-only como /api/qa/projects/from-crm.
 *  - Lógica reutilizada: `syncQaDesdePrimeraCredencial` del lib/qa.
 *  - Permite que el kanban llame este endpoint cuando el user intenta
 *    arrastrar a QA y el proyecto no está vinculado: si la credencial
 *    está, auto-vincula; si no, el front muestra el modal con los campos
 *    faltantes.
 *
 * Respuestas:
 *   200 { data: { vinculado: true, qa_project_id, created } }
 *   200 { data: { vinculado: false, reason: "sin_credenciales" | "datos_incompletos" | ... } }
 *   4xx { error, code }
 */
import { NextResponse } from "next/server";
import { requireProyectosApiAccess } from "@/lib/proyectos/proyectos-auth";
import { getChatServiceClientForEmpresa } from "@/app/api/chat/_chat-service-client";
import { syncQaDesdePrimeraCredencial } from "@/lib/qa/sync-desde-credenciales";
import { handleInteractuarAgente } from "@/lib/qa/handle-analizar-erp";
import { buildQaRepo } from "@/lib/qa/route-helpers";
import { errorResponse, successResponse } from "@/lib/api/response";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireProyectosApiAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });

  const { id } = await params;
  const proyectoId = id?.trim() ?? "";
  if (!UUID_RE.test(proyectoId)) {
    return NextResponse.json(errorResponse("id debe ser UUID"), { status: 400 });
  }

  try {
    const sb = await getChatServiceClientForEmpresa(auth.empresaId);
    // Las FKs de qa_center.* apuntan a auth.users(id), no a neura.usuarios.id.
    // Si pasamos usuarioCatalogId el INSERT rompe con projects_owner_user_id_fkey.
    const { data: catUser } = await sb
      .from("usuarios")
      .select("auth_user_id")
      .eq("id", auth.usuarioCatalogId)
      .maybeSingle();
    const authUserId =
      (catUser as { auth_user_id?: string | null } | null)?.auth_user_id ?? null;
    if (!authUserId) {
      return NextResponse.json(
        successResponse({ vinculado: false, reason: "usuario_sin_auth_user_id" })
      );
    }
    const res = await syncQaDesdePrimeraCredencial({
      sb,
      empresaId: auth.empresaId,
      proyectoId,
      usuarioId: authUserId,
    });

    if (!res.ok) {
      // Loggear a stdout para que se vea en Coolify.
      console.error("[auto-vincular] sync fallo", { proyectoId, empresaId: auth.empresaId, error: res.error });
      // Devolver 200 con vinculado:false + reason detallado — así el frontend
      // del kanban abre el modal legacy (como antes del fix) en vez de un 500
      // que bloquea toda la UI.
      return NextResponse.json(
        successResponse({ vinculado: false, reason: `sync_error: ${res.error}` })
      );
    }

    if (res.vinculado) {
      // Auto-ejecutar SOLO en primera vinculación (created === true).
      // Dedupe server-side garantizado por clientRequestId estable basado
      // en qa_project_id: aunque este endpoint se llame varias veces por
      // alguna razón (reintentos de red, 2 pestañas), createRunAndJob
      // deduplica por clientRequestId y devuelve el mismo run.
      let autoRun: { run_id?: string; suite_id?: string; error?: string } = {};
      if (res.created) {
        try {
          const repo = buildQaRepo();
          if (repo) {
            const r = await handleInteractuarAgente({
              projectId: res.qaProjectId,
              userId: authUserId,
              clientRequestId: `auto-first-run-${res.qaProjectId}`,
              repo,
            });
            if (r.ok) autoRun = { run_id: r.body.run_id, suite_id: r.body.suite_id };
            else autoRun = { error: r.body?.error ?? `HTTP ${r.status}` };
          } else {
            autoRun = { error: "QA_DB_URL no configurada" };
          }
        } catch (e) {
          autoRun = { error: e instanceof Error ? e.message : "excepcion lanzando run" };
        }
      }

      return NextResponse.json(
        successResponse({
          vinculado: true,
          qa_project_id: res.qaProjectId,
          created: res.created,
          auto_run: autoRun,
        })
      );
    }

    return NextResponse.json(
      successResponse({ vinculado: false, reason: res.reason })
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Error";
    console.error("[auto-vincular] excepcion", { proyectoId, error: msg, stack: err instanceof Error ? err.stack : null });
    // 200 con reason para que el frontend no quede roto por un 500 opaco —
    // el modal legacy se mostrará igual que antes del fix.
    return NextResponse.json(
      successResponse({ vinculado: false, reason: `excepcion: ${msg}` })
    );
  }
}
