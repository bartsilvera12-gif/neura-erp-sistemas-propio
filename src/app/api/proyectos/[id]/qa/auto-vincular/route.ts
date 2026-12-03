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
    const res = await syncQaDesdePrimeraCredencial({
      sb,
      empresaId: auth.empresaId,
      proyectoId,
      usuarioId: auth.usuarioCatalogId,
    });

    if (!res.ok) {
      return NextResponse.json(errorResponse(res.error ?? "fallo de vinculación"), { status: 500 });
    }

    if (res.vinculado) {
      return NextResponse.json(
        successResponse({ vinculado: true, qa_project_id: res.qaProjectId, created: res.created })
      );
    }

    return NextResponse.json(
      successResponse({ vinculado: false, reason: res.reason })
    );
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Error";
    return NextResponse.json(errorResponse(msg), { status: 500 });
  }
}
