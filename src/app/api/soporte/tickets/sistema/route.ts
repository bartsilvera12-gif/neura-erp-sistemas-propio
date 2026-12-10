import { requireSoporteApi } from "@/lib/soporte/soporte-auth";
import { errorInesperado, falla, ok, sinPermiso } from "@/lib/soporte/servidor";
import { crearTicketSistema } from "@/lib/soporte/ticket-sistema";

/** POST /api/soporte/tickets/sistema — ticket sobre nuestro sistema (sin cliente). Ver `crearTicketSistema`. */
export async function POST(request: Request) {
  const auth = await requireSoporteApi(request);
  if (!auth.ok) return sinPermiso(auth);
  try {
    const b = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const r = await crearTicketSistema(auth, {
      parte: String(b.parte ?? ""),
      descripcion: String(b.descripcion ?? ""),
      navegador: typeof b.navegador === "string" ? b.navegador : null,
      pantalla: typeof b.pantalla === "string" ? b.pantalla : null,
    });
    if (!r.ok) return falla(r.mensaje, r.status);
    return ok({ ticket: { id: r.id, numero: r.numero } });
  } catch (e) {
    return errorInesperado(e);
  }
}
