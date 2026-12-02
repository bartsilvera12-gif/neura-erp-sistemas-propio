import "server-only";
import { requireModulosApiAccess } from "@/lib/contabilidad/contabilidad-auth";
import { esRolAdminEmpresaOGlobal } from "@/lib/auth/rol-empresa";
import { destinatariosAltaGasto, destinatariosDirectorioGasto } from "@/lib/gastos/solicitud-gasto-notificar";

/**
 * Acceso a la API de Gastos 2.0 (solicitudes). Alcanza con el módulo "gastos" (el que
 * habilita la pantalla) o "contabilidad"; los administradores entran siempre.
 */
export function requireGastosApiAccess(request: Request) {
  return requireModulosApiAccess(request, ["gastos", "contabilidad"], "Gastos");
}

/**
 * ¿Puede aprobar o rechazar solicitudes de gasto? El encargado (Guillermo, o los ids de
 * GASTOS_APROBADOR_IDS) y los administradores. El resto solo carga y ve.
 */
export async function puedeAprobarGasto(empresaId: string, usuarioId: string, rol: string | null): Promise<boolean> {
  const r = (rol ?? "").trim();
  if (r === "super_admin" || esRolAdminEmpresaOGlobal(r)) return true;
  const aprobadores = await destinatariosAltaGasto(empresaId);
  return aprobadores.includes(usuarioId);
}

/** ¿Es de Directorio? Son quienes dan la aprobación final de un gasto (Bartolomé e Iván Guillén). */
export async function esDirectorioGasto(empresaId: string, usuarioId: string): Promise<boolean> {
  return (await destinatariosDirectorioGasto(empresaId)).includes(usuarioId);
}
