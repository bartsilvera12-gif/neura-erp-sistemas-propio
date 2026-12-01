/**
 * NEURA QA CENTER — `POST /api/qa/projects/from-crm`
 *
 * Crea (o actualiza) una entrada en QA Center vinculada a un proyecto del
 * CRM. Idempotente: si ya existe para ese `source_project_id` lo
 * actualiza, no duplica. Al crearlo también guarda la credencial QA.
 *
 * Body: {
 *   source_project_id: uuid,   // id del proyecto en el CRM
 *   name: string,              // nombre visible (ej. del proyecto CRM)
 *   repo_url: string,          // OBLIGATORIO
 *   target_base_url: string,   // OBLIGATORIO
 *   tipo_proyecto: "erp"|"web",// OBLIGATORIO
 *   credenciales: { email, password } // OBLIGATORIO
 * }
 *
 * Devuelve { data: { id, slug, ... , auto_authorized: true } }.
 * La entrada queda auto-autorizada por 72h (así el primer sandbox dispara
 * sin pedir modal).
 */

import { NextResponse } from "next/server";
import { assertQaCenterAccess } from "@/lib/qa/auth";
import { buildQaRepo } from "@/lib/qa/route-helpers";
import { withQaClient } from "@/lib/qa/pg-pool";
import { upsertCredencial } from "@/lib/qa/project-credentials";
import { normalizarRepoUrl } from "@/lib/qa/repos-autorizados";
import { verificarRepoAutorizado } from "@/lib/qa/github-repos";
import { validateTargetBaseUrl } from "@/lib/qa/target-validation";
import { calcularVencimiento } from "@/lib/qa/project-estado";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function slugFromName(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFD").replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 50) || "proyecto-crm";
}

/**
 * GET /api/qa/projects/from-crm?source_project_id=UUID
 *
 * Devuelve el proyecto QA vinculado a ese proyecto del CRM (si existe),
 * o { data: null } si todavía no está linkeado. Idempotente, sin side-effects.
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
  try { body = (await request.json()) as Record<string, unknown>; }
  catch { return NextResponse.json({ error: "JSON inválido", code: "validation" }, { status: 400 }); }

  // ── Validaciones (todos OBLIGATORIOS) ────────────────────────────
  const source_project_id = String(body.source_project_id ?? "").trim();
  if (!UUID_RE.test(source_project_id)) {
    return NextResponse.json({ error: "source_project_id debe ser UUID", code: "validation", field: "source_project_id" }, { status: 400 });
  }
  const name = String(body.name ?? "").trim();
  if (name.length < 2 || name.length > 80) {
    return NextResponse.json({ error: "name 2-80 chars", code: "validation", field: "name" }, { status: 400 });
  }
  const tipo_proyecto = body.tipo_proyecto as "erp" | "web";
  if (tipo_proyecto !== "erp" && tipo_proyecto !== "web") {
    return NextResponse.json({ error: "tipo_proyecto debe ser 'erp' o 'web'", code: "validation", field: "tipo_proyecto" }, { status: 400 });
  }
  const rawRepoUrl = String(body.repo_url ?? "").trim();
  if (!rawRepoUrl) {
    return NextResponse.json({ error: "repo_url es obligatorio", code: "validation", field: "repo_url" }, { status: 400 });
  }
  const rawTargetUrl = String(body.target_base_url ?? "").trim();
  if (!rawTargetUrl) {
    return NextResponse.json({ error: "target_base_url es obligatorio", code: "validation", field: "target_base_url" }, { status: 400 });
  }
  const credenciales = body.credenciales as { email?: string; password?: string } | undefined;
  if (!credenciales?.email || !credenciales?.password) {
    return NextResponse.json({ error: "credenciales (email + password) son obligatorias", code: "validation", field: "credenciales" }, { status: 400 });
  }

  // Normalizar y validar repo (autorizado por owners Neura)
  const normRepo = normalizarRepoUrl(rawRepoUrl);
  if (!normRepo) {
    return NextResponse.json({ error: "URL de repositorio inválida", code: "validation", field: "repo_url" }, { status: 400 });
  }
  const repoMeta = await verificarRepoAutorizado(normRepo);
  if (!repoMeta) {
    return NextResponse.json({ error: "repositorio no autorizado por GitHub o fuera de los owners permitidos", code: "validation", field: "repo_url" }, { status: 400 });
  }
  const repoUrlFinal = repoMeta.url;

  // Validar URL target contra entorno "staging" por default (el CRM crea
  // siempre en desarrollo, no toca producción).
  const target_env = "staging" as const;
  const targetV = validateTargetBaseUrl(rawTargetUrl, target_env);
  if (!targetV.ok) {
    return NextResponse.json({ error: targetV.reason, code: "validation", field: "target_base_url" }, { status: 400 });
  }

  const repo = buildQaRepo();
  if (!repo) return NextResponse.json({ error: "QA_DB_URL no configurada", code: "internal" }, { status: 500 });

  // ── Idempotencia: ¿ya existe un QA project para este source_project_id? ──
  const projectId = await withQaClient(async (client) => {
    const existing = await client.query(
      `SELECT id FROM qa_center.projects WHERE source_project_id = $1 AND archived_at IS NULL LIMIT 1`,
      [source_project_id]
    );
    if (existing.rowCount && existing.rowCount > 0) {
      const id = existing.rows[0].id as string;
      const upd = await repo.updateProject(id, {
        name,
        target_base_url: rawTargetUrl,
        repo_url: repoUrlFinal,
        tipo_proyecto,
      });
      if (!upd) throw new Error("No se pudo actualizar el proyecto QA existente");
      return id;
    }
    // Crear nuevo. Slug derivado del nombre del CRM (único en QA Center).
    let slug = slugFromName(name);
    for (let i = 0; i < 3; i++) {
      const dup = await client.query(`SELECT 1 FROM qa_center.projects WHERE slug = $1 LIMIT 1`, [slug]);
      if (!dup.rowCount) break;
      slug = `${slugFromName(name)}-${Math.random().toString(36).slice(2, 6)}`;
    }
    const created = await client.query(
      `INSERT INTO qa_center.projects
         (slug, name, target_base_url, target_env, default_branch, owner_user_id, repo_url, tipo_proyecto, source_project_id)
       VALUES ($1, $2, $3, $4, 'main', $5, $6, $7, $8)
       RETURNING id`,
      [slug, name, rawTargetUrl, target_env, auth.user.id, repoUrlFinal, tipo_proyecto, source_project_id]
    );
    return created.rows[0].id as string;
  });

  // ── Credenciales QA (upsert) ─────────────────────────────────────
  await withQaClient((client) => upsertCredencial(client, {
    project_id: projectId,
    label: "lectura_autenticada",
    rol: "lectura_autenticada",
    payload: { email: credenciales.email!, password: credenciales.password!, notas: "Importado desde CRM Proyectos" },
    created_by: auth.user.id,
  }));

  // ── Auto-autorización por 72h (sin modal) ────────────────────────
  const vence = calcularVencimiento();
  await repo.autorizarProyecto({
    project_id: projectId,
    usuario_id: auth.user.id,
    declaraciones: { no_entregado: true, datos_ficticios: true, integraciones_aisladas: true },
    autorizado_hasta: vence.toISOString(),
  });

  const final = await repo.getProject(projectId);

  return NextResponse.json({
    data: {
      ...final,
      auto_authorized: true,
      authorized_until: vence.toISOString(),
    },
  }, { status: 201 });
}
