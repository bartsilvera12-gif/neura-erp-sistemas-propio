/**
 * Soporte · audit log (Fase 5.3). Escribe en `neura.soporte_auditoria_seguridad`.
 * Fail-silent: nunca rompe la operación que registra; el fallo se logea.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export interface AuditEvento {
  empresa_id: string;
  actor_usuario_id: string | null;
  accion: string;              // p.ej. "assertion_emitida", "assertion_consumida"
  detalle: Record<string, unknown>;
}

export async function registrarAuditoria(sb: SupabaseClient, ev: AuditEvento): Promise<void> {
  try {
    await (sb as any).schema("neura").from("soporte_auditoria_seguridad").insert({
      empresa_id: ev.empresa_id,
      actor_usuario_id: ev.actor_usuario_id,
      accion: ev.accion,
      detalle: ev.detalle,
    });
  } catch (err) {
    console.warn("[soporte/audit] fail-silent", { accion: ev.accion, err: String((err as any)?.message || err) });
  }
}
