import { NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { createServiceRoleClient } from "@/lib/supabase/service-admin";
import {
  etiquetaDeAdjuntos,
  nombreVisible,
  requireChatInterno,
  respuestaAuth,
} from "@/lib/chat-interno/core";

export const runtime = "nodejs";

/**
 * GET — TODAS las conversaciones de la empresa, para quien tenga el permiso `chat_supervision`.
 *
 * Es una vista de supervisión y es de solo lectura: no hay POST, no se marca
 * nada como leído y el administrador no pasa a ser miembro de ninguna sala.
 * Incluye las conversaciones que ya existían antes de esta función.
 */
export async function GET(request: Request) {
  const auth = await requireChatInterno(request);
  if (!auth.ok) return respuestaAuth(auth);
  if (!auth.puedeSupervisar) {
    return NextResponse.json(errorResponse("No tenés permiso para ver todas las conversaciones"), { status: 403 });
  }
  const { sb, empresaId } = auth;
  // El chat pregunta si mostrar el botón: alcanza con saber que tiene el permiso.
  if (new URL(request.url).searchParams.get("check") === "1") {
    return NextResponse.json(successResponse({ admin: true }));
  }

  try {
    const { data: salas, error } = await sb
      .from("chat_interno_salas")
      .select("id, tipo, nombre, ultimo_mensaje_at, created_at")
      .eq("empresa_id", empresaId)
      .order("ultimo_mensaje_at", { ascending: false, nullsFirst: false })
      .limit(1000);
    if (error) return NextResponse.json(errorResponse(error.message), { status: 400 });
    const filasSalas = (salas ?? []) as {
      id: string;
      tipo: string | null;
      nombre: string | null;
      ultimo_mensaje_at: string | null;
      created_at: string | null;
    }[];
    if (filasSalas.length === 0) return NextResponse.json(successResponse({ salas: [] }));

    const ids = filasSalas.map((s) => s.id);
    const { data: miembros } = await sb
      .from("chat_interno_miembros")
      .select("sala_id, usuario_id")
      .in("sala_id", ids);
    const porSala = new Map<string, string[]>();
    for (const m of (miembros ?? []) as { sala_id: string; usuario_id: string }[]) {
      porSala.set(m.sala_id, [...(porSala.get(m.sala_id) ?? []), m.usuario_id]);
    }

    const idsUsuarios = [...new Set(((miembros ?? []) as { usuario_id: string }[]).map((m) => m.usuario_id))];
    const catalog = createServiceRoleClient();
    const { data: usuarios } = idsUsuarios.length
      ? await catalog.from("usuarios").select("id, nombre, nombre_chat").in("id", idsUsuarios)
      : { data: [] as unknown[] };
    const nombreDe = new Map(
      ((usuarios ?? []) as { id: string; nombre: string | null; nombre_chat: string | null }[]).map((u) => [
        u.id,
        nombreVisible(u),
      ])
    );

    // La vista previa: el último mensaje de cada sala, en una sola consulta por sala
    // sería lento con cientos de salas; se trae una ventana y se toma el primero de cada una.
    const { data: ultimos } = await sb
      .from("chat_interno_mensajes")
      .select("sala_id, texto, adjuntos, usuario_id, created_at")
      .in("sala_id", ids.slice(0, 300))
      .is("eliminado_at", null)
      .order("created_at", { ascending: false })
      .limit(1500);
    const ultimoDe = new Map<string, { texto: string | null; adjuntos: unknown; usuario_id: string | null }>();
    for (const m of (ultimos ?? []) as { sala_id: string; texto: string | null; adjuntos: unknown; usuario_id: string | null }[]) {
      if (!ultimoDe.has(m.sala_id)) ultimoDe.set(m.sala_id, m);
    }

    const salida = filasSalas.map((s) => {
      const integrantes = (porSala.get(s.id) ?? []).map((u) => nombreDe.get(u) ?? "—");
      const tipo = s.tipo ?? "grupo";
      const ultimo = ultimoDe.get(s.id);
      const adj = Array.isArray(ultimo?.adjuntos) ? (ultimo?.adjuntos as unknown[]) : [];
      return {
        id: s.id,
        tipo,
        // Un directo no tiene nombre propio: se nombra con las dos personas.
        nombre: tipo === "directo" ? integrantes.join(" ↔ ") || "Conversación" : s.nombre ?? "Grupo",
        miembros_nombres: integrantes,
        ultimo_mensaje_at: s.ultimo_mensaje_at ?? s.created_at ?? null,
        vista_previa: ultimo ? (ultimo.texto ?? "").trim() || etiquetaDeAdjuntos(adj) : "",
        vista_previa_autor: ultimo?.usuario_id ? nombreDe.get(ultimo.usuario_id) ?? "" : "",
      };
    });

    return NextResponse.json(successResponse({ salas: salida }));
  } catch (e) {
    return NextResponse.json(
      errorResponse(e instanceof Error ? e.message : "No se pudieron cargar las conversaciones"),
      { status: 500 }
    );
  }
}
