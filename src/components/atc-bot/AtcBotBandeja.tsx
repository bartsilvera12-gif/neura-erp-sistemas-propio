"use client";

/**
 * Bot de IA de Atención al Cliente en la bandeja de Conversaciones.
 * Sólo lo ven los agentes de la cola ATC y los admin (el servidor decide con `visible`).
 *
 *  - Modo Asesor / Bot: separa las conversaciones que lleva el bot de las de los asesores.
 *  - Botón en la conversación: "Tomar conversación" (el bot se calla) o "Pasar a Nora".
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Briefcase, Settings2, UserRound } from "lucide-react";
import { NoraIcon as Bot } from "@/components/atc-bot/NoraIcon";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";

export type AtcModo = "pm" | "asesor" | "bot";

export type AtcBotEstado = {
  visible: boolean;
  activo: boolean;
  queueId: string | null;
  /** Cola de project manager, sólo para quien tiene la pestaña PM. */
  pmQueueId: string | null;
  puedeConfigurar: boolean;
  /** Sólo vista PM: chats suyos con mensajes sin leer en cada pestaña. */
  noLeidos: { pm: number; asesor: number } | null;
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
  const [pmQueueId, setPmQueueId] = useState<string | null>(null);
  const [puedeConfigurar, setPuedeConfigurar] = useState(true);
  const [noLeidos, setNoLeidos] = useState<{ pm: number; asesor: number } | null>(null);
  const [modo, setModo] = useState<AtcModo>("asesor");

  const recargar = useCallback(() => {
    if (!habilitado) return;
    fetchWithSupabaseSession("/api/atc-bot/estado", { cache: "no-store" })
      .then((r) => r.json())
      .then((j: { ok?: boolean; visible?: boolean; activo?: boolean; queue_id?: string; bot_ids?: string[]; pm_queue_id?: string | null; puede_configurar?: boolean }) => {
        if (!j?.ok) return;
        setPmQueueId(j.pm_queue_id ?? null);
        setPuedeConfigurar(j.puede_configurar !== false);
        setNoLeidos((j as { no_leidos?: { pm: number; asesor: number } | null }).no_leidos ?? null);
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
    const t = window.setInterval(recargar, 15_000);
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

  return { visible, activo, queueId, pmQueueId, puedeConfigurar, noLeidos, botIds, modo, setModo, recargar, marcar };
}

/** Qué conversaciones entran en la pestaña elegida. */
export function filtrarPorModoAtc<T extends { id: string; queue_id?: string | null }>(atc: AtcBotEstado, lista: T[]): T[] {
  if (atc.modo === "bot") return lista.filter((c) => atc.botIds.has(c.id));
  const humanas = lista.filter((c) => !atc.botIds.has(c.id));
  if (!atc.pmQueueId) return humanas;
  return atc.modo === "pm" ? humanas.filter((c) => c.queue_id === atc.pmQueueId) : humanas.filter((c) => c.queue_id !== atc.pmQueueId);
}

/** Punto rojo de "te escribieron" en una pestaña (vista PM). */
function PuntoRojo({ n }: { n: number }) {
  if (!n) return null;
  return (
    <span className="relative -ml-0.5 -mt-2 flex h-2.5 w-2.5" title={`${n} ${n === 1 ? "chat con mensajes nuevos" : "chats con mensajes nuevos"}`}>
      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-rose-400 opacity-60" />
      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-rose-500" />
    </span>
  );
}

/** Selector Asesor / Bot arriba de la lista. */
export function AtcModoSelector({
  atc,
  total,
  lista,
}: {
  atc: AtcBotEstado;
  total: number;
  /** Todas las conversaciones de la bandeja: para contar cada pestaña. */
  lista?: { id: string; queue_id?: string | null }[];
}) {
  if (!atc.visible) return null;
  // La bandeja se pide filtrada por la pestaña (PM / Nora), así que sólo se sabe el número de la activa.
  void lista;
  const contar = (m: AtcModo) => (m === atc.modo ? total : null);
  const enBot = atc.botIds.size;
  const btn = (activo: boolean) =>
    `inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition ${
      activo ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"
    }`;
  return (
    <div className="flex items-center gap-1.5">
      <div className="flex gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1" title="Atención al Cliente">
        {atc.pmQueueId ? (
          <button type="button" className={btn(atc.modo === "pm")} onClick={() => atc.setModo("pm")}>
            <Briefcase className="h-3.5 w-3.5" /> PM
            <PuntoRojo n={atc.modo !== "pm" ? atc.noLeidos?.pm ?? 0 : 0} />
            {contar("pm") != null ? <span className="text-slate-400">{contar("pm")}</span> : null}
          </button>
        ) : null}
        <button type="button" className={btn(atc.modo === "asesor")} onClick={() => atc.setModo("asesor")}>
          <UserRound className="h-3.5 w-3.5" /> Asesor
          <PuntoRojo n={atc.modo !== "asesor" ? atc.noLeidos?.asesor ?? 0 : 0} />
          {contar("asesor") != null ? <span className="text-slate-400">{contar("asesor")}</span> : null}
        </button>
        <button type="button" className={btn(atc.modo === "bot")} onClick={() => atc.setModo("bot")}>
          <Bot className="h-3.5 w-3.5" /> Nora
          <span className={`rounded-full px-1.5 text-[10px] ${enBot ? "bg-indigo-100 text-indigo-700" : "text-slate-400"}`}>{enBot}</span>
        </button>
      </div>
      {atc.puedeConfigurar ? (
      <Link
        href="/dashboard/conversaciones/bot-atc/configuracion"
        className={`inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold ${
          atc.activo ? "text-emerald-700 hover:bg-emerald-50" : "text-slate-500 hover:bg-slate-100"
        }`}
        title="Configurar y probar a Nora"
      >
        <Settings2 className="h-3.5 w-3.5" />
        Nora {atc.activo ? "encendida" : "apagada"}
      </Link>
      ) : null}
    </div>
  );
}

/** Etiqueta en la fila de la lista. */
export function AtcBadgeBot({ atc, id }: { atc: AtcBotEstado; id: string }) {
  if (!atc.visible || !atc.botIds.has(id)) return null;
  return (
    <span className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-indigo-50 px-1.5 py-px text-[10px] font-semibold text-indigo-600">
      <Bot className="h-3 w-3" /> Nora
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
      title={error ?? (lleva ? "Nora deja de responder y la atendés vos" : "Nora vuelve a responder desde el próximo mensaje del cliente")}
      className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-semibold shadow-sm transition-colors disabled:opacity-50 ${
        lleva
          ? "bg-indigo-600 text-white hover:bg-indigo-700"
          : "border border-indigo-200 bg-white text-indigo-700 hover:bg-indigo-50"
      }`}
    >
      {lleva ? <UserRound className="h-3.5 w-3.5 shrink-0" /> : <Bot className="h-3.5 w-3.5 shrink-0" />}
      {error ? "Reintentar" : lleva ? "Tomar conversación" : "Pasar a Nora"}
    </button>
  );
}
