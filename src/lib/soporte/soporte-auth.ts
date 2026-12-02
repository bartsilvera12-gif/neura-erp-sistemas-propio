import "server-only";
import { cookies } from "next/headers";
import { createServiceRoleClient } from "@/lib/supabase/service-admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import {
  extractBearerTokenFromRequest,
  getAuthUserForApiRoute,
} from "@/lib/auth/get-auth-user-for-api-route";
import { resolveUsuarioErpFromAuthUser } from "@/lib/auth/resolve-usuario-erp";
import { getChatServiceClientForEmpresa } from "@/app/api/chat/_chat-service-client";
import type { AppSupabaseClient } from "@/lib/supabase/schema";
import { SOPORTE_SLUG, puedeConfigurarSoporte, puedeUsarSoporte, puedeVerDashboardSoporte } from "@/lib/soporte/permisos";
import { memoriaSesion, type SesionSoporte } from "@/lib/soporte/cache";
import {
  getAgentIdentity, hasSuspiciousUserMetadataAgentClaim,
  isAtencionIaSecurityEnabled, agentBelongsToEmpresa,
  type AgentKind, type IdentityResolution,
} from "@/lib/auth/agent-identity";

export type SoporteContexto = {
  ok: true;
  empresaId: string;
  usuarioId: string;
  rol: string | null;
  puedeConfigurar: boolean;
  /** Ve el Dashboard de Soporte (el equipo operativo PM/QA/Dev, no). */
  veDashboard: boolean;
  /** Cliente del schema de datos de la empresa (service role). */
  sb: AppSupabaseClient;
  /**
   * Identidad server-side del "kind" del usuario (Atención IA — I7, 5.1.1).
   *
   * Es un ENUM DISCRIMINADO (8 estados) resuelto contra
   * `neura.soporte_identidades_servicio`. El caller consulta
   * `agentIdentity.status` para decidir:
   *   - "security_disabled" → operativa legacy (flag off; humano sin assertions).
   *   - "verified_human"    → usuario sin fila en identidades (flag on).
   *   - "verified_agent"    → agente válido; `empresa_id` DEBE coincidir
   *                           con `empresaId` del contexto (chequeado abajo
   *                           con `allowPrivilegedAgentAction()`).
   *   - "deactivated"       → agente desactivado; sin permisos.
   *   - "unknown_identity"  → sin usuario_id; sin permisos.
   *   - "error_resolution"  → DB error; NO cae a "humano por default"
   *                           — el caller debe decidir fail-closed.
   *
   * NUNCA se lee `user_metadata.agent_kind` (modificable por el usuario).
   */
  agentIdentity: IdentityResolution;
  /**
   * Alias deprecado — se mantiene para compatibilidad de los callers
   * existentes que sólo leen `agentKind`. Siempre `null` para
   * security_disabled / verified_human / unknown_identity / error_resolution
   * / deactivated / empresa_mismatch. Nuevos callers deben usar
   * `agentIdentity` que trae todo el enum.
   */
  agentKind: AgentKind | null;
};

export type SoporteAuth = SoporteContexto | { ok: false; status: number; message: string };

/**
 * ¿Tiene el módulo Soporte asignado a mano? Sólo cuenta una fila explícita en
 * `usuario_modulos`; ante un error se niega (nunca se abre por las dudas).
 */
async function tieneModuloConcedido(svc: ReturnType<typeof createServiceRoleClient>, usuarioId: string): Promise<boolean> {
  const { data: modulo, error: e1 } = await svc.from("modulos").select("id").eq("slug", SOPORTE_SLUG).maybeSingle();
  if (e1 || !modulo?.id) return false;
  const { data, error } = await svc
    .from("usuario_modulos")
    .select("modulo_id")
    .eq("usuario_id", usuarioId)
    .eq("modulo_id", modulo.id)
    .limit(1);
  return !error && (data?.length ?? 0) > 0;
}

/** Tildes de PM, QA y Desarrollo del catálogo de usuarios. Ante un error, ninguno. */
async function rolesOperativos(
  svc: ReturnType<typeof createServiceRoleClient>,
  usuarioId: string
): Promise<{ pm: boolean; qa: boolean; dev: boolean }> {
  const { data, error } = await svc.from("usuarios").select("es_project_manager, es_qa, es_tecnico").eq("id", usuarioId).maybeSingle();
  const u = (error ? null : data) as { es_project_manager?: boolean | null; es_qa?: boolean | null; es_tecnico?: boolean | null } | null;
  return { pm: u?.es_project_manager === true, qa: u?.es_qa === true, dev: u?.es_tecnico === true };
}

async function sesionDe(
  clave: string,
  obtenerUsuario: () => Promise<{ id: string; email?: string | null } | null>
): Promise<SesionSoporte | null> {
  if (clave) {
    const guardada = memoriaSesion.get(clave);
    if (guardada) return guardada;
  }
  const user = await obtenerUsuario();
  if (!user?.id) return null;
  const svc = createServiceRoleClient();
  const usuario = await resolveUsuarioErpFromAuthUser(svc, user as never);
  if (!usuario?.id || !usuario.empresa_id) return null;
  const sesion: SesionSoporte = {
    usuarioId: usuario.id,
    empresaId: usuario.empresa_id,
    rol: usuario.rol,
    email: user.email ?? null,
    concedido: await tieneModuloConcedido(svc, usuario.id),
    ...(await rolesOperativos(svc, usuario.id)),
  };
  // Sólo lo que salió bien: si a alguien le acaban de arreglar el acceso, tiene
  // que entrar en el próximo intento y no dentro de 30 segundos.
  if (clave) memoriaSesion.set(clave, sesion);
  return sesion;
}

/**
 * El PERMISO se decide acá en cada request, con el rol de la sesión. La caché
 * ahorra el viaje a Auth y la búsqueda del usuario, no la autorización.
 */
async function contexto(sesion: SesionSoporte | null): Promise<SoporteAuth> {
  if (!sesion) return { ok: false, status: 401, message: "No autenticado" };
  const sujeto = {
    rol: sesion.rol,
    email: sesion.email,
    concedido: sesion.concedido,
    es_project_manager: sesion.pm,
    es_qa: sesion.qa,
    es_tecnico: sesion.dev,
  };
  if (!puedeUsarSoporte(sujeto)) return { ok: false, status: 403, message: "Sin acceso al módulo Soporte" };
  const sb = await getChatServiceClientForEmpresa(sesion.empresaId);
  const identity = await resolveAgentIdentity(sesion);
  return {
    ok: true,
    empresaId: sesion.empresaId,
    usuarioId: sesion.usuarioId,
    rol: sesion.rol,
    puedeConfigurar: puedeConfigurarSoporte(sujeto),
    veDashboard: puedeVerDashboardSoporte(sujeto),
    sb,
    agentIdentity: identity,
    agentKind: identity.status === "verified_agent" && agentBelongsToEmpresa(identity, sesion.empresaId)
      ? identity.agent_kind : null,
  };
}

/**
 * Resuelve `IdentityResolution` del usuario. NUNCA lanza; siempre devuelve
 * un estado explícito. Si el flag de seguridad está apagado, devuelve
 * `security_disabled` (operativa 100% legacy).
 *
 * El `agentKind` del contexto se expone SOLO cuando el agente pertenece
 * a la misma empresa del contexto (anti-cross-empresa).
 */
async function resolveAgentIdentity(sesion: SesionSoporte): Promise<IdentityResolution> {
  if (!isAtencionIaSecurityEnabled()) return { status: "security_disabled" };
  if (hasSuspiciousUserMetadataAgentClaim((sesion as unknown as { user?: { user_metadata?: unknown } }).user)) {
    console.warn("[soporte-auth] user_metadata.agent_kind presente — IGNORADO por diseño", { usuarioId: sesion.usuarioId });
  }
  try {
    const svc = createServiceRoleClient();
    const identity = await getAgentIdentity(svc as unknown as Parameters<typeof getAgentIdentity>[0], sesion.usuarioId);
    // Anti-cross-empresa: si la identidad del agente apunta a otra empresa,
    // la degradamos a `unknown_identity` para que no gane permisos acá.
    if (identity.status === "verified_agent" && identity.empresa_id !== sesion.empresaId) {
      console.warn("[soporte-auth] empresa_mismatch en agent_identity → degradado a unknown", {
        usuarioId: sesion.usuarioId, agentEmpresa: identity.empresa_id, ctxEmpresa: sesion.empresaId,
      });
      return { status: "unknown_identity", reason: "no_sesion" };
    }
    return identity;
  } catch (err) {
    console.warn("[soporte-auth] resolveAgentIdentity excepción", { err: String((err as any)?.message || err) });
    return { status: "error_resolution", message: String((err as any)?.message ?? err) };
  }
}

/**
 * Permiso SÓLO para cargar un ticket desde Conversaciones: quien usa Soporte y,
 * además, los Project Managers aunque no tengan el módulo. No abre el resto
 * del módulo (listados, edición, configuración).
 */
export async function requireCargaSoporteApi(request: Request): Promise<SoporteAuth> {
  const token = extractBearerTokenFromRequest(request);
  const sesion = await sesionDe(token ? `bearer:${token}` : "", () => getAuthUserForApiRoute(request));
  if (sesion?.pm) {
    const sb = await getChatServiceClientForEmpresa(sesion.empresaId);
    const identity = await resolveAgentIdentity(sesion);
    return {
      ok: true,
      empresaId: sesion.empresaId,
      usuarioId: sesion.usuarioId,
      rol: sesion.rol,
      puedeConfigurar: false,
      veDashboard: false,
      sb,
      agentIdentity: identity,
      agentKind: identity.status === "verified_agent" && agentBelongsToEmpresa(identity, sesion.empresaId)
        ? identity.agent_kind : null,
    };
  }
  return contexto(sesion);
}

/**
 * Permiso para las rutas de API. Se llama al principio de CADA handler: una
 * mutación no puede confiar en que la página ya filtró al usuario.
 *
 * Gate fail-closed (Fase 5.3): cuando el flag está activo, se BLOQUEAN
 * identidades `deactivated` / `unknown_identity` / `error_resolution`. La
 * ausencia de registro en `neura.soporte_identidades_servicio` para una
 * cuenta sin usuario humano no es "humana por default": el caller debe
 * marcarla como agente válido.
 */
export async function requireSoporteApi(request: Request): Promise<SoporteAuth> {
  const token = extractBearerTokenFromRequest(request);
  const sesion = await sesionDe(token ? `bearer:${token}` : "", () => getAuthUserForApiRoute(request));
  const ctx = await contexto(sesion);
  if (!ctx.ok) return ctx;
  if (isAtencionIaSecurityEnabled()) {
    const s = ctx.agentIdentity.status;
    if (s === "deactivated") return { ok: false, status: 403, message: "Identidad desactivada" };
    if (s === "error_resolution") return { ok: false, status: 503, message: "No se pudo resolver identidad" };
    // unknown_identity → permitimos (es el caso "humano sin fila en identidades")
    // pero el gate de ruta humana/agente lo decide más abajo.
  }
  return ctx;
}

/**
 * Variante que SÓLO permite sesiones HUMANAS verificadas. Las cuentas con
 * `verified_agent` quedan rechazadas: los agentes deben usar los endpoints
 * específicos (`/api/soporte/agente/*` cuando existan) y nunca las rutas
 * humanas. Se usa para emitir assertions, aprobar, cambiar configuración
 * — operaciones que un agente NUNCA debe iniciar.
 */
export async function requireSoporteApiHumano(request: Request): Promise<SoporteAuth> {
  const ctx = await requireSoporteApi(request);
  if (!ctx.ok) return ctx;
  if (isAtencionIaSecurityEnabled() && ctx.agentIdentity.status === "verified_agent") {
    return { ok: false, status: 403, message: "Esta ruta es exclusiva para usuarios humanos" };
  }
  return ctx;
}

/**
 * Variante que SÓLO permite agentes verificados del `agent_kind` esperado.
 * `empresa_id` debe coincidir con el del contexto (ya chequeado en
 * `resolveAgentIdentity`). `error_resolution` bloquea.
 */
export async function requireSoporteApiAgente(
  request: Request,
  expectedKind: AgentKind | AgentKind[],
): Promise<SoporteAuth> {
  const ctx = await requireSoporteApi(request);
  if (!ctx.ok) return ctx;
  if (!isAtencionIaSecurityEnabled()) return ctx;  // legacy
  const id = ctx.agentIdentity;
  if (id.status !== "verified_agent") return { ok: false, status: 403, message: "Se requiere identidad de agente verificada" };
  const list = Array.isArray(expectedKind) ? expectedKind : [expectedKind];
  if (!list.includes(id.agent_kind)) {
    return { ok: false, status: 403, message: `agent_kind esperado: ${list.join("/")}, recibido: ${id.agent_kind}` };
  }
  return ctx;
}

async function claveCookies(): Promise<string> {
  try {
    const jar = await cookies();
    const partes = jar
      .getAll()
      .filter((c) => c.name.startsWith("sb-") && c.name.includes("auth-token"))
      .map((c) => `${c.name}=${c.value}`)
      .sort();
    return partes.length ? `cookie:${partes.join("|")}` : "";
  } catch {
    return "";
  }
}

/**
 * Permiso para páginas y layouts (servidor, con las cookies de la sesión).
 * Cubre la URL escrita a mano y el refresh directo de cualquier subruta.
 */
export async function requireSoporteServidor(): Promise<SoporteAuth> {
  const clave = await claveCookies();
  const sesion = await sesionDe(clave, async () => {
    const sb = await createSupabaseServerClient();
    const {
      data: { user },
    } = await sb.auth.getUser();
    return user ? { id: user.id, email: user.email ?? null } : null;
  });
  return contexto(sesion);
}
