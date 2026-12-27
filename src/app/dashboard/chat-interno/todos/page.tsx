"use client";

/**
 * Todos los chats — vista de supervisión para administradores.
 *
 * Solo lectura: no se puede escribir ni reaccionar, no marca nada como leído y
 * el administrador no aparece como miembro de las conversaciones que abre.
 * Muestra todas las conversaciones de la empresa, también las anteriores.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Eye, FileText, Search, Users } from "lucide-react";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";

type SalaSup = {
  id: string;
  tipo: string;
  nombre: string;
  miembros_nombres: string[];
  ultimo_mensaje_at: string | null;
  vista_previa: string;
  vista_previa_autor: string;
};

type AdjuntoSup = {
  path: string;
  nombre: string;
  mime_type: string;
  clase: "audio" | "imagen" | "video" | "archivo";
  url: string | null;
};

type MensajeSup = {
  id: string;
  autor: string;
  texto: string | null;
  adjuntos: AdjuntoSup[];
  created_at: string;
  editado: boolean;
  eliminado: boolean;
  cita: { autor: string; texto: string | null } | null;
};

const fmtFecha = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const hoy = new Date();
  const mismoDia = d.toDateString() === hoy.toDateString();
  return mismoDia
    ? d.toLocaleTimeString("es-PY", { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString("es-PY", { day: "2-digit", month: "2-digit", year: "2-digit" });
};

const fmtHora = (iso: string) =>
  new Date(iso).toLocaleString("es-PY", {
    day: "2-digit",
    month: "2-digit",
    year: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });

function Adjunto({ a }: { a: AdjuntoSup }) {
  if (!a.url) return <span className="text-[12px] text-slate-400">📎 {a.nombre} (no disponible)</span>;
  if (a.clase === "imagen")
    return (
      <a href={a.url} target="_blank" rel="noreferrer" className="block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={a.url} alt={a.nombre} className="max-h-64 max-w-full rounded-lg border border-slate-200" />
      </a>
    );
  if (a.clase === "audio") return <audio controls src={a.url} className="w-64 max-w-full" />;
  if (a.clase === "video") return <video controls src={a.url} className="max-h-64 max-w-full rounded-lg" />;
  return (
    <a
      href={a.url}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[12.5px] text-[#2F6E71] hover:bg-slate-100"
    >
      <FileText className="h-3.5 w-3.5" /> {a.nombre}
    </a>
  );
}

export default function TodosLosChatsPage() {
  const [salas, setSalas] = useState<SalaSup[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filtro, setFiltro] = useState("");
  const [abierta, setAbierta] = useState<SalaSup | null>(null);
  const [mensajes, setMensajes] = useState<MensajeSup[]>([]);
  const [hayMas, setHayMas] = useState(false);
  const [cargandoMsgs, setCargandoMsgs] = useState(false);
  const fondo = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    (async () => {
      try {
        const r = await fetchWithSupabaseSession("/api/chat-interno/supervision");
        const j = await r.json().catch(() => null);
        if (!r.ok || !j?.success) throw new Error(j?.error ?? "No se pudieron cargar las conversaciones");
        setSalas(j.data.salas ?? []);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Error");
      } finally {
        setCargando(false);
      }
    })();
  }, []);

  const abrir = useCallback(async (s: SalaSup) => {
    setAbierta(s);
    setMensajes([]);
    setHayMas(false);
    setCargandoMsgs(true);
    try {
      const r = await fetchWithSupabaseSession(`/api/chat-interno/supervision/${s.id}`);
      const j = await r.json().catch(() => null);
      if (!r.ok || !j?.success) throw new Error(j?.error ?? "No se pudieron cargar los mensajes");
      setMensajes(j.data.mensajes ?? []);
      setHayMas(!!j.data.hay_mas);
      requestAnimationFrame(() => fondo.current?.scrollIntoView());
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setCargandoMsgs(false);
    }
  }, []);

  const verAnteriores = useCallback(async () => {
    if (!abierta || mensajes.length === 0) return;
    setCargandoMsgs(true);
    try {
      const antes = encodeURIComponent(mensajes[0].created_at);
      const r = await fetchWithSupabaseSession(`/api/chat-interno/supervision/${abierta.id}?antes_de=${antes}`);
      const j = await r.json().catch(() => null);
      if (r.ok && j?.success) {
        setMensajes((prev) => [...(j.data.mensajes ?? []), ...prev]);
        setHayMas(!!j.data.hay_mas);
      }
    } finally {
      setCargandoMsgs(false);
    }
  }, [abierta, mensajes]);

  const visibles = useMemo(() => {
    const f = filtro.trim().toLowerCase();
    if (!f) return salas;
    return salas.filter(
      (s) => s.nombre.toLowerCase().includes(f) || s.miembros_nombres.some((n) => n.toLowerCase().includes(f))
    );
  }, [salas, filtro]);

  return (
    <div className="flex h-[calc(100vh-6rem)] min-h-[420px] gap-3 p-3">
      <aside
        className={`${abierta ? "hidden md:flex" : "flex"} w-full flex-col overflow-hidden rounded-2xl border border-[#4FAEB2]/20 bg-white md:w-[21rem] md:shrink-0`}
      >
        <div className="flex items-center gap-2 border-b border-[#4FAEB2]/15 px-3 py-2.5">
          <a
            href="/dashboard/chat-interno"
            title="Volver al chat"
            className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100"
          >
            <ArrowLeft className="h-4 w-4" />
          </a>
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-[13.5px] font-semibold text-slate-800">
              <Eye className="h-4 w-4 text-[#2F6E71]" /> Todos los chats
            </p>
            <p className="text-[11px] text-slate-400">Solo lectura · {salas.length} conversaciones</p>
          </div>
        </div>
        <div className="border-b border-[#4FAEB2]/10 px-3 py-2">
          <div className="flex items-center gap-2 rounded-xl bg-slate-50 px-2.5 py-1.5">
            <Search className="h-3.5 w-3.5 text-slate-400" />
            <input
              value={filtro}
              onChange={(e) => setFiltro(e.target.value)}
              placeholder="Buscar por persona o grupo"
              className="w-full bg-transparent text-[13px] outline-none"
            />
          </div>
        </div>
        <div className="flex-1 overflow-y-auto">
          {cargando ? <p className="p-4 text-[13px] text-slate-400">Cargando…</p> : null}
          {error && !abierta ? <p className="p-4 text-[13px] text-red-500">{error}</p> : null}
          {!cargando && !error && visibles.length === 0 ? (
            <p className="p-4 text-[13px] text-slate-400">No hay conversaciones.</p>
          ) : null}
          {visibles.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => abrir(s)}
              className={`flex w-full items-start gap-2.5 border-b border-slate-100 px-3 py-2.5 text-left hover:bg-[#4FAEB2]/5 ${
                abierta?.id === s.id ? "bg-[#4FAEB2]/10" : ""
              }`}
            >
              <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#4FAEB2]/15 text-[#2F6E71]">
                {s.tipo === "directo" ? "💬" : <Users className="h-4 w-4" />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-baseline justify-between gap-2">
                  <span className="truncate text-[13px] font-semibold text-slate-800">{s.nombre}</span>
                  <span className="shrink-0 text-[10.5px] text-slate-400">{fmtFecha(s.ultimo_mensaje_at)}</span>
                </span>
                <span className="block truncate text-[12px] text-slate-500">
                  {s.vista_previa
                    ? `${s.vista_previa_autor ? `${s.vista_previa_autor}: ` : ""}${s.vista_previa}`
                    : s.tipo === "directo"
                      ? "Sin mensajes"
                      : `${s.miembros_nombres.length} miembros`}
                </span>
              </span>
            </button>
          ))}
        </div>
      </aside>

      <section
        className={`${abierta ? "flex" : "hidden md:flex"} min-w-0 flex-1 flex-col overflow-hidden rounded-2xl border border-[#4FAEB2]/20 bg-white`}
      >
        {!abierta ? (
          <div className="flex flex-1 items-center justify-center p-6 text-center text-[13px] text-slate-400">
            Elegí una conversación para leerla.
          </div>
        ) : (
          <>
            <div className="flex items-center gap-2 border-b border-[#4FAEB2]/15 px-3 py-2.5">
              <button
                type="button"
                onClick={() => setAbierta(null)}
                className="flex h-8 w-8 items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 md:hidden"
                aria-label="Volver a la lista"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[13.5px] font-semibold text-slate-800">{abierta.nombre}</p>
                <p className="truncate text-[11px] text-slate-400">{abierta.miembros_nombres.join(", ")}</p>
              </div>
              <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] text-slate-500">
                Solo lectura
              </span>
            </div>
            <div className="flex-1 space-y-2 overflow-y-auto bg-[#F6FAFA] px-3 py-3">
              {hayMas ? (
                <div className="text-center">
                  <button
                    type="button"
                    onClick={verAnteriores}
                    disabled={cargandoMsgs}
                    className="rounded-full border border-slate-200 bg-white px-3 py-1 text-[12px] text-slate-600 hover:bg-slate-50"
                  >
                    {cargandoMsgs ? "Cargando…" : "Ver mensajes anteriores"}
                  </button>
                </div>
              ) : null}
              {cargandoMsgs && mensajes.length === 0 ? (
                <p className="text-center text-[13px] text-slate-400">Cargando…</p>
              ) : null}
              {!cargandoMsgs && mensajes.length === 0 ? (
                <p className="text-center text-[13px] text-slate-400">Esta conversación no tiene mensajes.</p>
              ) : null}
              {mensajes.map((m) => (
                <div key={m.id} className="max-w-[85%] rounded-xl border border-slate-200 bg-white px-3 py-2 shadow-sm">
                  <p className="mb-0.5 text-[11.5px] font-semibold text-[#2F6E71]">{m.autor}</p>
                  {m.cita ? (
                    <div className="mb-1 rounded-md border-l-2 border-[#4FAEB2] bg-slate-50 px-2 py-1 text-[11.5px] text-slate-500">
                      <span className="font-semibold">{m.cita.autor}</span>: {m.cita.texto ?? "mensaje eliminado"}
                    </div>
                  ) : null}
                  {m.eliminado ? (
                    <p className="text-[12.5px] italic text-slate-400">Mensaje eliminado</p>
                  ) : (
                    <>
                      {m.texto ? (
                        <p className="whitespace-pre-wrap break-words text-[13px] text-slate-700">{m.texto}</p>
                      ) : null}
                      {m.adjuntos.length ? (
                        <div className="mt-1 space-y-1.5">
                          {m.adjuntos.map((a) => (
                            <Adjunto key={a.path} a={a} />
                          ))}
                        </div>
                      ) : null}
                    </>
                  )}
                  <p className="mt-1 text-right text-[10.5px] text-slate-400">
                    {m.editado ? "editado · " : ""}
                    {fmtHora(m.created_at)}
                  </p>
                </div>
              ))}
              <div ref={fondo} />
            </div>
          </>
        )}
      </section>
    </div>
  );
}
