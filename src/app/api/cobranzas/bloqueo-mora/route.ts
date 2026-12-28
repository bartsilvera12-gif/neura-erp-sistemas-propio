import { NextResponse } from "next/server";
import { getChatServiceClientForEmpresa } from "@/app/api/chat/_chat-service-client";
import { requireCobranzasModuleAccess } from "@/lib/cobranzas/cobranzas-auth";
import { hoyAsuncionYmd } from "@/lib/cobranzas/cobranzas-data";
import { DIA_CORTE, aplicarBloqueos, evaluarMora, modoBloqueoMora, notificarMora, sumarDias, textoAvisoBloqueo } from "@/lib/cobranzas/bloqueo-mora";
import { esRolAdminEmpresaOGlobal } from "@/lib/auth/rol-empresa";
import { errorResponse, successResponse } from "@/lib/api/response";

/**
 * GET — pantalla "Bloqueos por falta de pago": a quién le toca hoy, quién cae mañana,
 * quién sigue cubierto y las últimas corridas. Solo lectura.
 */
export async function GET(request: Request) {
  const auth = await requireCobranzasModuleAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });

  try {
    const sb = await getChatServiceClientForEmpresa(auth.empresaId);
    const hoy = hoyAsuncionYmd(new Date());
    const [evHoy, evManana, corridas] = await Promise.all([
      evaluarMora(sb, auth.empresaId, hoy),
      evaluarMora(sb, auth.empresaId, sumarDias(hoy, 1)),
      sb
        .from("bloqueo_mora_corridas")
        .select("id, fecha, tipo, modo, detalle, created_at")
        .eq("empresa_id", auth.empresaId)
        .order("created_at", { ascending: false })
        .limit(20),
    ]);
    const caenHoy = new Set(evHoy.caen.map((c) => c.cliente_id));
    return NextResponse.json(
      successResponse({
        hoy,
        modo: modoBloqueoMora(),
        dia_corte: DIA_CORTE,
        caen_hoy: evHoy.caen,
        caen_manana: evManana.caen.filter((c) => !caenHoy.has(c.cliente_id)),
        cubiertos: evHoy.cubiertos,
        corridas: corridas.error ? [] : (corridas.data ?? []),
      })
    );
  } catch (e) {
    return NextResponse.json(errorResponse(e instanceof Error ? e.message : "Error"), { status: 500 });
  }
}

/**
 * POST — bloqueo MANUAL desde Cobranzas → Recordatorios: bloquea ahora a quienes hoy les
 * corresponde según las mismas reglas del bloqueo automático (`evaluarMora`). No agrega a
 * nadie: solo se bloquea a los clientes que el usuario vio y confirmó (`cliente_ids`) Y que
 * la evaluación de hoy marca como bloqueables. Quedan como bloqueo automático, así que se
 * levantan solos al pagar o al cargar una promesa. Solo administradores.
 * Bloquea de verdad aunque `BLOQUEO_MORA_MODO` esté en simulación (es una acción explícita).
 */
export async function POST(request: Request) {
  const auth = await requireCobranzasModuleAccess(request);
  if (!auth.ok) return NextResponse.json(errorResponse(auth.message), { status: auth.status });
  if (!esRolAdminEmpresaOGlobal(auth.rol)) {
    return NextResponse.json(errorResponse("Solo un administrador puede bloquear sistemas."), { status: 403 });
  }
  let body: { confirmar?: unknown; cliente_ids?: unknown };
  try {
    body = (await request.json()) as { confirmar?: unknown; cliente_ids?: unknown };
  } catch {
    return NextResponse.json(errorResponse("Body JSON inválido"), { status: 400 });
  }
  const ids = new Set(Array.isArray(body.cliente_ids) ? body.cliente_ids.filter((x): x is string => typeof x === "string") : []);
  if (body.confirmar !== true || ids.size === 0) {
    return NextResponse.json(errorResponse("Falta la confirmación o la lista de clientes."), { status: 400 });
  }
  try {
    const sb = await getChatServiceClientForEmpresa(auth.empresaId);
    const hoy = hoyAsuncionYmd(new Date());
    const ev = await evaluarMora(sb, auth.empresaId, hoy);
    const candidatos = ev.caen.filter((c) => c.accion === "bloquear" && ids.has(c.cliente_id));
    const hechos = await aplicarBloqueos(sb, auth.empresaId, candidatos);
    console.log("[bloqueo-mora] bloqueo manual", { usuario: auth.usuarioCatalogId, pedidos: ids.size, bloqueados: hechos.map((c) => c.cliente) });
    if (hechos.length) {
      const t = textoAvisoBloqueo(hechos, [], "activo");
      await notificarMora(sb, auth.empresaId, "activo", { titulo: t.titulo, cuerpo: `Bloqueo manual desde Cobranzas. ${t.cuerpo}`, fecha: hoy });
    }
    return NextResponse.json(
      successResponse({
        bloqueados: hechos.map((c) => c.cliente),
        no_bloqueados: candidatos.filter((c) => !hechos.includes(c)).map((c) => c.cliente),
      })
    );
  } catch (e) {
    return NextResponse.json(errorResponse(e instanceof Error ? e.message : "Error"), { status: 500 });
  }
}
