"use client";

import ObservacionesBoard from "./ObservacionesBoard";
import type { QATabProps } from "./types";

/**
 * Pestaña QA del detalle del proyecto CRM. Muestra el tablero manual de
 * observaciones del equipo. La preparación QA Center (URL, repo,
 * credenciales, tipo) vive en la pestaña CREDENCIALES para que esté
 * disponible desde cualquier estado del proyecto, no solo cuando ya
 * está en QA.
 */
export default function QATabRoot({ projectId, dataSchema, usuarios, projectTitle }: QATabProps) {
  return (
    <div className="space-y-4">
      <ObservacionesBoard
        projectId={projectId}
        dataSchema={dataSchema}
        usuarios={usuarios}
        projectTitle={projectTitle}
      />
    </div>
  );
}
