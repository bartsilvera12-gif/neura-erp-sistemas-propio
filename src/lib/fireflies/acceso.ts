import "server-only";
import { getServiceAuthUsuario } from "@/lib/auth/get-service-auth-usuario";
import { firefliesHabilitado } from "@/lib/fireflies/api";

/**
 * Quién puede ver qué reuniones de Fireflies.
 *
 * Todas las reuniones viven en UNA cuenta de Fireflies, ordenadas en canales
 * (uno por comercial). Cada usuario del ERP ve solo SU canal
 * (`usuarios.fireflies_canal_id`). Sin canal asignado la función no se ofrece,
 * sea quien sea: se habilita persona por persona. Un administrador con canal
 * puede además elegir cualquier otro.
 */
export type AccesoFireflies =
  | { ok: false; status: number; error: string }
  | { ok: true; habilitado: false; motivo: "sin_clave" | "sin_canal" }
  | { ok: true; habilitado: true; esAdmin: boolean; canalPropio: string };

const ROLES_ADMIN = new Set(["super_admin", "admin", "administrador"]);

export async function resolverAccesoFireflies(request: Request): Promise<AccesoFireflies> {
  const r = await getServiceAuthUsuario(request);
  if (!r.ok) return { ok: false, status: r.status, error: "No autenticado" };
  if (!r.catalogUsuario?.id) return { ok: false, status: 403, error: "Perfil no encontrado" };
  if (!firefliesHabilitado()) return { ok: true, habilitado: false, motivo: "sin_clave" };

  // `*` y no la columna: `fireflies_canal_id` solo existe en el tenant que usa
  // Fireflies; pedirla por nombre en otro schema haría fallar el request.
  const { data } = await r.supabaseSr.from("usuarios").select("*").eq("id", r.catalogUsuario.id).maybeSingle();
  const fila = (data ?? {}) as { fireflies_canal_id?: string | null; rol?: string | null };
  const canalPropio = (fila.fireflies_canal_id ?? "").trim() || null;
  const esAdmin = ROLES_ADMIN.has((fila.rol ?? r.catalogUsuario.rol ?? "").trim().toLowerCase());

  // Sin canal asignado no hay función, tampoco para administradores: así se habilita
  // persona por persona. El administrador que SÍ tiene canal puede además mirar los otros.
  if (!canalPropio) return { ok: true, habilitado: false, motivo: "sin_canal" };
  return { ok: true, habilitado: true, esAdmin, canalPropio };
}
