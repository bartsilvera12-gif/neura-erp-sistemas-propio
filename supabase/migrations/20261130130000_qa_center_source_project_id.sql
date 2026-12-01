-- NEURA QA CENTER — vínculo con el CRM de Proyectos.
--
-- `source_project_id` apunta al UUID del proyecto en el CRM (`proyectos.id`
-- en el schema principal). Cuando un proyecto del CRM pasa a la columna
-- "QA", creamos (o reutilizamos) una entrada aquí con este campo seteado,
-- así podemos vincular bidireccionalmente ambos tableros.
--
-- Nullable: proyectos QA creados manualmente desde el propio QA Center
-- siguen funcionando sin este vínculo.
--
-- UNIQUE parcial sobre source_project_id para que un mismo proyecto del
-- CRM no genere duplicados en QA Center (idempotencia del endpoint
-- `/api/qa/projects/from-crm`).

ALTER TABLE qa_center.projects
  ADD COLUMN IF NOT EXISTS source_project_id uuid;

COMMENT ON COLUMN qa_center.projects.source_project_id IS
  'UUID del proyecto en el CRM (tabla proyectos.id). Link bidireccional entre el tablero de Proyectos y el QA Center.';

CREATE UNIQUE INDEX IF NOT EXISTS idx_qa_projects_source_project_id
  ON qa_center.projects(source_project_id)
  WHERE source_project_id IS NOT NULL AND archived_at IS NULL;
