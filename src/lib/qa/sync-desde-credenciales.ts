/**
 * NEURA QA CENTER — auto-vinculación desde las credenciales del proyecto CRM.
 *
 * Reemplaza al form "Preparación QA Center" por un comportamiento automático:
 * la PRIMERA credencial del proyecto (la del administrador, por sort_order /
 * created_at) es la fuente de verdad. Al guardarla/editarla, QA Center queda
 * vinculado/actualizado solo, sin pedir datos extra.
 *
 * Reglas:
 *  - Sólo dispara cuando la credencial recién tocada ES la primera.
 *  - Requiere: url, usuario (email), password, repositorio. Si falta alguno,
 *    no hace nada (no es error).
 *  - Infiere tipo (erp/web) a partir del código del tipo del proyecto CRM.
 *  - Fail-safe: cualquier error se loguea pero NO revierte el guardado.
 */

import type { SupabaseClient } from "@supabase/supabase-js";
import { vincularQaDesdeCrm } from "./vincular-desde-crm";

type Sb = SupabaseClient;

export type SyncDesdeCredencialesInput = {
  empresaId: string;
  proyectoId: string;
  usuarioId: string;
  sb: Sb;
};

export type SyncDesdeCredencialesResult =
  | { ok: true; vinculado: true; created: boolean; qaProjectId: string }
  | { ok: true; vinculado: false; reason: string }
  | { ok: false; error: string };

function inferirTipoProyecto(codigo: string | null | undefined, nombre: string | null | undefined): "erp" | "web" {
  const s = `${codigo ?? ""} ${nombre ?? ""}`.toLowerCase();
  // Palabras que apuntan a Web (SPA/landing/admin panel de marketing).
  if (/\b(web|landing|site|sitio|wp|wordpress|spa)\b/.test(s)) return "web";
  // ERP/SaaS/sistema → erp (incluye el valor típico "SaaS / ERP").
  if (/\b(erp|saas|sistema|backoffice|crm)\b/.test(s)) return "erp";
  // Default conservador: erp (el QA de ERP es el modo más común en Neura).
  return "erp";
}

/**
 * Chequea si existe la primera credencial del proyecto y, si tiene los 4
 * datos (url, usuario, password, repositorio), dispara la vinculación a QA
 * Center. No lanza.
 */
export async function syncQaDesdePrimeraCredencial(
  input: SyncDesdeCredencialesInput
): Promise<SyncDesdeCredencialesResult> {
  try {
    const { sb, empresaId, proyectoId, usuarioId } = input;

    // 1) Candidatas: TODAS las credenciales del proyecto ordenadas.
    //    Elegimos la PRIMERA que tenga los 4 campos no vacíos. Antes se
    //    tomaba estrictamente la primera por sort_order y bloqueaba cuando
    //    quedaba arriba un grupo incompleto (ej. "Dominio temporal" sin
    //    usuario/password) aunque el grupo "ERP" más abajo tuviera todo.
    const { data: credRows, error: credErr } = await sb
      .from("proyecto_credenciales")
      .select("id, url, usuario, password, repositorio")
      .eq("empresa_id", empresaId)
      .eq("proyecto_id", proyectoId)
      .order("sort_order", { ascending: true })
      .order("created_at", { ascending: true });
    if (credErr) return { ok: false, error: `credenciales: ${credErr.message}` };
    const todas = (credRows ?? []) as Array<{
      id: string; url: string | null; usuario: string | null; password: string | null; repositorio: string | null;
    }>;
    if (todas.length === 0) return { ok: true, vinculado: false, reason: "sin_credenciales" };

    const completa = todas.find((c) =>
      (c.url ?? "").trim() && (c.usuario ?? "").trim() && (c.password ?? "") && (c.repositorio ?? "").trim()
    );
    if (!completa) return { ok: true, vinculado: false, reason: "datos_incompletos" };

    const url = (completa.url ?? "").trim();
    const usuario = (completa.usuario ?? "").trim();
    const password = completa.password ?? "";
    const repositorio = (completa.repositorio ?? "").trim();

    // 2) Proyecto CRM: título + tipo (para name y tipo_proyecto).
    //    SELECT simple (sin join nested) para evitar que PostgREST falle
    //    cuando la FK no es ambigua o no está declarada. El tipo lo
    //    resolvemos aparte, fail-safe.
    const { data: pr, error: prErr } = await sb
      .from("proyectos")
      .select("id, titulo, tipo_id")
      .eq("empresa_id", empresaId)
      .eq("id", proyectoId)
      .maybeSingle();
    if (prErr) return { ok: false, error: `proyecto: ${prErr.message}` };
    if (!pr) return { ok: true, vinculado: false, reason: "proyecto_no_encontrado" };

    const proyecto = pr as { titulo: string | null; tipo_id: string | null };
    const name = (proyecto.titulo ?? "").trim() || "Proyecto desde CRM";

    // Resolver tipo aparte, fail-safe: si no se puede, "erp" por default.
    let tipoCodigo: string | null = null;
    let tipoNombre: string | null = null;
    if (proyecto.tipo_id) {
      try {
        const { data: tp } = await sb
          .from("proyecto_tipos")
          .select("codigo, nombre")
          .eq("id", proyecto.tipo_id)
          .maybeSingle();
        const t = tp as { codigo?: string | null; nombre?: string | null } | null;
        tipoCodigo = t?.codigo ?? null;
        tipoNombre = t?.nombre ?? null;
      } catch {
        // no-op: tipo quedará null y el heurístico cae a "erp".
      }
    }
    const tipo = inferirTipoProyecto(tipoCodigo, tipoNombre);

    // 3) Vincular (idempotente).
    const r = await vincularQaDesdeCrm({
      source_project_id: proyectoId,
      name,
      repo_url: repositorio,
      target_base_url: url,
      tipo_proyecto: tipo,
      credenciales: { email: usuario, password },
      usuario_id: usuarioId,
    });
    if (!r.ok) return { ok: false, error: `${r.code}:${r.field ?? ""}:${r.error}` };

    return { ok: true, vinculado: true, created: r.created, qaProjectId: r.project.id };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

/**
 * Variante que primero comprueba si `credencialIdTocada` es la primera.
 * Útil para los endpoints de credenciales: sólo re-sincroniza si el cambio
 * afectó a la credencial del administrador.
 */
export async function syncQaSiEsPrimera(
  input: SyncDesdeCredencialesInput & { credencialIdTocada?: string | null }
): Promise<SyncDesdeCredencialesResult> {
  try {
    const { sb, empresaId, proyectoId, credencialIdTocada } = input;
    if (credencialIdTocada) {
      const { data: top } = await sb
        .from("proyecto_credenciales")
        .select("id")
        .eq("empresa_id", empresaId)
        .eq("proyecto_id", proyectoId)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true })
        .limit(1)
        .maybeSingle();
      const topId = (top as { id?: string } | null)?.id;
      if (topId && topId !== credencialIdTocada) {
        return { ok: true, vinculado: false, reason: "no_es_primera" };
      }
    }
    return await syncQaDesdePrimeraCredencial(input);
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
