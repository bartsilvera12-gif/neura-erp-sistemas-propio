import "server-only";
import { requireEmpresaTenantServiceRole, mensajeDeSesion } from "@/lib/chat/empresa-tenant-service-role";
import { esAdminErp, esAgenteAtc, leerConfigAtcBot, type AtcBotConfig } from "./config";
import { getOmnicanalScope, shouldBypassOmnicanalConversationScope } from "@/lib/chat/omnicanal-scope";
import type { AppSupabaseClient } from "@/lib/supabase/schema";

export type AccesoAtcBot =
  | { ok: true; sb: AppSupabaseClient; empresaId: string; usuarioId: string; cfg: AtcBotConfig; esAtc: boolean; esAdmin: boolean }
  | { ok: false; status: number; mensaje: string };

/**
 * Quién puede ver y usar lo del bot de ATC: los agentes de la cola ATC y los admin del ERP.
 * Los de comercial (y el resto) no lo ven.
 */
export async function accesoAtcBot(request: Request): Promise<AccesoAtcBot> {
  let ctx;
  try {
    ctx = await requireEmpresaTenantServiceRole(request);
  } catch (e) {
    return { ok: false, status: 401, mensaje: mensajeDeSesion(e) };
  }
  const cfg = await leerConfigAtcBot(ctx.supabase, ctx.empresa_id);
  const [esAtc, esAdmin] = await Promise.all([
    esAgenteAtc(ctx.supabase, ctx.empresa_id, ctx.usuario_id, cfg.queue_id),
    (async () => {
      if (await esAdminErp(ctx.supabase, ctx.usuario_id).catch(() => false)) return true;
      // Admin o supervisor de Omnicanal (mismo criterio que la bandeja).
      try {
        const scope = await getOmnicanalScope(ctx.supabase, ctx.empresa_id, ctx.usuario_id, { tenantDataSchema: ctx.dataSchema });
        if (scope.role === "admin" || scope.role === "supervisor") return true;
        return await shouldBypassOmnicanalConversationScope(ctx.catalogSr, ctx.usuario_id, scope);
      } catch {
        return false;
      }
    })(),
  ]);
  return { ok: true, sb: ctx.supabase, empresaId: ctx.empresa_id, usuarioId: ctx.usuario_id, cfg, esAtc, esAdmin };
}
