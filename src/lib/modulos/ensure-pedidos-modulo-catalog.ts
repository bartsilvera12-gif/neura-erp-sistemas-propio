import type { AppSupabaseClient } from "@/lib/supabase/schema";

const SLUG = "pedidos";
const NOMBRE = "Pedidos";

/**
 * Garantiza que el catálogo `modulos` tenga la fila del módulo Pedidos. Así el
 * admin puede habilitarlo por empresa sin depender de migraciones manuales.
 */
export async function ensurePedidosModuloInCatalog(
  supabase: AppSupabaseClient
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { data: existing, error: selErr } = await supabase
    .from("modulos")
    .select("id")
    .eq("slug", SLUG)
    .maybeSingle();

  if (selErr) return { ok: false, message: selErr.message };
  if (existing && typeof (existing as { id?: unknown }).id === "string") {
    return { ok: true };
  }

  const { error: insErr } = await supabase.from("modulos").insert({
    nombre: NOMBRE,
    slug: SLUG,
  });

  if (insErr) {
    if (insErr.code === "23505") return { ok: true };
    return { ok: false, message: insErr.message };
  }
  return { ok: true };
}
