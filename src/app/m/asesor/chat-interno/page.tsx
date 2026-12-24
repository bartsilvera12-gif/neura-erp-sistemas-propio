"use client";

import Link from "next/link";
import ChatInternoClient from "@/app/dashboard/chat-interno/ChatInternoClient";
import { useAppCompleta } from "@/shared/hooks/useAppCompleta";
import AsesorTabBar from "../AsesorTabBar";

/**
 * Chat interno dentro de la app. Es el mismo componente del ERP en su modo `mobile`; el
 * permiso del módulo lo sigue decidiendo `/api/chat-interno/*`.
 *
 * El chat calcula su alto hasta el borde inferior de la ventana, sin contar la barra de
 * pestañas: por eso acá se le impone el alto del contenedor.
 */
export default function MAsesorChatInternoPage() {
  const { appCompleta } = useAppCompleta();

  return (
    <div className="flex h-svh min-h-0 flex-col bg-slate-50">
      <div className="shrink-0 bg-[#3F8E91]" style={{ height: "env(safe-area-inset-top)" }} />
      <main className="min-h-0 flex-1 overflow-hidden p-2 [&>div]:!h-full [&>div]:!min-h-0">
        {appCompleta === null ? (
          <p className="p-6 text-center text-sm text-slate-400 animate-pulse">Cargando…</p>
        ) : appCompleta ? (
          <ChatInternoClient mobile />
        ) : (
          <p className="p-6 text-center text-sm text-slate-500">
            Tu usuario no tiene habilitada esta vista.
            <Link href="/m/asesor" className="mt-3 block text-[#3F8E91] underline">
              Volver a mis conversaciones
            </Link>
          </p>
        )}
      </main>
      <AsesorTabBar />
    </div>
  );
}
