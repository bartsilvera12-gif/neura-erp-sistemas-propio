-- =============================================================================
-- Fase 6 · Unificación de contratos (hallazgo del laboratorio real).
--
-- El laboratorio aislado contra PostgreSQL real descubrió 3 valores
-- divergentes entre las migraciones y el código de los tres repos:
--
--   (1) `agent_kind` de soporte_identidades_servicio.
--        · migración 140001:   {'agente_atencion','agente_tecnico','bot_interno'}
--        · código Neurita:     'atencion_ia'
--        · código Atención IA: 'atencion_ia'
--        · código ERP (types): 'agente_atencion' (inconsistente dentro del mismo repo)
--
--   (2) `actor_kind` de soporte_comentario_actor_kind / soporte_historial_actor_kind.
--        · migración 140003:   {'humano','agente_atencion','agente_tecnico','cliente','sistema'}
--        · código ERP:         {'humano','atencion_ia','agente_tecnico','sistema'}
--
--   (3) `preparacion_estado` de soporte_ticket_preparacion.
--        · migración 140004:   {'borrador','con_evidencias','validado','ejecutable'}
--        · atencion-flow.ts:   usa 'pendiente_validacion' al crear
--
-- Esta migración canonicaliza los tres CHECKs. El valor elegido es
-- `atencion_ia` (más legible y ya extendido en 2 de 3 repos) y la unión de
-- estados de preparación (preserva compat con tickets ya marcados como
-- 'borrador' sin romperlos).
--
-- Esta migración es IDEMPOTENTE: aplica con DROP+ADD y si una base ya la
-- tiene aplicada el resultado es equivalente.
-- =============================================================================

-- (1) agent_kind
ALTER TABLE neura.soporte_identidades_servicio
  DROP CONSTRAINT IF EXISTS soporte_identidades_servicio_agent_kind_check;
ALTER TABLE neura.soporte_identidades_servicio
  ADD CONSTRAINT soporte_identidades_servicio_agent_kind_check
  CHECK (agent_kind IN ('atencion_ia','agente_tecnico','bot_interno'));

-- Migración de datos: cualquier fila legacy con 'agente_atencion' pasa a 'atencion_ia'.
UPDATE neura.soporte_identidades_servicio
   SET agent_kind = 'atencion_ia'
 WHERE agent_kind = 'agente_atencion';

-- (2) actor_kind en comentarios
ALTER TABLE neura.soporte_comentario_actor_kind
  DROP CONSTRAINT IF EXISTS soporte_comentario_actor_kind_actor_kind_check;
ALTER TABLE neura.soporte_comentario_actor_kind
  ADD CONSTRAINT soporte_comentario_actor_kind_actor_kind_check
  CHECK (actor_kind IN ('humano','atencion_ia','agente_tecnico','cliente','sistema'));

UPDATE neura.soporte_comentario_actor_kind
   SET actor_kind = 'atencion_ia'
 WHERE actor_kind = 'agente_atencion';

-- (2b) actor_kind en historial
ALTER TABLE neura.soporte_historial_actor_kind
  DROP CONSTRAINT IF EXISTS soporte_historial_actor_kind_actor_kind_check;
ALTER TABLE neura.soporte_historial_actor_kind
  ADD CONSTRAINT soporte_historial_actor_kind_actor_kind_check
  CHECK (actor_kind IN ('humano','atencion_ia','agente_tecnico','cliente','sistema'));

UPDATE neura.soporte_historial_actor_kind
   SET actor_kind = 'atencion_ia'
 WHERE actor_kind = 'agente_atencion';

-- (3) preparacion_estado
ALTER TABLE neura.soporte_ticket_preparacion
  DROP CONSTRAINT IF EXISTS soporte_ticket_preparacion_preparacion_estado_check;
ALTER TABLE neura.soporte_ticket_preparacion
  ADD CONSTRAINT soporte_ticket_preparacion_preparacion_estado_check
  CHECK (preparacion_estado IN ('pendiente_validacion','borrador','con_evidencias','validado','ejecutable'));

COMMENT ON COLUMN neura.soporte_identidades_servicio.agent_kind IS
  'Canonical Fase 6: atencion_ia | agente_tecnico | bot_interno (hallazgo del lab real).';
COMMENT ON COLUMN neura.soporte_comentario_actor_kind.actor_kind IS
  'Canonical Fase 6: humano | atencion_ia | agente_tecnico | cliente | sistema.';
COMMENT ON COLUMN neura.soporte_ticket_preparacion.preparacion_estado IS
  'Canonical Fase 6: pendiente_validacion -> borrador -> con_evidencias -> validado -> ejecutable.';

-- ROLLBACK:
-- (restituiría los CHECKs legacy y volvería a admitir 'agente_atencion')
