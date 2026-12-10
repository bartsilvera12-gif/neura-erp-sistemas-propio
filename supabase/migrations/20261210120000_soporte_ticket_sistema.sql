-- Soporte: tickets sobre nuestro propio sistema ("Reportar del sistema"), sin cliente.
ALTER TABLE neura.soporte_tickets DROP CONSTRAINT IF EXISTS soporte_tickets_origen_check;
ALTER TABLE neura.soporte_tickets ADD CONSTRAINT soporte_tickets_origen_check
  CHECK (origen IS NULL OR origen = ANY (ARRAY['manual', 'tipificacion_cliente', 'sistema']));
