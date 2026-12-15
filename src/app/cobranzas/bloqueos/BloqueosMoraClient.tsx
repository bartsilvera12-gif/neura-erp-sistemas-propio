"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, CalendarClock, Clock, Lock, RefreshCw, Search, ShieldCheck, X } from "lucide-react";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";
import { normalizarTexto, tokenizarBusqueda } from "@/lib/proyectos/busqueda";

type Accion = "bloquear" | "ya_bloqueado" | "sin_dominio" | "sin_proyecto" | "no_responde";

type Cliente = {
  cliente_id: string;
  cliente: string;
  servicio: string;
  cuotas_vencidas: number;
  deuda: number;
  promesa_fecha: string | null;
  corte: string;
  motivo?: "sin_promesa" | "promesa_incumplida";
  accion?: Accion;
  dominios?: string[];
};

type Corrida = { id: string; fecha: string; tipo: "aviso" | "bloqueo"; modo: string; detalle: Record<string, unknown[]> | null; created_at: string };

type Datos = {
  hoy: string;
  modo: "simulacion" | "activo";
  dia_corte: number;
  caen_hoy: Cliente[];
  caen_manana: Cliente[];
  cubiertos: Cliente[];
  corridas: Corrida[];
};

type TabId = "hoy" | "manana" | "cubiertos";

/** La tarea programada corre en cada cuarto de hora (minutos 00, 15, 30 y 45). */
const INTERVALO_MS = 15 * 60 * 1000;
const CORRIDAS_VISIBLES = 2;

const fmtFecha = (s: string | null | undefined) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "—";
};
const fmtGs = (n: number) => `Gs. ${Math.round(n || 0).toLocaleString("es-PY")}`;
const dos = (n: number) => String(n).padStart(2, "0");

const ACCION: Record<Accion, { texto: string; clase: string; punto: string }> = {
  bloquear: { texto: "Se bloquea", clase: "bg-rose-50 text-rose-700 ring-rose-200", punto: "bg-rose-500" },
  ya_bloqueado: { texto: "Ya bloqueado", clase: "bg-slate-100 text-slate-600 ring-slate-200", punto: "bg-slate-400" },
  sin_dominio: { texto: "Falta cargar el dominio", clase: "bg-amber-50 text-amber-700 ring-amber-200", punto: "bg-amber-500" },
  sin_proyecto: { texto: "Sin proyecto vinculado", clase: "bg-amber-50 text-amber-700 ring-amber-200", punto: "bg-amber-500" },
  no_responde: { texto: "El sitio no tiene el bloqueo instalado", clase: "bg-amber-50 text-amber-700 ring-amber-200", punto: "bg-amber-500" },
};

/* ───────────────────────── Buscador ─────────────────────────
 * Sin tildes ni mayúsculas, palabras en cualquier orden, varios campos (cliente, dominio,
 * servicio, estado, promesa, deuda) y tolerante a errores de tipeo. Ordena por relevancia. */

function distancia(a: string, b: string, tope: number): number {
  if (Math.abs(a.length - b.length) > tope) return tope + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const fila = [i];
    let min = i;
    for (let j = 1; j <= b.length; j++) {
      const v = Math.min(prev[j] + 1, fila[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      fila.push(v);
      if (v < min) min = v;
    }
    if (min > tope) return tope + 1;
    prev = fila;
  }
  return prev[b.length];
}

type Indice = { nombre: string; texto: string; compacto: string; palabras: string[] };

function indexar(c: Cliente): Indice {
  const estado = c.accion ? ACCION[c.accion].texto : "cubierto";
  const promesa = c.promesa_fecha ? `promesa ${fmtFecha(c.promesa_fecha)}` : "sin promesa";
  const texto = normalizarTexto(
    [c.cliente, (c.dominios ?? []).join(" "), c.servicio, estado, promesa, c.motivo === "promesa_incumplida" ? "no se cumplio incumplida" : "", String(Math.round(c.deuda))].join(" ")
  );
  return { nombre: normalizarTexto(c.cliente), texto, compacto: texto.replace(/ /g, ""), palabras: texto.split(" ") };
}

/** Puntaje del token contra la fila: 0 = no coincide. Más alto = mejor. */
function puntajeToken(t: string, ix: Indice): number {
  if (ix.nombre.startsWith(t)) return 6;
  if (ix.palabras.some((p) => p.startsWith(t))) return ix.nombre.includes(t) ? 5 : 4;
  if (ix.texto.includes(t) || ix.compacto.includes(t)) return 3;
  if (t.length < 4) return 0;
  const tope = t.length >= 8 ? 2 : 1;
  for (const p of ix.palabras) {
    if (p.length < 3) continue;
    if (distancia(t, p, tope) <= tope) return 2;
    // Error de tipeo mientras todavía se está escribiendo la palabra.
    if (p.length > t.length && distancia(t, p.slice(0, t.length), tope) <= tope) return 1;
  }
  return 0;
}

function buscar(filas: Cliente[], consulta: string): Cliente[] {
  const tokens = tokenizarBusqueda(consulta);
  if (tokens.length === 0) return filas;
  const res: { c: Cliente; p: number; i: number }[] = [];
  filas.forEach((c, i) => {
    const ix = indexar(c);
    let total = 0;
    for (const t of tokens) {
      const p = puntajeToken(t, ix);
      if (p === 0) return;
      total += p;
    }
    res.push({ c, p: total, i });
  });
  return res.sort((a, b) => b.p - a.p || a.i - b.i).map((r) => r.c);
}

/* ───────────────────────── Piezas ───────────────────────── */

function Insignia({ accion }: { accion: Accion }) {
  const a = ACCION[accion];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ${a.clase}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${a.punto}`} />
      {a.texto}
    </span>
  );
}

function Tabla({ filas, conAccion }: { filas: Cliente[]; conAccion: boolean }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-4 py-3">Cliente</th>
            <th className="px-4 py-3">Servicio</th>
            <th className="px-4 py-3 text-right">Cuotas</th>
            <th className="px-4 py-3 text-right">Deuda</th>
            <th className="px-4 py-3">Promesa de pago</th>
            <th className="px-4 py-3">{conAccion ? "Qué pasa" : "Cubierto hasta"}</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {filas.map((c) => (
            <tr key={c.cliente_id} className="transition-colors hover:bg-slate-50/70">
              <td className="px-4 py-3">
                <span className="block font-medium text-slate-800">{c.cliente}</span>
                {c.dominios && c.dominios.length > 0 ? (
                  <span className="mt-0.5 block text-xs text-slate-400">{c.dominios.join(" · ")}</span>
                ) : (
                  <span className="mt-0.5 block text-xs text-amber-600">Sin dominio cargado</span>
                )}
              </td>
              <td className="px-4 py-3">
                <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-600">{c.servicio}</span>
              </td>
              <td className="px-4 py-3 text-right tabular-nums text-slate-700">{c.cuotas_vencidas}</td>
              <td className="px-4 py-3 text-right font-semibold tabular-nums text-rose-700 whitespace-nowrap">{fmtGs(c.deuda)}</td>
              <td className="px-4 py-3 text-xs whitespace-nowrap">
                {c.promesa_fecha ? <span className="text-slate-700">{fmtFecha(c.promesa_fecha)}</span> : <span className="text-slate-400">Sin promesa</span>}
                {c.motivo === "promesa_incumplida" ? <span className="block font-medium text-rose-600">No se cumplió</span> : null}
              </td>
              <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                {conAccion ? (
                  c.accion ? <Insignia accion={c.accion} /> : null
                ) : c.promesa_fecha && c.promesa_fecha >= c.corte ? (
                  <>
                    <span className="font-medium text-slate-800">{fmtFecha(c.promesa_fecha)}</span> · por promesa
                  </>
                ) : (
                  <>
                    <span className="font-medium text-slate-800">{fmtFecha(c.corte)}</span> · por el corte
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Cuenta regresiva hasta el próximo cuarto de hora. Al llegar a cero avisa para recargar. */
function useProximaCorrida(onCorrio: () => void) {
  const [ahora, setAhora] = useState<number | null>(null);
  const aviso = useRef(onCorrio);
  useEffect(() => {
    aviso.current = onCorrio;
  });
  useEffect(() => {
    let ultimoTramo = Math.floor(Date.now() / INTERVALO_MS);
    let pendiente: ReturnType<typeof setTimeout> | null = null;
    const tick = () => {
      const t = Date.now();
      setAhora(t);
      const tramo = Math.floor(t / INTERVALO_MS);
      if (tramo !== ultimoTramo) {
        ultimoTramo = tramo;
        // La corrida tarda unos segundos: se recarga un rato después de la hora.
        pendiente = setTimeout(() => aviso.current(), 20_000);
      }
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => {
      clearInterval(id);
      if (pendiente) clearTimeout(pendiente);
    };
  }, []);
  if (ahora === null) return null;
  const proxima = (Math.floor(ahora / INTERVALO_MS) + 1) * INTERVALO_MS;
  const falta = Math.max(0, Math.ceil((proxima - ahora) / 1000));
  const hora = new Intl.DateTimeFormat("es-PY", { timeZone: "America/Asuncion", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(proxima));
  const horaPy = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Asuncion", hour: "2-digit", hour12: false }).format(new Date(proxima))) % 24;
  return { texto: `${dos(Math.floor(falta / 60))}:${dos(falta % 60)}`, hora, progreso: 1 - falta / (INTERVALO_MS / 1000), soloDesbloquea: horaPy < 8 };
}

const TABS: { id: TabId; titulo: string; icono: typeof Lock; vacio: string; ayuda: string }[] = [
  { id: "hoy", titulo: "Les toca hoy", icono: Lock, vacio: "Hoy no le toca bloqueo a nadie.", ayuda: "Pasaron su corte sin promesa de pago vigente." },
  { id: "manana", titulo: "Caen mañana", icono: CalendarClock, vacio: "Mañana no cae nadie nuevo.", ayuda: "Se bloquean mañana si no pagan ni cargan una promesa." },
  { id: "cubiertos", titulo: "Cubiertos", icono: ShieldCheck, vacio: "No hay clientes cubiertos por promesa o por el corte.", ayuda: "Tienen cuota vencida pero todavía no les toca." },
];

export default function BloqueosMoraClient() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);
  const [tab, setTab] = useState<TabId>("hoy");
  const [consultas, setConsultas] = useState<Record<TabId, string>>({ hoy: "", manana: "", cubiertos: "" });
  const [soloEstado, setSoloEstado] = useState<Accion | null>(null);

  const load = useCallback(async () => {
    setCargando(true);
    setError(null);
    try {
      const res = await fetchWithSupabaseSession("/api/cobranzas/bloqueo-mora", { cache: "no-store" });
      const j = (await res.json().catch(() => null)) as { success?: boolean; data?: Datos; error?: string } | null;
      if (!res.ok || !j?.success || !j.data) throw new Error(j?.error ?? "No se pudo cargar");
      setDatos(j.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo cargar");
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const proxima = useProximaCorrida(() => void load());
  const simulacion = datos?.modo !== "activo";

  const listas: Record<TabId, Cliente[]> = useMemo(
    () => ({ hoy: datos?.caen_hoy ?? [], manana: datos?.caen_manana ?? [], cubiertos: datos?.cubiertos ?? [] }),
    [datos]
  );
  const actual = TABS.find((t) => t.id === tab) ?? TABS[0];
  const conAccion = tab !== "cubiertos";
  const consulta = consultas[tab];
  const base = listas[tab];

  const estados = useMemo(() => {
    const m = new Map<Accion, number>();
    if (conAccion) for (const c of base) if (c.accion) m.set(c.accion, (m.get(c.accion) ?? 0) + 1);
    return [...m.entries()];
  }, [base, conAccion]);

  const filas = useMemo(() => {
    const porEstado = conAccion && soloEstado ? base.filter((c) => c.accion === soloEstado) : base;
    return buscar(porEstado, consulta);
  }, [base, consulta, soloEstado, conAccion]);

  const deudaVisible = filas.reduce((s, c) => s + (c.deuda || 0), 0);
  const filtrando = consulta.trim() !== "" || (conAccion && soloEstado !== null);
  const corridas = (datos?.corridas ?? []).slice(0, CORRIDAS_VISIBLES);

  const cambiarTab = (id: TabId) => {
    setTab(id);
    setSoloEstado(null);
  };

  return (
    <div className="space-y-5 pb-10">
      {/* Encabezado */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/cobranzas" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 no-underline hover:text-slate-800">
            <ArrowLeft className="h-3.5 w-3.5" /> Volver a Cobranzas
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Bloqueos por falta de pago</h1>
            {datos ? (
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ring-inset ${
                  simulacion ? "bg-amber-50 text-amber-700 ring-amber-200" : "bg-emerald-50 text-emerald-700 ring-emerald-200"
                }`}
                title={simulacion ? "Calcula y avisa, pero no bloquea a nadie." : "Bloquea y desbloquea solo."}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${simulacion ? "bg-amber-500" : "bg-emerald-500"}`} />
                {simulacion ? "Modo simulación" : "Bloqueo automático activado"}
              </span>
            ) : null}
          </div>
          <p className="mt-1.5 max-w-2xl text-sm text-slate-500">
            El día {datos?.dia_corte ?? 13} se bloquea a quien no tiene promesa de pago. Con promesa, al día siguiente de la fecha prometida. Se desbloquea
            solo al aprobarse el pago o al cargar una promesa vigente.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 shadow-sm hover:border-[#4FAEB2]/60 hover:text-[#3F8E91]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${cargando ? "animate-spin" : ""}`} /> Actualizar
        </button>
      </div>

      {error ? <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p> : null}
      {cargando && !datos ? <p className="text-sm text-slate-400">Cargando…</p> : null}

      {datos ? (
        <>
          {/* Próxima corrida + últimas corridas */}
          <div className="grid gap-4 lg:grid-cols-[minmax(0,300px)_1fr]">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <Clock className="h-3.5 w-3.5 text-[#4FAEB2]" /> Próxima corrida en
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-4xl font-semibold tabular-nums tracking-tight text-slate-900">{proxima?.texto ?? "--:--"}</span>
                <span className="text-sm text-slate-500">{proxima ? `a las ${proxima.hora}` : ""}</span>
              </div>
              <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-[#4FAEB2] transition-[width] duration-1000 ease-linear" style={{ width: `${Math.round((proxima?.progreso ?? 0) * 100)}%` }} />
              </div>
              <p className="mt-3 text-xs text-slate-500">
                Corre cada 15 minutos.{" "}
                {proxima?.soloDesbloquea ? "Antes de las 08:00 solo desbloquea; no bloquea a nadie." : simulacion ? "En simulación no bloquea a nadie." : "Bloquea desde las 08:00 y desbloquea a toda hora."}
              </p>
            </div>

            <div className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">Últimas corridas</div>
              {corridas.length === 0 ? (
                <p className="mt-3 text-sm text-slate-500">Todavía no corrió ninguna vez.</p>
              ) : (
                <ul className="mt-3 space-y-2.5">
                  {corridas.map((c) => {
                    const d = c.detalle ?? {};
                    const n = (k: string) => (Array.isArray(d[k]) ? d[k].length : 0);
                    const activo = c.modo === "activo";
                    return (
                      <li key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-xl bg-slate-50 px-3.5 py-2.5 text-sm">
                        <span className="font-medium text-slate-800">{c.tipo === "bloqueo" ? "Bloqueo del día" : "Aviso de la víspera"}</span>
                        <span className="text-xs text-slate-500">{fmtFecha(c.fecha)}</span>
                        <span className="ml-auto flex flex-wrap items-center gap-1.5 text-xs">
                          {c.tipo === "bloqueo" ? (
                            <>
                              <span className="rounded-md bg-rose-50 px-2 py-0.5 font-medium text-rose-700">
                                {n("bloqueados")} {activo ? "bloqueados" : "se habrían bloqueado"}
                              </span>
                              <span className="rounded-md bg-amber-50 px-2 py-0.5 font-medium text-amber-700">{n("no_se_pudo")} no se pudo</span>
                              <span className="rounded-md bg-slate-200/70 px-2 py-0.5 font-medium text-slate-600">{n("ya_bloqueados")} ya estaban</span>
                            </>
                          ) : (
                            <span className="rounded-md bg-sky-50 px-2 py-0.5 font-medium text-sky-700">{n("caen_manana")} caen al día siguiente</span>
                          )}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </div>

          {/* Pestañas */}
          <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div role="tablist" className="grid grid-cols-1 gap-1 border-b border-slate-200 bg-slate-50/70 p-1.5 sm:grid-cols-3">
              {TABS.map((t) => {
                const Icono = t.icono;
                const activa = t.id === tab;
                const lista = listas[t.id];
                return (
                  <button
                    key={t.id}
                    type="button"
                    role="tab"
                    aria-selected={activa}
                    onClick={() => cambiarTab(t.id)}
                    className={`flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-left transition-colors ${
                      activa ? "bg-white shadow-sm ring-1 ring-slate-200" : "hover:bg-white/60"
                    }`}
                  >
                    <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${activa ? "bg-[#4FAEB2]/15 text-[#3F8E91]" : "bg-slate-200/60 text-slate-500"}`}>
                      <Icono className="h-4 w-4" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className={`block text-sm font-semibold ${activa ? "text-slate-900" : "text-slate-600"}`}>{t.titulo}</span>
                      <span className="block truncate text-xs tabular-nums text-slate-500">{fmtGs(lista.reduce((s, c) => s + (c.deuda || 0), 0))}</span>
                    </span>
                    <span className={`rounded-full px-2.5 py-0.5 text-sm font-semibold tabular-nums ${activa ? "bg-[#4FAEB2] text-white" : "bg-slate-200/70 text-slate-600"}`}>
                      {lista.length}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Buscador y filtros de la pestaña */}
            <div className="space-y-3 border-b border-slate-100 px-4 py-3.5">
              <div className="flex flex-wrap items-center gap-3">
                <label className="relative block min-w-[240px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="search"
                    value={consulta}
                    onChange={(e) => setConsultas((p) => ({ ...p, [tab]: e.target.value }))}
                    placeholder="Buscar por cliente, dominio, servicio o estado…"
                    className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-9 pr-9 text-sm text-slate-800 placeholder:text-slate-400 focus:border-[#4FAEB2] focus:outline-none focus:ring-2 focus:ring-[#4FAEB2]/20 [&::-webkit-search-cancel-button]:hidden"
                  />
                  {consulta ? (
                    <button
                      type="button"
                      onClick={() => setConsultas((p) => ({ ...p, [tab]: "" }))}
                      aria-label="Borrar búsqueda"
                      className="absolute right-2 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  ) : null}
                </label>
                <p className="text-xs text-slate-500">
                  <span className="font-semibold text-slate-800">{filas.length}</span>
                  {filtrando ? ` de ${base.length}` : ""} {filas.length === 1 && !filtrando ? "cliente" : "clientes"} ·{" "}
                  <span className="font-semibold tabular-nums text-rose-700">{fmtGs(deudaVisible)}</span>
                </p>
              </div>

              {conAccion && estados.length > 1 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSoloEstado(null)}
                    className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset ${soloEstado === null ? "bg-slate-800 text-white ring-slate-800" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"}`}
                  >
                    Todos · {base.length}
                  </button>
                  {estados.map(([a, n]) => (
                    <button
                      key={a}
                      type="button"
                      onClick={() => setSoloEstado(soloEstado === a ? null : a)}
                      className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset ${
                        soloEstado === a ? "bg-slate-800 text-white ring-slate-800" : "bg-white text-slate-600 ring-slate-200 hover:bg-slate-50"
                      }`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${ACCION[a].punto}`} />
                      {ACCION[a].texto} · {n}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>

            {filas.length > 0 ? (
              <Tabla filas={filas} conAccion={conAccion} />
            ) : (
              <div className="px-4 py-12 text-center">
                <p className="text-sm font-medium text-slate-700">{base.length === 0 ? actual.vacio : "Ningún cliente coincide con la búsqueda."}</p>
                <p className="mt-1 text-xs text-slate-500">{base.length === 0 ? actual.ayuda : "Probá con otra palabra o quitá los filtros."}</p>
                {base.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setConsultas((p) => ({ ...p, [tab]: "" }));
                      setSoloEstado(null);
                    }}
                    className="mt-3 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:border-[#4FAEB2]/60 hover:text-[#3F8E91]"
                  >
                    Quitar filtros
                  </button>
                ) : null}
              </div>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
