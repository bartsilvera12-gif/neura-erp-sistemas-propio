import { NextResponse } from "next/server";
import { successResponse, errorResponse } from "@/lib/api/response";
import { createServiceRoleClient } from "@/lib/supabase/service-admin";
import {
  etiquetaDeAdjuntos,
  firmarAdjuntos,
  nombreVisible,
  requireChatInterno,
  respuestaAuth,
  type ChatAdjunto,
} from "@/lib/chat-interno/core";

export const runtime = "nodejs";

const PAGINA = 80;

/**
 * GET — mensajes de cualquier conversación de la empresa, con el permiso `chat_supervision`.
 *
 * Solo lectura: no actualiza `ultima_lectura_at` (nadie ve un "leído" de más) ni
 * suma al administrador como miembro. Paginado hacia atrás con `antes_de`.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await requireChatInterno(request);
  if (!auth.ok) return respuestaAuth(auth);
  if (!auth.puedeSupervisar) {
    return NextResponse.json(errorResponse("No tenés permiso para ver todas las conversaciones"), { status: 403 });
  }
  const { sb, empresaId } = auth;
  const { id: salaId } = await params;

  try {
    // La sala tiene que ser de la misma empresa: el id solo no alcanza.
    const { data: sala } = await sb
      .from("chat_interno_salas")
      .select("id")
      .eq("id", salaId)
      .eq("empresa_id", empresaId)
      .maybeSingle();
    if (!sala) return NextResponse.json(errorResponse("Conversación no encontrada"), { status: 404 });

    const antesDe = new URL(request.url).searchParams.get("antes_de");
    let q = sb
      .from("chat_interno_mensajes")
      .select("id, usuario_id, texto, adjuntos, created_at, editado_at, eliminado_at, responde_a")
      .eq("sala_id", salaId)
      .order("created_at", { ascending: false })
      .limit(PAGINA);
    if (antesDe) q = q.lt("created_at", antesDe);
    const { data, error } = await q;
    if (error) return NextResponse.json(errorResponse(error.message), { status: 400 });
    const filas = (data ?? []) as Record<string, unknown>[];

    const citados = [...new Set(filas.map((m) => m.responde_a).filter((x): x is string => typeof x === "string"))];
    const { data: originales } = citados.length
      ? await sb.from("chat_interno_mensajes").select("id, usuario_id, texto, adjuntos, eliminado_at").in("id", citados)
      : { data: [] as unknown[] };

    const ids = [
      ...new Set(
        [...filas, ...((originales ?? []) as Record<string, unknown>[])]
          .map((m) => m.usuario_id)
          .filter((x): x is string => typeof x === "string" && !!x)
      ),
    ];
    const catalog = createServiceRoleClient();
    const { data: usuarios } = ids.length
      ? await catalog.from("usuarios").select("id, nombre, nombre_chat").in("id", ids)
      : { data: [] as unknown[] };
    const nombreDe = new Map(
      ((usuarios ?? []) as { id: string; nombre: string | null; nombre_chat: string | null }[]).map((u) => [
        u.id,
        nombreVisible(u),
      ])
    );
    const urls = await firmarAdjuntos(sb, filas as { adjuntos?: unknown }[]);
    const citaDe = new Map(
      ((originales ?? []) as Record<string, unknown>[]).map((o) => [
        String(o.id),
        {
          autor: o.usuario_id ? nombreDe.get(String(o.usuario_id)) ?? "—" : "—",
          texto: o.eliminado_at
            ? null
            : ((o.texto as string | null) ?? "").trim() ||
              etiquetaDeAdjuntos(Array.isArray(o.adjuntos) ? (o.adjuntos as unknown[]) : []) ||
              null,
        },
      ])
    );

    const mensajes = filas
      .map((m) => {
        const borrado = m.eliminado_at != null;
        const adjuntos = Array.isArray(m.adjuntos) ? (m.adjuntos as ChatAdjunto[]) : [];
        return {
          id: String(m.id),
          autor: m.usuario_id ? nombreDe.get(String(m.usuario_id)) ?? "—" : "—",
          texto: borrado ? null : ((m.texto as string | null) ?? null),
          adjuntos: borrado ? [] : adjuntos.map((a) => ({ ...a, url: urls.get(a.path) ?? null })),
          created_at: String(m.created_at),
          editado: m.editado_at != null,
          eliminado: borrado,
          cita: m.responde_a ? citaDe.get(String(m.responde_a)) ?? null : null,
        };
      })
      .reverse();

    return NextResponse.json(successResponse({ mensajes, hay_mas: filas.length === PAGINA }));
  } catch (e) {
    return NextResponse.json(
      errorResponse(e instanceof Error ? e.message : "No se pudieron cargar los mensajes"),
      { status: 500 }
    );
  }
}
