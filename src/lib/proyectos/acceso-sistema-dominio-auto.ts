import type { getChatServiceClientForEmpresa } from "@/app/api/chat/_chat-service-client";
import { normalizarDominio } from "@/lib/proyectos/acceso-sistema";

type Sb = Awaited<ReturnType<typeof getChatServiceClientForEmpresa>>;

/**
 * Al guardar una credencial con un dominio `*.neura.com.py`, lo carga como
 * dominio del sistema del proyecto (pestaña Acceso) para que el botón Bloquear
 * funcione sin cargarlo a mano.
 *
 * Solo si: el proyecto es de tipo ERP, todavía no tiene ningún dominio cargado,
 * y ningún otro proyecto ya tiene ese dominio (un mismo ERP puede figurar en
 * las credenciales de otro cliente; ahí no se adivina, se carga a mano).
 * Nunca falla hacia afuera: quien llama no depende de esto.
 */
export async function completarDominioDesdeCredencial(
  sb: Sb,
  empresaId: string,
  proyectoId: string,
  url: unknown,
  usuarioId: string | null
): Promise<void> {
  try {
    const host = normalizarDominio(url);
    if (!host || !host.endsWith(".neura.com.py")) return;

    const { data: proyecto } = await sb
      .from("proyectos")
      .select("id, tipo_id, acceso_dominios")
      .eq("empresa_id", empresaId)
      .eq("id", proyectoId)
      .maybeSingle();
    const p = proyecto as { tipo_id?: string | null; acceso_dominios?: string[] | null } | null;
    if (!p || (p.acceso_dominios ?? []).length > 0 || !p.tipo_id) return;

    const { data: tipo } = await sb
      .from("proyecto_tipos")
      .select("nombre")
      .eq("empresa_id", empresaId)
      .eq("id", p.tipo_id)
      .maybeSingle();
    if (!/erp/i.test((tipo as { nombre?: string | null } | null)?.nombre ?? "")) return;

    const { data: otro } = await sb
      .from("proyectos")
      .select("id")
      .eq("empresa_id", empresaId)
      .contains("acceso_dominios", [host])
      .limit(1);
    if ((otro ?? []).length > 0) return;

    const { data: actualizado } = await sb
      .from("proyectos")
      .update({ acceso_dominios: [host] })
      .eq("empresa_id", empresaId)
      .eq("id", proyectoId)
      .eq("acceso_dominios", "{}")
      .select("id");
    if ((actualizado ?? []).length === 0) return;

    await sb.from("proyecto_acceso_eventos").insert({
      empresa_id: empresaId,
      proyecto_id: proyectoId,
      accion: "dominios",
      dominios: [host],
      usuario_id: usuarioId,
    });
  } catch (e) {
    console.warn("[acceso-sistema] no se pudo completar el dominio desde la credencial", e instanceof Error ? e.message : e);
  }
}
