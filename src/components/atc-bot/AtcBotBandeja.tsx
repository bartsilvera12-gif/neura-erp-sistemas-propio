"use client";

/**
 * Bot de IA de Atención al Cliente en la bandeja de Conversaciones.
 * Sólo lo ven los agentes de la cola ATC y los admin (el servidor decide con `visible`).
 *
 *  - Modo Asesor / Bot: separa las conversaciones que lleva el bot de las de los asesores.
 *  - Botón en la conversación: "Tomar conversación" (el bot se calla) o "Pasar al bot".
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bot, Settings2, UserRound } from "lucide-react";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";

export type AtcModo = "asesor" | "bot";

export type AtcBotEstado = {
  visible: boolean;
  activo: boolean;
  queueId: string | null;
  botIds: Set<string>;
  modo: AtcModo;
  setModo: (m: AtcModo) => void;
  recargar: () => void;
  marcar: (id: string, bot: boolean) => void;
};

const VACIO = new Set<string>();

export function useAtcBot(habilitado: boolean): AtcBotEstado {
  const [visible, setVisible] = useState(false);
  const [activo, setActivo] = useState(false);
  const [queueId, setQueueId] = useState<string | null>(null);
  const [botIds, setBotIds] = useState<Set<string>>(VACIO);
  const [modo, setModo] = useState<AtcModo>("asesor");

  const recargar = useCallback(() => {
    if (!habilitado) return;
    fetchWithSupabaseSession("/api/atc-bot/estado", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; visible?: boolean; activo?: boolean; queue_id?: string; bot_ids?: string[] }) => {
        if (!j?.ok) return;
        setVisible(Boolean(j.visible));
        setActivo(Boolean(j.activo));
        setQueueId(j.queue_id ?? null);
        setBotIds(new Set(j.bot_ids ?? []));
      })
      .catch(() => {});
  }, [habilitado]);

  useEffect(() => {
    recargar();
    if (!habilitado) return;
    const t = window.setInterval(recargar, 20_000);
    return () => window.clearInterval(t);
  }, [recargar, habilitado]);

  const marcar = useCallback((id: string, bot: boolean) => {
    setBotIds((prev) => {
      const n = new Set(prev);
      if (bot) n.add(id);
      else n.delete(id);
      return n;
    });
  }, []);

  return { visible, activo, queueId, botIds, modo, setModo, recargar, marcar };
}

/** Selector Asesor / Bot arriba de la lista. */
export function AtcModoSelector({ atc, total }: { atc: AtcBotEstado; total: number }) {
  if (!atc.visible) return null;
  const enBot = atc.botIds.size;
  const btn = (activo: boolean) =>
    `inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
      activo ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
    }`;
  return (
    <div className="flex items-center gap-1.5">
      <div className="flex gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1" title="Atención al Cliente">
        <button type="button" className={btn(atc.modo === "asesor")} onClick={() => atc.setModo("asesor")}>
          <UserRound className="h-3.5 w-3.5" /> Asesor
          {atc.modo === "asesor" ? <span className="text-slate-400">{total}</span> : null}
        </button>
        <button type="button" className={btn(atc.modo === "bot")} onClick={() => atc.setModo("bot")}>
          <Bot className="h-3.5 w-3.5" /> Bot
          <span className={`rounded-full px-1.5 text-[10px] ${enBot ? "bg-indigo-100 text-indigo-700" : "text-slate-400"}`}>{enBot}</span>
        </button>
      </div>
      <Link
        href="/dashboard/conversaciones/bot-atc/configuracion"
        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold ${
          atc.activo ? "text-emerald-700 hover:bg-emerald-50" : "text-slate-500 hover:bg-slate-100"
        }`}
        title="Configurar y probar el bot"
      >
        <Settings2 className="h-3.5 w-3.5" />
        Bot {atc.activo ? "encendido" : "apagado"}
      </Link>
    </div>
  );
}

/** Etiqueta en la fila de la lista. */
export function AtcBadgeBot({ atc, id }: { atc: AtcBotEstado; id: string }) {
  if (!atc.visible || !atc.botIds.has(id)) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-indigo-50 px-1.5 py-px text-[10px] font-semibold text-indigo-600">
      <Bot className="h-3 w-3" /> Bot
    </span>
  );
}

/** Botón en el encabezado de la conversación abierta (sólo conversaciones de la cola ATC). */
export function AtcBotonConversacion({
  atc,
  conversationId,
  queueId,
}: {
  atc: AtcBotEstado;
  conversationId: string;
  queueId: string | null;
}) {
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!atc.visible || !queueId || queueId !== atc.queueId) return null;
  const lleva = atc.botIds.has(conversationId);
  // Con el bot apagado no tiene sentido mandarle chats.
  if (!lleva && !atc.activo) return null;

  const cambiar = async () => {
    setOcupado(true);
    setError(null);
    try {
      const r = await fetchWithSupabaseSession(`/api/atc-bot/conversaciones/${conversationId}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modo: lleva ? "asesor" : "bot" }),
      });
      const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!r.ok || !j.ok) throw new Error(j.error ?? `Error ${r.status}`);
      atc.marcar(conversationId, !lleva);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setOcupado(false);
    }
  };

  return (
    <button
      type="button"
      disabled={ocupado}
      onClick={() => void cambiar()}
      title={error ?? (lleva ? "El bot deja de responder y la atendés vos" : "El bot vuelve a responder desde el próximo mensaje del cliente")}
      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-semibold shadow-sm transition-colors disabled:opacity-50 ${
        lleva
          ? "bg-indigo-600 text-white hover:bg-indigo-700"
          : "border border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-50"
      }`}
    >
      {lleva ? <UserRound className="h-3.5 w-3.5 shrink-0" /> : <Bot className="h-3.5 w-3.5 shrink-0" />}
      {error ? "Reintentar" : lleva ? "Tomar conversación" : "Pasar al bot"}
    </button>
  );
}
