-- "Traer de una reunión" (Fireflies) en Comentarios de proyecto nuevo — solo schema neura.
--
-- Las reuniones de todo el equipo viven en UNA cuenta de Fireflies, ordenadas en
-- canales (uno por comercial). Esta columna dice qué canal ve cada usuario del ERP:
-- sin canal el botón no aparece (tampoco a los administradores).
--
-- Aditiva e inerte: una columna de texto que nace en NULL. La lee solo el servidor
-- (service_role, con select *), así que no hace falta GRANT ni tocar RLS.

ALTER TABLE neura.usuarios
  ADD COLUMN IF NOT EXISTS fireflies_canal_id text;

COMMENT ON COLUMN neura.usuarios.fireflies_canal_id IS
  'Id del canal de Fireflies cuyas reuniones puede traer este usuario a Comentarios. NULL = sin acceso.';

NOTIFY pgrst, 'reload schema';
