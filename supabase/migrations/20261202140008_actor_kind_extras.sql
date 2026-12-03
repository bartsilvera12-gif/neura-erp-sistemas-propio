-- =============================================================================
-- Fase 6 / 4to hallazgo del lab — columnas que `actor-kind.ts` escribe pero
-- que la migración 20261202140003 no define. Agregarlas como opcionales
-- preserva el contrato (no rompe lectores) y habilita el audit real.
-- =============================================================================

-- Comentarios
ALTER TABLE neura.soporte_comentario_actor_kind
  ADD COLUMN IF NOT EXISTS agent_version text,
  ADD COLUMN IF NOT EXISTS inferido_de   text;

-- Historial
ALTER TABLE neura.soporte_historial_actor_kind
  ADD COLUMN IF NOT EXISTS agent_version text,
  ADD COLUMN IF NOT EXISTS inferido_de   text,
  ADD COLUMN IF NOT EXISTS client_request_id text;

COMMENT ON COLUMN neura.soporte_comentario_actor_kind.inferido_de IS
  'Fase 6: fuente que derivó el actor_kind (identity.verified_agent | verified_human | security_disabled | fallback_sistema).';
COMMENT ON COLUMN neura.soporte_historial_actor_kind.inferido_de IS
  'Fase 6: fuente que derivó el actor_kind (misma taxonomía que comentarios).';

-- ROLLBACK:
-- ALTER TABLE neura.soporte_comentario_actor_kind DROP COLUMN agent_version, DROP COLUMN inferido_de;
-- ALTER TABLE neura.soporte_historial_actor_kind DROP COLUMN agent_version, DROP COLUMN inferido_de, DROP COLUMN client_request_id;
