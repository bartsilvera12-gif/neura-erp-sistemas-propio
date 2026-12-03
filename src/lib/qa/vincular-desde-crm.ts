/**
 * NEURA QA CENTER — vincular/actualizar un proyecto QA desde datos del CRM.
 *
 * Core reutilizable por:
 *  - el endpoint HTTP `POST /api/qa/projects/from-crm` (lo llama el usuario
 *    autenticado desde el browser), y
 *  - la auto-vinculación disparada al guardar la primera credencial del
 *    proyecto (side-effect del endpoint de credenciales).
 *
 * Reglas:
 *  - Idempotente por `source_project_id`.
 *  - Normaliza y verifica el repo contra owners autorizados por Neura.
 *  - Valida el target base URL contra staging.
 *  - Guarda la credencial QA (upsert, label "lectura_autenticada").
 *  - Auto-autoriza por 72h.
 *
 * Fail-safe: devuelve `{ ok: false, error }` en vez de throw, para que la
 * ruta HTTP pueda devolver 400/500 y la auto-vinculación pueda loguear sin
 * reventar el flujo que la llamó.
 */

import { withQaClient } from "./pg-pool";
import { buildQaRepo } from "./route-helpers";
import { upsertCredencial } from "./project-credentials";
import { normalizarRepoUrl } from "./repos-autorizados";
import { verificarRepoAutorizado } from "./github-repos";
import { validateTargetBaseUrl } from "./target-validation";
import { calcularVencimiento } from "./project-estado";
import type { QaProject } from "./repo-types";

export type VincularDesdeCrmInput = {
  source_project_id: string;
  name: string;
  repo_url: string;
  target_base_url: string;
  tipo_proyecto: "erp" | "web";
  credenciales: { email: string; password: string };
  usuario_id: string; // responsable de la autorización 72h (super_admin o user)
};

export type VincularDesdeCrmResult =
  | {
      ok: true;
      created: boolean;
      project: QaProject;
      autorizado_hasta: string;
    }
  | {
      ok: false;
      status: number;
      error: string;
      code: string;
      field?: string;
    };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function slugFromName(name: string): string {
  return (
    name
      .toLowerCase()
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 50) || "proyecto-crm"
  );
}

export async function vincularQaDesdeCrm(
  input: VincularDesdeCrmInput
): Promise<VincularDesdeCrmResult> {
  // ── Validaciones ────────────────────────────────────────────────────
  if (!UUID_RE.test(input.source_project_id)) {
    return { ok: false, status: 400, code: "validation", field: "source_project_id", error: "source_project_id debe ser UUID" };
  }
  const name = (input.name ?? "").trim();
  if (name.length < 2 || name.length > 80) {
    return { ok: false, status: 400, code: "validation", field: "name", error: "name 2-80 chars" };
  }
  if (input.tipo_proyecto !== "erp" && input.tipo_proyecto !== "web") {
    return { ok: false, status: 400, code: "validation", field: "tipo_proyecto", error: "tipo_proyecto debe ser 'erp' o 'web'" };
  }
  const rawRepoUrl = (input.repo_url ?? "").trim();
  if (!rawRepoUrl) {
    return { ok: false, status: 400, code: "validation", field: "repo_url", error: "repo_url es obligatorio" };
  }
  const rawTargetUrl = (input.target_base_url ?? "").trim();
  if (!rawTargetUrl) {
    return { ok: false, status: 400, code: "validation", field: "target_base_url", error: "target_base_url es obligatorio" };
  }
  if (!input.credenciales?.email || !input.credenciales?.password) {
    return { ok: false, status: 400, code: "validation", field: "credenciales", error: "credenciales (email + password) son obligatorias" };
  }

  // Normalizar y validar repo.
  const normRepo = normalizarRepoUrl(rawRepoUrl);
  if (!normRepo) {
    return { ok: false, status: 400, code: "validation", field: "repo_url", error: "URL de repositorio inválida" };
  }
  const repoMeta = await verificarRepoAutorizado(normRepo);
  if (!repoMeta) {
    return { ok: false, status: 400, code: "validation", field: "repo_url", error: "repositorio no autorizado por GitHub o fuera de los owners permitidos" };
  }
  const repoUrlFinal = repoMeta.url;

  // Target URL contra staging por default (el CRM crea en desarrollo).
  const target_env = "staging" as const;
  const targetV = validateTargetBaseUrl(rawTargetUrl, target_env);
  if (!targetV.ok) {
    return { ok: false, status: 400, code: "validation", field: "target_base_url", error: targetV.reason };
  }
  // PR #34 agregó https:// SOLO para validar — sin normalizar el valor que
  // se guarda. Resultado: runs quedaban con target_base_url sin protocolo
  // y el runner no podía navegar. Fix: usar siempre la URL con protocolo
  // en los UPDATE/INSERT de qa_center.projects.
  const targetUrlFinal = /^https?:\/\//i.test(rawTargetUrl) ? rawTargetUrl : `https://${rawTargetUrl}`;

  const repo = buildQaRepo();
  if (!repo) {
    return { ok: false, status: 500, code: "internal", error: "QA_DB_URL no configurada" };
  }

  // ── Idempotencia + creación ────────────────────────────────────────
  let created = false;
  const projectId = await withQaClient(async (client) => {
    const existing = await client.query(
      `SELECT id FROM qa_center.projects WHERE source_project_id = $1 AND archived_at IS NULL LIMIT 1`,
      [input.source_project_id]
    );
    if (existing.rowCount && existing.rowCount > 0) {
      const id = existing.rows[0].id as string;
      const upd = await repo.updateProject(id, {
        name,
        target_base_url: targetUrlFinal,
        repo_url: repoUrlFinal,
        tipo_proyecto: input.tipo_proyecto,
      });
      if (!upd) throw new Error("No se pudo actualizar el proyecto QA existente");
      return id;
    }
    // Adopción: si existe un proyecto QA con el mismo repo_url pero SIN
    // source_project_id (creado antes de este flujo o manualmente),
    // adoptarlo en lugar de crear uno nuevo. Esto desbloquea la
    // sincronización de observaciones al CRM para proyectos "huérfanos".
    const adoptable = await client.query(
      `SELECT id FROM qa_center.projects
        WHERE lower(repo_url) = lower($1) AND source_project_id IS NULL
          AND archived_at IS NULL
        LIMIT 1`,
      [repoUrlFinal]
    );
    if (adoptable.rowCount && adoptable.rowCount > 0) {
      const id = adoptable.rows[0].id as string;
      await client.query(
        `UPDATE qa_center.projects SET source_project_id = $1, updated_at = now() WHERE id = $2`,
        [input.source_project_id, id]
      );
      const upd = await repo.updateProject(id, {
        name,
        target_base_url: targetUrlFinal,
        repo_url: repoUrlFinal,
        tipo_proyecto: input.tipo_proyecto,
      });
      if (!upd) throw new Error("No se pudo actualizar el proyecto QA adoptado");
      return id;
    }
    created = true;
    let slug = slugFromName(name);
    for (let i = 0; i < 3; i++) {
      const dup = await client.query(`SELECT 1 FROM qa_center.projects WHERE slug = $1 LIMIT 1`, [slug]);
      if (!dup.rowCount) break;
      slug = `${slugFromName(name)}-${Math.random().toString(36).slice(2, 6)}`;
    }
    const insRes = await client.query(
      `INSERT INTO qa_center.projects
         (slug, name, target_base_url, target_env, default_branch, owner_user_id, repo_url, tipo_proyecto, source_project_id)
       VALUES ($1, $2, $3, $4, 'main', $5, $6, $7, $8)
       RETURNING id`,
      [slug, name, targetUrlFinal, target_env, input.usuario_id, repoUrlFinal, input.tipo_proyecto, input.source_project_id]
    );
    return insRes.rows[0].id as string;
  });

  // ── Credencial QA (upsert) ─────────────────────────────────────────
  await withQaClient((client) =>
    upsertCredencial(client, {
      project_id: projectId,
      label: "lectura_autenticada",
      rol: "lectura_autenticada",
      payload: {
        email: input.credenciales.email,
        password: input.credenciales.password,
        notas: "Importado desde CRM Proyectos (credenciales del proyecto)",
      },
      created_by: input.usuario_id,
    })
  );

  // ── Auto-autorización 72h ──────────────────────────────────────────
  const vence = calcularVencimiento();
  await repo.autorizarProyecto({
    project_id: projectId,
    usuario_id: input.usuario_id,
    declaraciones: { no_entregado: true, datos_ficticios: true, integraciones_aisladas: true },
    autorizado_hasta: vence.toISOString(),
  });

  const final = await repo.getProject(projectId);
  if (!final) {
    return { ok: false, status: 500, code: "internal", error: "Proyecto QA no encontrado tras guardar" };
  }

  return { ok: true, created, project: final, autorizado_hasta: vence.toISOString() };
}
