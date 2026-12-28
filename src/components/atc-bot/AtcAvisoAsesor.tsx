"use client";

/**
 * Ventanita que le salta al asesor cuando el bot de ATC pide ayuda con un cliente.
 * Sale aunque esté mirando el ERP (en otra pantalla), y además como aviso del sistema
 * operativo si el navegador está minimizado o en otra pestaña.
 *
 * La dispara la campanita con el evento "neura:atc-pide-asesor".
 */
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";
import { AlertTriangle, Bot } from "lucide-react";

export const EVENTO_ATC_PIDE_ASESOR = "neura:atc-pide-asesor";

export type AvisoAtc = {
  id: string;
  titulo: string;
  cuerpo: string;
  conversationId: string | null;
  urgente: boolean;
  motivo: string | null;
};

function avisoDelSistema(a: AvisoAtc, abrir: () => void) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  // Siempre como aviso del sistema (no sólo la campanita), aunque el ERP esté a la vista.
  if (Notification.permission !== "granted") return;
  try {
    const n = new Notification(a.titulo, { body: a.cuerpo, icon: "/icon.png", tag: `atc-${a.conversationId ?? a.id}`, requireInteraction: a.urgente });
    n.onclick = () => {
      window.focus();
      abrir();
      n.close();
    };
  } catch {
    /* ignore */
  }
}

export default function AtcAvisoAsesor() {
  const router = useRouter();
  const [avisos, setAvisos] = useState<AvisoAtc[]>([]);
  const irA = useCallback(
    (id: string | null) => {
      if (id && window.location.pathname === "/dashboard/conversaciones") {
        window.dispatchEvent(new CustomEvent("neura:abrir-conversacion", { detail: { id } }));
        return;
      }
      router.push(id ? `/dashboard/conversaciones?c=${id}` : "/dashboard/conversaciones");
    },
    [router]
  );

  useEffect(() => {
    const onAviso = (e: Event) => {
      const a = (e as CustomEvent<AvisoAtc>).detail;
      if (!a?.id) return;
      setAvisos((prev) => (prev.some((x) => x.id === a.id) ? prev : [a, ...prev]));
      avisoDelSistema(a, () => irA(a.conversationId));
    };
    window.addEventListener(EVENTO_ATC_PIDE_ASESOR, onAviso);
    return () => window.removeEventListener(EVENTO_ATC_PIDE_ASESOR, onAviso);
  }, [irA]);

  if (!avisos.length || typeof document === "undefined") return null;
  const cerrar = (id: string) => setAvisos((prev) => prev.filter((x) => x.id !== id));

  // Portal al body: el encabezado tiene estilos que encierran a los "fixed".
  return createPortal(
    <div className="fixed bottom-5 right-5 z-[100] flex w-[340px] flex-col gap-2">
      {avisos.map((a) => (
        <div
          key={a.id}
          role="alert"
          className={`rounded-2xl border bg-white p-3.5 shadow-xl ${a.urgente ? "border-rose-300 ring-2 ring-rose-100" : "border-indigo-200"}`}
        >
          <div className="flex items-start gap-2.5">
            <span
              className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                a.urgente ? "bg-rose-100 text-rose-600" : "bg-indigo-100 text-indigo-600"
              }`}
            >
              {a.urgente ? <AlertTriangle className="h-4 w-4" /> : <Bot className="h-4 w-4" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-slate-900">{a.titulo}</p>
              <p className="mt-0.5 line-clamp-3 text-xs text-slate-600">{a.cuerpo}</p>
              {a.motivo ? <p className="mt-1 text-[11px] text-slate-400">Motivo: {a.motivo}</p> : null}
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              cerrar(a.id);
              // Queda leída: no vuelve a salir al recargar.
              void fetchWithSupabaseSession("/api/notificaciones/marcar-leidas", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ ids: [a.id] }),
              }).catch(() => {});
              irA(a.conversationId);
            }}
            className={`mt-2.5 w-full rounded-xl py-1.5 text-xs font-semibold text-white ${a.urgente ? "bg-rose-600 hover:bg-rose-700" : "bg-indigo-600 hover:bg-indigo-700"}`}
          >
            Abrir conversación
          </button>
        </div>
      ))}
    </div>,
    document.body
  );
}
