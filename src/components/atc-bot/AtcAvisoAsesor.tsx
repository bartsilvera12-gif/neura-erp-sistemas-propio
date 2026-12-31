"use client";

/**
 * Ventanita que le salta al asesor cuando el bot de ATC pide ayuda con un cliente.
 * Sale aunque esté mirando el ERP (en otra pantalla), y además como aviso del sistema
 * operativo si el navegador está minimizado o en otra pestaña.
 *
 * La dispara la campanita con el evento "neura:atc-pide-asesor".
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";
import { AlertTriangle, X } from "lucide-react";
import { NoraIcon as Bot } from "@/components/atc-bot/NoraIcon";

export const EVENTO_ATC_PIDE_ASESOR = "neura:atc-pide-asesor";
/** La campanita manda, en cada consulta, los ids de avisos de ATC que siguen sin leer. */
export const EVENTO_ATC_AVISOS_VIGENTES = "neura:atc-avisos-vigentes";
/** La bandeja avisa qué conversación se abrió (por el aviso o a mano). */
export const EVENTO_CONVERSACION_ABIERTA = "neura:conversacion-abierta";
/** Canal entre pestañas del mismo navegador: al abrir el aviso en una, se cierra en todas. */
const CANAL = "neura-atc-avisos";

function canal(): BroadcastChannel | null {
  try {
    return typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(CANAL) : null;
  } catch {
    return null;
  }
}

function marcarLeidas(ids: string[]) {
  if (!ids.length) return;
  void fetchWithSupabaseSession("/api/notificaciones/marcar-leidas", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  }).catch(() => {});
}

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
  const avisosRef = useRef<AvisoAtc[]>([]);
  avisosRef.current = avisos;
  const canalRef = useRef<BroadcastChannel | null>(null);

  /** Saca avisos de esta pestaña (sin marcar nada). */
  const quitar = useCallback((ids: string[]) => {
    if (!ids.length) return;
    setAvisos((prev) => prev.filter((x) => !ids.includes(x.id)));
  }, []);

  /** Los da por atendidos: los marca leídos, los saca acá y en las otras pestañas. */
  const atender = useCallback(
    (ids: string[]) => {
      if (!ids.length) return;
      quitar(ids);
      marcarLeidas(ids);
      try {
        canalRef.current?.postMessage({ cerrar: ids });
      } catch {
        /* ignore */
      }
    },
    [quitar]
  );

  useEffect(() => {
    const c = canal();
    canalRef.current = c;
    if (!c) return;
    c.onmessage = (e: MessageEvent<{ cerrar?: string[] }>) => {
      if (Array.isArray(e.data?.cerrar)) quitar(e.data.cerrar);
    };
    return () => {
      c.close();
      canalRef.current = null;
    };
  }, [quitar]);

  // Lo que ya se leyó (en otra pestaña, otro equipo o desde la campanita) deja de mostrarse.
  useEffect(() => {
    const onVigentes = (e: Event) => {
      const vigentes = (e as CustomEvent<{ ids?: string[] }>).detail?.ids;
      if (!Array.isArray(vigentes)) return;
      quitar(avisosRef.current.filter((a) => !vigentes.includes(a.id)).map((a) => a.id));
    };
    window.addEventListener(EVENTO_ATC_AVISOS_VIGENTES, onVigentes);
    return () => window.removeEventListener(EVENTO_ATC_AVISOS_VIGENTES, onVigentes);
  }, [quitar]);

  // Abrieron esa conversación en la bandeja (por el aviso o a mano): el aviso queda atendido.
  useEffect(() => {
    const onAbierta = (e: Event) => {
      const id = (e as CustomEvent<{ id?: string }>).detail?.id;
      if (!id) return;
      atender(avisosRef.current.filter((a) => a.conversationId === id).map((a) => a.id));
    };
    window.addEventListener(EVENTO_CONVERSACION_ABIERTA, onAbierta);
    return () => window.removeEventListener(EVENTO_CONVERSACION_ABIERTA, onAbierta);
  }, [atender]);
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
            <button
              type="button"
              onClick={() => atender([a.id])}
              className="-mr-1 -mt-1 shrink-0 rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label="Cerrar aviso"
              title="Cerrar"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => {
              // Queda leída y se cierra en todas las pestañas: no vuelve a salir al recargar.
              atender([a.id]);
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
