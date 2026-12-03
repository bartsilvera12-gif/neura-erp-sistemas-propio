/**
 * NEURA QA CENTER — sincronización de observaciones al CRM.
 *
 * Cuando un run de QA Center termina con fallas y el proyecto está vinculado
 * a un proyecto del CRM (qa_center.projects.source_project_id IS NOT NULL),
 * inserta UNA observación en `neura.proyecto_qa_observaciones` apuntando al
 * PDF del reporte del run. Así el equipo lo ve en la pestaña "Observaciones
 * de QA" del proyecto del CRM sin pasos manuales.
 *
 * Reglas de seguridad:
 *  - Fail-safe: cualquier error se loguea pero NO revierte el finish del run.
 *  - 100% consultas parametrizadas.
 *  - Reutiliza el pool de QA (mismo Postgres físico que `neura.*`).
 *  - No borra nada; sólo inserta.
 */

import { withQaClient } from "./pg-pool";

export type SyncCrmObservacionInput = {
  runId: string;
};

type ObsSeveridad = "bloqueante" | "alta" | "media" | "baja";

function severidadPorFallas(failed: number): ObsSeveridad {
  if (failed >= 6) return "bloqueante";
  if (failed >= 3) return "alta";
  if (failed >= 1) return "media";
  return "baja";
}

function appOrigin(): string {
  const raw =
    process.env.NEXT_PUBLIC_APP_URL ??
    process.env.APP_ORIGIN ??
    process.env.NEXTAUTH_URL ??
    "";
  const trimmed = raw.trim().replace(/\/+$/, "");
  return trimmed || "";
}

/**
 * Sincroniza una observación al CRM si corresponde. No lanza: devuelve un
 * objeto con el resultado para que el caller pueda loguearlo y seguir.
 */
export async function syncCrmObservacionDesdeRun(
  input: SyncCrmObservacionInput
): Promise<
  | { ok: true; created: true; observacionId: string; proyectoId: string; empresaId: string }
  | { ok: true; created: false; reason: string }
  | { ok: false; error: string }
> {
  try {
    return await withQaClient(async (c) => {
      // 1) Run + proyecto QA (con source_project_id).
      const q = await c.query(
        `SELECT r.id, r.project_id, r.status, r.totals, r.summary,
                p.name AS project_name, p.source_project_id
           FROM qa_center.runs r
           JOIN qa_center.projects p ON p.id = r.project_id
          WHERE r.id = $1
          LIMIT 1`,
        [input.runId]
      );
      const row = q.rows[0];
      if (!row) return { ok: true, created: false, reason: "run_no_encontrado" };

      const sourceProjectId = row.source_project_id as string | null;
      if (!sourceProjectId) {
        return { ok: true, created: false, reason: "sin_vinculacion_crm" };
      }

      const status = String(row.status ?? "");
      const totals = (row.totals ?? {}) as { failed?: number; passed?: number; skipped?: number };
      const failed = Number(totals.failed ?? 0);
      if (status !== "failed" && failed === 0) {
        return { ok: true, created: false, reason: "sin_fallas" };
      }

      // Idempotencia: si ya hay una observación para este run_id, no insertar
      // de nuevo. El link al PDF del reporte contiene `/api/qa/runs/<runId>/
      // report`, así que ese substring en `url_referencia` es la prueba de
      // que el sync ya corrió antes. Evita duplicados cuando el finish llega
      // 2 veces (reintento del runner, o poller + runner reportando ambos).
      const ya = await c.query(
        `SELECT id FROM neura.proyecto_qa_observaciones
          WHERE url_referencia LIKE $1
          LIMIT 1`,
        [`%/api/qa/runs/${input.runId}/report%`]
      );
      if (ya.rows[0]) {
        return { ok: true, created: false, reason: "ya_sincronizado" };
      }

      // 2) Proyecto del CRM -> empresa_id.
      const pr = await c.query(
        `SELECT id, empresa_id, titulo FROM neura.proyectos WHERE id = $1 LIMIT 1`,
        [sourceProjectId]
      );
      const proyecto = pr.rows[0];
      if (!proyecto) {
        return { ok: true, created: false, reason: "proyecto_crm_no_existe" };
      }
      const empresaId = String(proyecto.empresa_id);

      // 3) Sección "QA automático" (crear si no existe).
      const seccionNombre = "QA automático";
      let seccionId: string | null = null;
      const sx = await c.query(
        `SELECT id FROM neura.proyecto_qa_secciones
          WHERE empresa_id = $1 AND proyecto_id = $2
            AND lower(trim(nombre)) = lower(trim($3))
          LIMIT 1`,
        [empresaId, sourceProjectId, seccionNombre]
      );
      if (sx.rows[0]) {
        seccionId = String(sx.rows[0].id);
      } else {
        const ins = await c.query(
          `INSERT INTO neura.proyecto_qa_secciones
             (empresa_id, proyecto_id, nombre, sort_order)
           VALUES ($1, $2, $3,
             COALESCE((SELECT MAX(sort_order) + 1 FROM neura.proyecto_qa_secciones
                        WHERE empresa_id = $1 AND proyecto_id = $2), 0))
           ON CONFLICT DO NOTHING
           RETURNING id`,
          [empresaId, sourceProjectId, seccionNombre]
        );
        if (ins.rows[0]) {
          seccionId = String(ins.rows[0].id);
        } else {
          // Raza con otro proceso: re-leer.
          const sx2 = await c.query(
            `SELECT id FROM neura.proyecto_qa_secciones
              WHERE empresa_id = $1 AND proyecto_id = $2
                AND lower(trim(nombre)) = lower(trim($3))
              LIMIT 1`,
            [empresaId, sourceProjectId, seccionNombre]
          );
          seccionId = sx2.rows[0] ? String(sx2.rows[0].id) : null;
        }
      }

      // 4) Datos de la observación.
      const severidad = severidadPorFallas(failed);
      const origin = appOrigin();
      const pdfUrl = origin
        ? `${origin}/api/qa/runs/${input.runId}/report`
        : `/api/qa/runs/${input.runId}/report`;
      const runCorto = input.runId.slice(0, 8);
      const titulo = `QA automático · run ${runCorto} — ${failed} falla${failed === 1 ? "" : "s"}`;
      const resumen = typeof row.summary === "string" && row.summary.trim().length > 0
        ? row.summary.trim()
        : `Run ${runCorto} terminó con estado "${status}" (fallas: ${failed}, pasados: ${Number(totals.passed ?? 0)}, omitidos: ${Number(totals.skipped ?? 0)}).`;
      const descripcion = `${resumen}\n\nReporte PDF: ${pdfUrl}`;

      // 5) INSERT con numero = MAX+1 (hasta 3 intentos ante colisión UNIQUE).
      let observacionId: string | null = null;
      let ultimoError: string | null = null;
      for (let intento = 0; intento < 3 && !observacionId; intento += 1) {
        const nx = await c.query(
          `SELECT COALESCE(MAX(numero), 0) + 1 AS siguiente
             FROM neura.proyecto_qa_observaciones
            WHERE empresa_id = $1 AND proyecto_id = $2`,
          [empresaId, sourceProjectId]
        );
        const numero = Number(nx.rows[0]?.siguiente ?? 1);

        try {
          const ins = await c.query(
            `INSERT INTO neura.proyecto_qa_observaciones
               (empresa_id, proyecto_id, seccion_id, numero,
                titulo, descripcion, severidad, origen, url_referencia,
                created_by)
             VALUES ($1, $2, $3, $4,
                     $5, $6, $7, 'interno', $8,
                     NULL)
             RETURNING id`,
            [
              empresaId,
              sourceProjectId,
              seccionId,
              numero,
              titulo,
              descripcion,
              severidad,
              pdfUrl,
            ]
          );
          if (ins.rows[0]) observacionId = String(ins.rows[0].id);
        } catch (err) {
          ultimoError = err instanceof Error ? err.message : String(err);
          // Si es colisión de UNIQUE (numero), reintentar.
          if (!/duplicate|unique/i.test(ultimoError)) throw err;
        }
      }

      if (!observacionId) {
        return { ok: false, error: `no_se_pudo_insertar_observacion: ${ultimoError ?? "desconocido"}` };
      }

      return {
        ok: true,
        created: true,
        observacionId,
        proyectoId: sourceProjectId,
        empresaId,
      };
    });
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
