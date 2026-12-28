-- Productos: características / especificaciones técnicas (solo schema neura). Aditiva.
-- Texto libre, una característica por línea ("Nombre: valor"). La lee y escribe el servidor por
-- conexión directa: no hace falta recargar PostgREST.
ALTER TABLE neura.productos ADD COLUMN IF NOT EXISTS especificaciones text;
