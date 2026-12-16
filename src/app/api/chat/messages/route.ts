import { NextRequest, NextResponse } from "next/server";
import { pgLoadConversationForSend, pgSelectChatMessagesForInboxApi } from "@/lib/chat/chat-send-persist-pg";
import { filterConversationIdsByOmnicanalScope } from "@/lib/chat/omnicanal-scope";
import { puedeVerCierreAjeno } from "@/lib/chat/finalizados-visibilidad";
import { fetchDataSchemaForEmpresaId } from "@/lib/supabase/empresa-data-schema";
import { createServiceRoleClient } from "@/lib/supabase/service-admin";
import { getChatPostgresPool } from "@/lib/supabase/chat-pg-pool";
import { isLikelyUnexposedTenantChatSchema } from "@/lib/supabase/chat-data-schema";
import { getTenantSupabaseFromAuth } from "@/lib/supabase/tenant-api";
import { successResponse, errorResponse } from "@/lib/api/response";
import { API_ERRORS } from "@/lib/api/errors";

/**
 * GET /api/chat/messages?conversation_id=…
 * Historial de mensajes de una conversación de la empresa (service role).
 */
export async function GET(request: NextRequest) {
  try {
    const ctx = await getTenantSupabaseFromAuth(request);
    if (!ctx) {
      return NextResponse.json(errorResponse(API_ERRORS.UNAUTHORIZED), { status: 401 });
    }
    const conversationId = request.nextUrl.searchParams.get("conversation_id")?.trim() ?? "";
    if (!conversationId) {
      return NextResponse.json(errorResponse("conversation_id requerido"), { status: 400 });
    }

    const { supabase, auth } = ctx;
    const usuarioId = (auth.usuarioCatalogId ?? "").trim();

    const dataSchema = await fetchDataSchemaForEmpresaId(auth.empresa_id);
    const pool = getChatPostgresPool();
    const tenantPg = Boolean(pool && isLikelyUnexposedTenantChatSchema(dataSchema));

    if (tenantPg && pool) {
      const conv = await pgLoadConversationForSend(pool, dataSchema, conversationId);
      if (!conv || conv.empresa_id !== auth.empresa_id) {
        return NextResponse.json(errorResponse("Conversación no encontrada"), { status: 404 });
      }

      if (usuarioId) {
        try {
          const catalogSr = createServiceRoleClient();
          const visible = await filterConversationIdsByOmnicanalScope(
            supabase,
            catalogSr,
            auth.empresa_id,
            usuarioId,
            [conversationId]
          );
          if (
            !visible.has(conversationId) &&
            !(await puedeVerCierreAjeno(supabase, auth.empresa_id, usuarioId, conversationId))
          ) {
            return NextResponse.json(errorResponse("Sin acceso a esta conversación"), { status: 403 });
          }
        } catch (e) {
          console.error("[api/chat/messages] validación de alcance omnicanal omitida:", e);
        }
      }

      const rows = await pgSelectChatMessagesForInboxApi(pool, dataSchema, conversationId);
      return NextResponse.json(successResponse(rows));
    }

    const { data: conv, error: cErr } = await supabase
      .from("chat_conversations")
      .select("id")
      .eq("id", conversationId)
      .eq("empresa_id", auth.empresa_id)
      .maybeSingle();

    if (cErr) {
      return NextResponse.json(errorResponse(cErr.message), { status: 400 });
    }
    if (!conv) {
      return NextResponse.json(errorResponse("Conversación no encontrada"), { status: 404 });
    }

    if (usuarioId) {
      try {
        const catalogSr = createServiceRoleClient();
        const visible = await filterConversationIdsByOmnicanalScope(
          supabase,
          catalogSr,
          auth.empresa_id,
          usuarioId,
          [conversationId]
        );
        // Chats cerrados de usuarios que puede ver en Finalizados (solo lectura).
        if (
          !visible.has(conversationId) &&
          !(await puedeVerCierreAjeno(supabase, auth.empresa_id, usuarioId, conversationId))
        ) {
          return NextResponse.json(errorResponse("Sin acceso a esta conversación"), { status: 403 });
        }
      } catch (e) {
        console.error("[api/chat/messages] validación de alcance omnicanal omitida:", e);
      }
    }

    // Traemos los MÁS NUEVOS (DESC + limit) y los devolvemos en orden ascendente (más viejos arriba,
    // como siempre). Sin esto, PostgREST corta en 1000 filas ASC: en conversaciones de +1000 mensajes
    // se veían solo los 1000 MÁS VIEJOS y se ocultaban los recientes. Para conversaciones de menos de
    // 1000 mensajes el resultado es idéntico al anterior (mismo orden, mismos mensajes).
    const { data, error } = await supabase
      .from("chat_messages")
      .select("id, from_me, message_type, content, raw_payload, created_at, whatsapp_delivery_status, wa_message_id, sent_by_user_name, sent_by_user_id")
      .eq("conversation_id", conversationId)
      .order("created_at", { ascending: false })
      .limit(1000);

    if (error) {
      return NextResponse.json(errorResponse(error.message), { status: 400 });
    }
    const ordered = (data ?? []).slice().reverse();
    await usarNombreDeChat(ordered as FilaConAutor[]);
    return NextResponse.json(successResponse(ordered));
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Error";
    return NextResponse.json(errorResponse(msg), { status: 500 });
  }
}

type FilaConAutor = { sent_by_user_id?: string | null; sent_by_user_name?: string | null };

/**
 * El nombre que se muestra en la burbuja de quien envió: el que cada uno eligió para el chat
 * (`usuarios.nombre_chat`, p. ej. "Luján Gomez") en vez del nombre completo del catálogo, que es
 * el que quedó guardado al enviar. `sent_by_user_id` es el usuario de login (auth), no `usuarios.id`. Si no eligió ninguno, queda el guardado. Nunca rompe la lista.
 */
async function usarNombreDeChat(filas: FilaConAutor[]): Promise<void> {
  const ids = [...new Set(filas.map((f) => f.sent_by_user_id).filter((x): x is string => Boolean(x)))];
  if (ids.length === 0) return;
  try {
    const { data } = await createServiceRoleClient()
      .from("usuarios")
      .select("auth_user_id, nombre_chat")
      .in("auth_user_id", ids);
    const porId = new Map<string, string>();
    for (const u of (data ?? []) as { auth_user_id: string | null; nombre_chat: string | null }[]) {
      const n = (u.nombre_chat ?? "").trim();
      if (n && u.auth_user_id) porId.set(u.auth_user_id, n);
    }
    for (const f of filas) {
      const n = f.sent_by_user_id ? porId.get(f.sent_by_user_id) : undefined;
      if (n) f.sent_by_user_name = n;
    }
  } catch {
    /* sin el apodo se muestra el nombre guardado */
  }
}
