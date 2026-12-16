"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";
import { CapaModal, ALTO_MAX_MODAL } from "@/erp2/components/CapaModal";
import { FancySelect } from "@/app/dashboard/proyectos/components/FancySelect";
import { coincideTokens, tokenizarBusqueda } from "@/lib/proyectos/busqueda";

/**
 * Ventana para traer el contexto de una reunión grabada (Fireflies) al campo
 * "Comentarios". Es un atajo OPCIONAL: el comercial sigue pudiendo escribir a
 * mano (llamada, visita al local, WhatsApp). Nada se carga sin que lo vea: acá
 * elige la reunión, mira la vista previa y recién ahí el texto pasa al campo,
 * donde lo puede editar.
 *
 * Cada usuario ve las reuniones de SU canal; los administradores pueden cambiar
 * de canal.
 */

type Canal = { id: string; nombre: string };
type Reunion = {
  id: string;
  titulo: string;
  fecha: string | null;
  duracion_min: number | null;
  resumen: string;
  pendientes: string;
  con_resumen: boolean;
};

export type ReunionElegida = {
  id: string;
  titulo: string;
  /** Texto listo para el comentario. */
  texto: string;
  /** Transcripción completa como .txt (solo si se pidió "Reunión completa"). */
  archivo: File | null;
  /** "14 dic 2026" — para la marca "Tomado de…". */
  fechaCorta: string;
};

type Modo = "clave" | "completa";

const FMT_FECHA = new Intl.DateTimeFormat("es-PY", {
  timeZone: "America/Asuncion",
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
const FMT_CORTA = new Intl.DateTimeFormat("es-PY", {
  timeZone: "America/Asuncion",
  day: "numeric",
  month: "short",
  year: "numeric",
});
const FMT_ARCHIVO = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Asuncion" });

function fechaLarga(iso: string | null): string {
  if (!iso) return "Sin fecha";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "Sin fecha" : FMT_FECHA.format(d).replace(",", " ·");
}
function fechaCorta(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : FMT_CORTA.format(d);
}
function duracion(min: number | null): string {
  if (min == null) return "";
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}

/** Primera idea del resumen, para la lista: el texto entero se ve a la derecha al elegir. */
function recortar(texto: string, max: number): string {
  const limpio = texto.replace(/\s+/g, " ").trim();
  if (limpio.length <= max) return limpio;
  const corte = limpio.slice(0, max);
  const esp = corte.lastIndexOf(" ");
  return `${(esp > max * 0.6 ? corte.slice(0, esp) : corte).replace(/[\s,;:.]+$/, "")}…`;
}

function armarTexto(r: Reunion, modo: Modo, enlace: string): string {
  const cabecera = [`Reunión: ${r.titulo}`, fechaCorta(r.fecha), duracion(r.duracion_min)].filter(Boolean).join(" · ");
  const partes = [cabecera];
  if (r.resumen) partes.push(r.resumen);
  if (r.pendientes) partes.push(`Pendientes:\n${r.pendientes}`);
  if (!r.resumen && !r.pendientes) partes.push("Fireflies no generó resumen de esta reunión.");
  if (modo === "completa") partes.push("La transcripción completa va adjunta.");
  partes.push(`Grabación: ${enlace}`);
  return partes.join("\n\n");
}

function nombreArchivo(r: Reunion): string {
  const base = r.titulo.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 60) || "reunion";
  const d = r.fecha ? new Date(r.fecha) : null;
  const f = d && !Number.isNaN(d.getTime()) ? FMT_ARCHIVO.format(d) : "";
  return `Reunión - ${base}${f ? ` - ${f}` : ""}.txt`;
}

export function ReunionFirefliesModal({
  onClose,
  onUsar,
}: {
  onClose: () => void;
  onUsar: (r: ReunionElegida) => void;
}) {
  const [canales, setCanales] = useState<Canal[]>([]);
  const [canalId, setCanalId] = useState<string | null>(null);
  const [reuniones, setReuniones] = useState<Reunion[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [texto, setTexto] = useState("");
  /** Lo último que se buscó en Fireflies (título + lo conversado). "" = lista normal. */
  const [buscadoEnFireflies, setBuscadoEnFireflies] = useState("");
  const [elegidaId, setElegidaId] = useState<string | null>(null);
  const [modo, setModo] = useState<Modo>("clave");
  /** Transcripciones ya traídas, por reunión ("" = no tiene). Se piden al elegir "Reunión completa". */
  const [transcripciones, setTranscripciones] = useState<Record<string, string>>({});
  const [cargandoTr, setCargandoTr] = useState(false);
  const [errorTr, setErrorTr] = useState<string | null>(null);
  const pedido = useRef(0);
  const [reintento, setReintento] = useState(0);

  const cargar = useCallback(async (canal: string | null, q: string) => {
    const n = ++pedido.current;
    setCargando(true);
    setError(null);
    try {
      const p = new URLSearchParams();
      if (canal) p.set("canal", canal);
      if (q.trim()) p.set("q", q.trim());
      const r = await fetchWithSupabaseSession(`/api/fireflies/reuniones${p.size ? `?${p}` : ""}`, { cache: "no-store" });
      const j = (await r.json().catch(() => null)) as
        | { success?: boolean; error?: string; canales?: Canal[]; canal_id?: string | null; reuniones?: Reunion[] }
        | null;
      if (n !== pedido.current) return;
      if (!r.ok || !j?.success) {
        setError(j?.error ?? "No se pudieron traer las reuniones.");
        setReuniones([]);
        return;
      }
      setCanales(j.canales ?? []);
      setCanalId(j.canal_id ?? null);
      setReuniones(j.reuniones ?? []);
      setBuscadoEnFireflies(q.trim());
    } catch {
      if (n === pedido.current) setError("No se pudieron traer las reuniones. Revisá la conexión.");
    } finally {
      if (n === pedido.current) setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar(null, "");
  }, [cargar]);

  // Filtro al instante sobre lo ya cargado (sin acentos, por palabras y en cualquier orden).
  // Si la lista vino de una búsqueda en Fireflies con ese mismo texto, no se vuelve a filtrar:
  // la coincidencia puede estar en lo conversado, que acá no se tiene.
  const visibles = useMemo(() => {
    if (buscadoEnFireflies && buscadoEnFireflies === texto.trim()) return reuniones;
    const tokens = tokenizarBusqueda(texto);
    if (!tokens.length) return reuniones;
    return reuniones.filter((r) => coincideTokens(tokens, `${r.titulo} ${r.resumen} ${r.pendientes} ${fechaCorta(r.fecha)}`));
  }, [reuniones, texto, buscadoEnFireflies]);

  const elegida = useMemo(() => reuniones.find((r) => r.id === elegidaId) ?? null, [reuniones, elegidaId]);

  function elegir(r: Reunion) {
    setElegidaId(r.id);
    // Sin resumen solo tiene sentido traer la reunión completa.
    setModo(r.con_resumen ? "clave" : "completa");
    setError(null);
    setErrorTr(null);
  }

  const transcripcion = elegidaId != null ? transcripciones[elegidaId] : undefined;

  useEffect(() => {
    if (modo !== "completa" || !elegidaId || transcripciones[elegidaId] !== undefined) return;
    let cancel = false;
    const id = elegidaId;
    setCargandoTr(true);
    setErrorTr(null);
    (async () => {
      try {
        const r = await fetchWithSupabaseSession(`/api/fireflies/reuniones/${encodeURIComponent(id)}?completa=1`, { cache: "no-store" });
        const j = (await r.json().catch(() => null)) as
          | { success?: boolean; error?: string; data?: { transcripcion?: string } }
          | null;
        if (cancel) return;
        if (!r.ok || !j?.success) setErrorTr(j?.error ?? "No se pudo traer la transcripción.");
        else setTranscripciones((prev) => ({ ...prev, [id]: (j.data?.transcripcion ?? "").trim() }));
      } catch {
        if (!cancel) setErrorTr("No se pudo traer la transcripción. Revisá la conexión.");
      } finally {
        if (!cancel) setCargandoTr(false);
      }
    })();
    return () => {
      cancel = true;
    };
  }, [modo, elegidaId, transcripciones, reintento]);

  function usar() {
    if (!elegida) return;
    const enlace = `https://app.fireflies.ai/view/${elegida.id}`;
    if (modo === "clave") {
      onUsar({ id: elegida.id, titulo: elegida.titulo, texto: armarTexto(elegida, "clave", enlace), archivo: null, fechaCorta: fechaCorta(elegida.fecha) });
      return;
    }
    if (!transcripcion) return;
    const cabecera = [`Reunión: ${elegida.titulo}`, fechaLarga(elegida.fecha), duracion(elegida.duracion_min), enlace].filter(Boolean).join("\n");
    const archivo = new File([`${cabecera}\n\n${"-".repeat(40)}\n\n${transcripcion}\n`], nombreArchivo(elegida), { type: "text/plain" });
    onUsar({ id: elegida.id, titulo: elegida.titulo, texto: armarTexto(elegida, "completa", enlace), archivo, fechaCorta: fechaCorta(elegida.fecha) });
  }

  const completaLista = modo !== "completa" || !!transcripcion;
  const hayTexto = texto.trim().length > 0;
  const yaBuscado = buscadoEnFireflies !== "" && buscadoEnFireflies === texto.trim();

  return (
    // z-[130]: se abre ENCIMA de "Crear proyecto" (z-[100]) y de los demás modales del
    // tablero (hasta z-[120]); con menos queda tapado y parece que el botón no hace nada.
    <CapaModal onClose={onClose} z="z-[130]">
      <div className={`flex w-full max-w-4xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ${ALTO_MAX_MODAL}`}>
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900">Traer de una reunión</h2>
            <p className="mt-0.5 text-xs text-slate-500">Elegí la reunión y qué querés pasar a Comentarios. Después lo podés editar.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className="shrink-0 rounded-lg p-1.5 text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-700"
          >
            <svg xmlns="http://www.w3.org/2000/svg" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>

        <div className="grid min-h-0 flex-1 gap-0 overflow-y-auto md:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] md:overflow-hidden">
          {/* Lista */}
          <div className="flex min-h-0 flex-col border-b border-slate-100 md:border-b-0 md:border-r">
            <div className="shrink-0 space-y-2 px-4 pb-3 pt-4">
              {canales.length > 1 ? (
                <FancySelect
                  ariaLabel="Canal de Fireflies"
                  placeholder="Canal"
                  value={canalId ?? ""}
                  onChange={(v) => {
                    setElegidaId(null);
                    setTexto("");
                    void cargar(v || null, "");
                  }}
                  options={canales.map((c) => ({ value: c.id, label: `Canal: ${c.nombre}` }))}
                />
              ) : null}
              <div className="relative">
                <svg className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" xmlns="http://www.w3.org/2000/svg" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <circle cx="11" cy="11" r="7" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
                <input
                  type="search"
                  value={texto}
                  onChange={(e) => setTexto(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (hayTexto) void cargar(canalId, texto);
                    }
                  }}
                  placeholder="Buscar por título, cliente o tema…"
                  className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-3 text-sm text-slate-900 placeholder:text-slate-400 shadow-sm transition-colors hover:border-[#4FAEB2]/60 focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/20"
                />
              </div>
              {hayTexto && !yaBuscado ? (
                <button
                  type="button"
                  onClick={() => void cargar(canalId, texto)}
                  className="text-xs font-semibold text-[#3F8E91] hover:underline"
                >
                  Buscar “{texto.trim()}” también en lo conversado
                </button>
              ) : null}
              {yaBuscado ? (
                <button
                  type="button"
                  onClick={() => {
                    setTexto("");
                    void cargar(canalId, "");
                  }}
                  className="text-xs font-semibold text-slate-500 hover:underline"
                >
                  Quitar búsqueda y ver todas
                </button>
              ) : null}
            </div>

            <div className="min-h-[160px] flex-1 overflow-y-auto px-2 pb-3 md:min-h-0">
              {cargando ? (
                <p className="px-3 py-8 text-center text-sm text-slate-500">Buscando reuniones…</p>
              ) : visibles.length === 0 ? (
                <div className="px-3 py-8 text-center text-sm text-slate-500">
                  {reuniones.length === 0 && !hayTexto ? (
                    <>
                      <p className="font-medium text-slate-700">No hay reuniones en este canal.</p>
                      <p className="mt-1 text-xs">Si la reunión es reciente, revisá en Fireflies que esté movida a tu canal.</p>
                    </>
                  ) : (
                    <p>Ninguna reunión coincide con la búsqueda.</p>
                  )}
                </div>
              ) : (
                <ul className="space-y-1">
                  {visibles.map((r) => {
                    const activa = r.id === elegidaId;
                    return (
                      <li key={r.id}>
                        <button
                          type="button"
                          onClick={() => elegir(r)}
                          className={`w-full rounded-xl border px-3 py-2.5 text-left transition-colors ${
                            activa ? "border-[#4FAEB2] bg-[#4FAEB2]/10" : "border-transparent hover:border-slate-200 hover:bg-slate-50"
                          }`}
                        >
                          <span className="block truncate text-sm font-semibold text-slate-900">{r.titulo}</span>
                          <span className="mt-0.5 block text-[11px] text-slate-500">
                            {fechaLarga(r.fecha)}
                            {r.duracion_min != null ? ` · ${duracion(r.duracion_min)}` : ""}
                          </span>
                          <span className="mt-1 block truncate text-xs text-slate-500">
                            {r.con_resumen ? recortar(r.resumen, 90) : "Sin resumen (se puede traer la transcripción)."}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* Vista previa */}
          <div className="flex min-h-0 flex-col bg-slate-50/60">
            {elegida ? (
              <div className="min-h-[180px] flex-1 space-y-4 overflow-y-auto px-5 py-4 md:min-h-0">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900">{elegida.titulo}</h3>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {fechaLarga(elegida.fecha)}
                    {elegida.duracion_min != null ? ` · ${duracion(elegida.duracion_min)}` : ""}
                    {" · "}
                    <a
                      href={`https://app.fireflies.ai/view/${elegida.id}`}
                      target="_blank"
                      rel="noreferrer"
                      className="font-semibold text-[#3F8E91] hover:underline"
                    >
                      Abrir grabación
                    </a>
                  </p>
                </div>
                {elegida.con_resumen ? (
                  <>
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Resumen</p>
                      <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-700">{elegida.resumen}</p>
                    </div>
                    {elegida.pendientes ? (
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Pendientes</p>
                        <p className="mt-1 whitespace-pre-line text-sm leading-relaxed text-slate-700">{elegida.pendientes}</p>
                      </div>
                    ) : null}
                  </>
                ) : (
                  <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                    Fireflies no generó resumen de esta reunión. Podés traer la transcripción completa como archivo adjunto.
                  </p>
                )}
                {modo === "completa" ? (
                  <div className="border-t border-slate-200 pt-4">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Transcripción completa <span className="font-normal normal-case tracking-normal text-slate-400">· va como archivo adjunto</span>
                    </p>
                    {cargandoTr ? (
                      <p className="mt-2 text-sm text-slate-500">Trayendo la transcripción…</p>
                    ) : errorTr ? (
                      <p className="mt-2 text-xs text-rose-700">
                        {errorTr}{" "}
                        <button type="button" onClick={() => setReintento((n) => n + 1)} className="font-semibold underline">
                          Reintentar
                        </button>
                      </p>
                    ) : transcripcion === "" ? (
                      <p className="mt-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
                        Esta reunión no tiene transcripción (puede que nadie haya hablado o que siga procesándose).
                      </p>
                    ) : transcripcion ? (
                      <p className="mt-2 whitespace-pre-line rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-[13px] leading-relaxed text-slate-600">
                        {transcripcion}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="flex min-h-[140px] flex-1 items-center justify-center px-6 text-center text-sm text-slate-400">
                Elegí una reunión de la lista para ver el resumen.
              </div>
            )}
          </div>
        </div>

        <div className="shrink-0 border-t border-slate-100 bg-white px-5 py-3.5">
          {error ? <p className="mb-2.5 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</p> : null}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Qué traer">
              {(
                [
                  { v: "clave" as const, t: "Puntos clave", d: "Resumen y pendientes" },
                  { v: "completa" as const, t: "Reunión completa", d: "Resumen + transcripción adjunta" },
                ]
              ).map((o) => {
                const bloqueada = !elegida || (o.v === "clave" && !elegida.con_resumen);
                const activa = modo === o.v && !bloqueada;
                return (
                  <button
                    key={o.v}
                    type="button"
                    role="radio"
                    aria-checked={activa}
                    disabled={bloqueada}
                    onClick={() => setModo(o.v)}
                    className={`rounded-xl border px-3 py-2 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${
                      activa ? "border-[#4FAEB2] bg-[#4FAEB2]/10" : "border-slate-200 bg-white hover:border-[#4FAEB2]/50"
                    }`}
                  >
                    <span className={`block text-[13px] font-semibold ${activa ? "text-[#2F6E71]" : "text-slate-700"}`}>{o.t}</span>
                    <span className="block text-[11px] text-slate-500">{o.d}</span>
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-sm transition-colors hover:border-[#4FAEB2]/60 hover:text-[#4FAEB2]"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void usar()}
                disabled={!elegida || !completaLista}
                className="rounded-xl bg-[#4FAEB2] px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-[#3F8E91] disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 disabled:shadow-none"
              >
                {modo === "completa" && cargandoTr ? "Trayendo…" : "Usar en Comentarios"}
              </button>
            </div>
          </div>
        </div>
      </div>
    </CapaModal>
  );
}
