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
import { createServiceRoleClient } from "@/lib/supabase/service-admin";
import { generarPdfRun } from "./qa-report-pdf";
import { PROYECTOS_BUCKET } from "@/lib/proyectos/proyectos-archivos-storage";
import { buildQAObservacionArchivoPath } from "@/lib/proyectos/qa-shared";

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
    // 1) Run + proyecto QA viven en qa_center.* → pool directo del QA Center.
    const row = await withQaClient(async (c) => {
      const q = await c.query(
        `SELECT r.id, r.project_id, r.status, r.totals, r.summary,
                p.name AS project_name, p.source_project_id
           FROM qa_center.runs r
           JOIN qa_center.projects p ON p.id = r.project_id
          WHERE r.id = $1
          LIMIT 1`,
        [input.runId]
      );
      return q.rows[0] ?? null;
    });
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

    // Las queries contra schema neura NO pueden ir por withQaClient (ese rol
    // de Postgres sólo tiene permisos sobre qa_center). Usamos el service
    // role de Supabase, que tiene RLS/permissions globales.
    const sb = createServiceRoleClient();

    // Idempotencia: si ya hay observación con el runId en url_referencia, skip.
    const { data: existente } = await sb
      .schema("neura" as never)
      .from("proyecto_qa_observaciones")
      .select("id")
      .like("url_referencia", `%/api/qa/runs/${input.runId}/report%`)
      .limit(1)
      .maybeSingle();
    if (existente) {
      return { ok: true, created: false, reason: "ya_sincronizado" };
    }

    // 2) Proyecto CRM → empresa_id.
    const { data: proyecto, error: prErr } = await sb
      .schema("neura" as never)
      .from("proyectos")
      .select("id, empresa_id, titulo")
      .eq("id", sourceProjectId)
      .maybeSingle();
    if (prErr) return { ok: false, error: `proyectos: ${prErr.message}` };
    if (!proyecto) {
      return { ok: true, created: false, reason: "proyecto_crm_no_existe" };
    }
    const empresaId = String((proyecto as { empresa_id: string }).empresa_id);

    // 3) Sección "QA automático" (crear si no existe).
    const seccionNombre = "QA automático";
    let seccionId: string | null = null;
    const { data: seccionExistente } = await sb
      .schema("neura" as never)
      .from("proyecto_qa_secciones")
      .select("id")
      .eq("empresa_id", empresaId)
      .eq("proyecto_id", sourceProjectId)
      .ilike("nombre", seccionNombre)
      .limit(1)
      .maybeSingle();
    if (seccionExistente) {
      seccionId = String((seccionExistente as { id: string }).id);
    } else {
      // sort_order = max + 1
      const { data: topSeccion } = await sb
        .schema("neura" as never)
        .from("proyecto_qa_secciones")
        .select("sort_order")
        .eq("empresa_id", empresaId)
        .eq("proyecto_id", sourceProjectId)
        .order("sort_order", { ascending: false })
        .limit(1)
        .maybeSingle();
      const nextSort = topSeccion ? Number((topSeccion as { sort_order: number }).sort_order) + 1 : 0;
      const { data: insSec, error: insSecErr } = await sb
        .schema("neura" as never)
        .from("proyecto_qa_secciones")
        .insert({
          empresa_id: empresaId,
          proyecto_id: sourceProjectId,
          nombre: seccionNombre,
          sort_order: nextSort,
        })
        .select("id")
        .maybeSingle();
      if (insSecErr && !/duplicate|unique/i.test(insSecErr.message)) {
        return { ok: false, error: `seccion_insert: ${insSecErr.message}` };
      }
      if (insSec) {
        seccionId = String((insSec as { id: string }).id);
      } else {
        // Re-leer en caso de carrera.
        const { data: sx2 } = await sb
          .schema("neura" as never)
          .from("proyecto_qa_secciones")
          .select("id")
          .eq("empresa_id", empresaId)
          .eq("proyecto_id", sourceProjectId)
          .ilike("nombre", seccionNombre)
          .maybeSingle();
        seccionId = sx2 ? String((sx2 as { id: string }).id) : null;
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
      const { data: topObs } = await sb
        .schema("neura" as never)
        .from("proyecto_qa_observaciones")
        .select("numero")
        .eq("empresa_id", empresaId)
        .eq("proyecto_id", sourceProjectId)
        .order("numero", { ascending: false })
        .limit(1)
        .maybeSingle();
      const numero = topObs ? Number((topObs as { numero: number }).numero) + 1 : 1;

      const { data: insObs, error: insObsErr } = await sb
        .schema("neura" as never)
        .from("proyecto_qa_observaciones")
        .insert({
          empresa_id: empresaId,
          proyecto_id: sourceProjectId,
          seccion_id: seccionId,
          numero,
          titulo,
          descripcion,
          severidad,
          origen: "interno",
          url_referencia: pdfUrl,
          created_by: null,
        })
        .select("id")
        .maybeSingle();
      if (insObsErr) {
        ultimoError = insObsErr.message;
        if (!/duplicate|unique/i.test(ultimoError)) {
          return { ok: false, error: `observacion_insert: ${ultimoError}` };
        }
        // Colisión de UNIQUE(numero) → reintentar con MAX+1 recalculado.
        continue;
      }
      if (insObs) observacionId = String((insObs as { id: string }).id);
    }

    if (!observacionId) {
      return { ok: false, error: `no_se_pudo_insertar_observacion: ${ultimoError ?? "desconocido"}` };
    }

    // 6) Adjuntar el PDF del reporte en "Capturas" del ticket. Lo generamos
    // en memoria y lo subimos al bucket `proyectos`; después registramos la
    // fila en `proyecto_qa_observacion_archivos`. Fail-safe: si falla el
    // adjunto, la observación ya quedó creada (con el link en la descripción).
    try {
      const pdfRes = await generarPdfRun(input.runId);
      if (pdfRes.ok) {
        const nombreArchivo = pdfRes.filename;
        const storagePath = buildQAObservacionArchivoPath(
          empresaId,
          sourceProjectId,
          observacionId,
          nombreArchivo
        );
        const up = await sb.storage
          .from(PROYECTOS_BUCKET)
          .upload(storagePath, new Uint8Array(pdfRes.buffer), {
            contentType: "application/pdf",
            upsert: false,
          });
        if (!up.error) {
          const { error: archErr } = await sb
            .schema("neura" as never)
            .from("proyecto_qa_observacion_archivos")
            .insert({
              empresa_id: empresaId,
              proyecto_id: sourceProjectId,
              observacion_id: observacionId,
              nombre: nombreArchivo,
              storage_bucket: PROYECTOS_BUCKET,
              storage_path: storagePath,
              mime_type: "application/pdf",
              size_bytes: pdfRes.buffer.length,
              sort_order: 0,
              uploaded_by: null,
            });
          if (archErr) {
            // La fila falló: sacamos el objeto huérfano del bucket.
            await sb.storage.from(PROYECTOS_BUCKET).remove([storagePath]).catch(() => undefined);
            console.warn("[sync-crm-observacion] no se registró el PDF adjunto:", archErr.message);
          }
        } else {
          console.warn("[sync-crm-observacion] no se subió el PDF al storage:", up.error.message);
        }
      } else {
        console.warn("[sync-crm-observacion] no se generó el PDF del run:", pdfRes.message);
      }
    } catch (errPdf) {
      console.warn(
        "[sync-crm-observacion] error adjuntando PDF:",
        errPdf instanceof Error ? errPdf.message : String(errPdf)
      );
    }

    return {
      ok: true,
      created: true,
      observacionId,
      proyectoId: sourceProjectId,
      empresaId,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
