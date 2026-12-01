/**
 * NEURA QA CENTER — `POST /api/qa/projects/from-crm`
 *
 * Crea (o actualiza) una entrada en QA Center vinculada a un proyecto del
 * CRM. Idempotente por `source_project_id`. La lógica core vive en
 * `@/lib/qa/vincular-desde-crm` para ser reutilizada por la
 * auto-vinculación desde el endpoint de credenciales.
 */

import { NextResponse } from "next/server";
import { assertQaCenterAccess } from "@/lib/qa/auth";
import { buildQaRepo } from "@/lib/qa/route-helpers";
import { withQaClient } from "@/lib/qa/pg-pool";
import { vincularQaDesdeCrm } from "@/lib/qa/vincular-desde-crm";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * GET /api/qa/projects/from-crm?source_project_id=UUID
 * Devuelve el proyecto QA vinculado (o { data: null }). Idempotente.
 */
export async function GET(request: Request) {
  const auth = await assertQaCenterAccess(request);
  if (!auth.ok) return auth.response;

  const u = new URL(request.url);
  const source_project_id = (u.searchParams.get("source_project_id") ?? "").trim();
  if (!UUID_RE.test(source_project_id)) {
    return NextResponse.json({ error: "source_project_id debe ser UUID", code: "validation" }, { status: 400 });
  }

  const found = await withQaClient((client) =>
    client.query(
      `SELECT id FROM qa_center.projects WHERE source_project_id = $1 AND archived_at IS NULL LIMIT 1`,
      [source_project_id]
    )
  );
  if (!found.rowCount) return NextResponse.json({ data: null }, { status: 200 });

  const repo = buildQaRepo();
  if (!repo) return NextResponse.json({ error: "QA_DB_URL no configurada", code: "internal" }, { status: 500 });
  const project = await repo.getProject(found.rows[0].id as string);
  return NextResponse.json({ data: project }, { status: 200 });
}

export async function POST(request: Request) {
  const auth = await assertQaCenterAccess(request);
  if (!auth.ok) return auth.response;

  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "JSON inválido", code: "validation" }, { status: 400 });
  }

  const credenciales = body.credenciales as { email?: string; password?: string } | undefined;

  const result = await vincularQaDesdeCrm({
    source_project_id: String(body.source_project_id ?? "").trim(),
    name: String(body.name ?? "").trim(),
    repo_url: String(body.repo_url ?? "").trim(),
    target_base_url: String(body.target_base_url ?? "").trim(),
    tipo_proyecto: body.tipo_proyecto as "erp" | "web",
    credenciales: {
      email: String(credenciales?.email ?? "").trim(),
      password: String(credenciales?.password ?? ""),
    },
    usuario_id: auth.user.id,
  });

  if (!result.ok) {
    return NextResponse.json(
      { error: result.error, code: result.code, ...(result.field ? { field: result.field } : {}) },
      { status: result.status }
    );
  }

  return NextResponse.json(
    {
      data: {
        ...result.project,
        auto_authorized: true,
        authorized_until: result.autorizado_hasta,
      },
    },
    { status: result.created ? 201 : 200 }
  );
}
