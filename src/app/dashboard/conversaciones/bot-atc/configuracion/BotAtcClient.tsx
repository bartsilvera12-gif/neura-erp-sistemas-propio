"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Send, Ticket, UserRound, AlertTriangle, RotateCcw, Loader2 } from "lucide-react";
import { NoraIcon as Bot } from "@/components/atc-bot/NoraIcon";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";
import GastoBotAtc from "@/components/atc-bot/GastoBotAtc";

type Config = {
  activo: boolean;
  solo_fuera_de_horario: boolean;
  instrucciones: string | null;
};

type Ticket = { tipo: string; clasificacion: string; titulo: string; descripcion: string; proyecto: string | null };
type Decision = {
  respuesta: string;
  tickets: Ticket[];
  pasar_a_asesor: { motivo: string; resumen: string; urgente: boolean } | null;
};
type Mensaje = { de: "cliente" | "bot"; texto: string; decision?: Decision };

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetchWithSupabaseSession(url, { cache: "no-store", ...init });
  const j = (await res.json().catch(() => ({}))) as T & { ok?: boolean; error?: string };
  if (!res.ok || j.ok === false) throw new Error(j.error ?? `Error ${res.status}`);
  return j;
}

const CLASIF: Record<string, string> = {
  error_alto: "Error urgente",
  error_medio: "Error medio",
  error_bajo: "Error bajo",
  cambio_funcional: "Cambio funcional",
  cambio_estetico: "Cambio estético",
};

export default function BotAtcClient() {
  const [cfg, setCfg] = useState<Config | null>(null);
  const [enHorario, setEnHorario] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [instrucciones, setInstrucciones] = useState("");

  const [charla, setCharla] = useState<Mensaje[]>([]);
  const [texto, setTexto] = useState("");
  const [pensando, setPensando] = useState(false);
  const [fueraHorario, setFueraHorario] = useState(false);
  const [buscar, setBuscar] = useState("");
  const [clientes, setClientes] = useState<{ id: string; nombre: string }[]>([]);
  const [cliente, setCliente] = useState<{ id: string; nombre: string } | null>(null);
  const finRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    api<{ config: Config; en_horario: boolean }>("/api/atc-bot/config")
      .then((j) => {
        setCfg(j.config);
        setInstrucciones(j.config.instrucciones ?? "");
        setEnHorario(j.en_horario);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Error"));
  }, []);

  useEffect(() => {
    const t = setTimeout(() => {
      if (!buscar.trim()) {
        setClientes([]);
        return;
      }
      api<{ clientes: { id: string; nombre: string }[] }>(`/api/atc-bot/clientes?q=${encodeURIComponent(buscar)}`)
        .then((j) => setClientes(j.clientes))
        .catch(() => setClientes([]));
    }, 300);
    return () => clearTimeout(t);
  }, [buscar]);

  useEffect(() => {
    finRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [charla, pensando]);

  const guardar = async (cambios: Partial<Config>) => {
    setGuardando(true);
    setError(null);
    try {
      await api("/api/atc-bot/config", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(cambios),
      });
      setCfg((c) => (c ? { ...c, ...cambios } : c));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setGuardando(false);
    }
  };

  const enviar = async () => {
    const t = texto.trim();
    if (!t || pensando) return;
    const nueva: Mensaje[] = [...charla, { de: "cliente", texto: t }];
    setCharla(nueva);
    setTexto("");
    setPensando(true);
    setError(null);
    try {
      const j = await api<{ decision: Decision }>("/api/atc-bot/probar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          charla: nueva.map((m) => ({ de: m.de, texto: m.texto })),
          cliente_id: cliente?.id ?? null,
          fuera_de_horario: fueraHorario,
          instrucciones,
        }),
      });
      setCharla([...nueva, { de: "bot", texto: j.decision.respuesta, decision: j.decision }]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Error");
    } finally {
      setPensando(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl p-6 space-y-5">
      <div className="flex items-center gap-3">
        <Link href="/dashboard/conversaciones/bot-atc" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Volver">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600">
          <Bot className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-slate-900">Nora · Atención al Cliente</h1>
          <p className="text-sm text-slate-500">Asistente virtual con IA para la cola de Atención al Cliente.</p>
        </div>
        <div className="ml-auto">
          <GastoBotAtc />
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700">{error}</div>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,340px)_minmax(0,1fr)]">
        {/* Configuración */}
        <div className="space-y-4">
          <section className="rounded-2xl border border-slate-200 bg-white p-4 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-semibold text-slate-900">Nora {cfg?.activo ? "encendida" : "apagada"}</p>
                <p className="text-xs text-slate-500">
                  {cfg?.activo
                    ? "Responde a los clientes por WhatsApp en la cola de Atención al Cliente."
                    : "No responde a nadie. Podés probarlo acá al lado sin que llegue nada a los clientes."}
                </p>
              </div>
              <button
                type="button"
                disabled={!cfg || guardando}
                onClick={() => cfg && guardar({ activo: !cfg.activo })}
                className={`relative h-6 w-11 shrink-0 rounded-full transition ${cfg?.activo ? "bg-emerald-500" : "bg-slate-300"} disabled:opacity-50`}
                aria-label={cfg?.activo ? "Apagar bot" : "Encender bot"}
              >
                <span className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${cfg?.activo ? "left-[22px]" : "left-0.5"}`} />
              </button>
            </div>

            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">Cuándo atiende</p>
              <div className="grid grid-cols-2 gap-2">
                {[
                  { v: true, t: "Fuera de horario", d: "Noches, sábado tarde y domingo" },
                  { v: false, t: "Todo el día", d: "También en horario" },
                ].map((o) => (
                  <button
                    key={String(o.v)}
                    type="button"
                    disabled={!cfg || guardando}
                    onClick={() => guardar({ solo_fuera_de_horario: o.v })}
                    className={`rounded-xl border px-3 py-2 text-left text-sm ${
                      cfg?.solo_fuera_de_horario === o.v ? "border-indigo-400 bg-indigo-50 text-indigo-800" : "border-slate-200 text-slate-600 hover:bg-slate-50"
                    }`}
                  >
                    <span className="block font-semibold">{o.t}</span>
                    <span className="block text-xs opacity-80">{o.d}</span>
                  </button>
                ))}
              </div>
              <p className="mt-1.5 text-xs text-slate-500">
                Horario de asesores: lunes a viernes de 8 a 17 h y sábados de 8 a 12 h.{" "}
                {enHorario != null && (enHorario ? "Ahora estamos en horario." : "Ahora estamos fuera de horario.")}
              </p>
            </div>

            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 mb-1.5">Instrucciones extra</p>
              <textarea
                value={instrucciones}
                onChange={(e) => setInstrucciones(e.target.value)}
                rows={6}
                placeholder="Ej: datos de transferencia oficiales, guías de uso, promociones vigentes…"
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-400 focus:outline-none"
              />
              <button
                type="button"
                disabled={guardando || instrucciones === (cfg?.instrucciones ?? "")}
                onClick={() => guardar({ instrucciones })}
                className="mt-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
              >
                Guardar instrucciones
              </button>
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white p-4 text-sm text-slate-600 space-y-2">
            <p className="font-semibold text-slate-900">Cómo trabaja</p>
            <ul className="list-disc pl-4 space-y-1 text-xs">
              <li>Responde dudas de uso y requisitos, y pide lo que falta.</li>
              <li>Abre un ticket por cada pedido de error o cambio.</li>
              <li>Pasa a un asesor si el cliente escribe <b>asesor</b>, si es urgente, si hay enojo, pagos, precios o bajas.</li>
              <li>Al pasar, al asesor le sale el aviso con ventanita.</li>
              <li>Si un asesor escribe en la charla, Nora se calla.</li>
              <li>Nunca da montos, plazos ni pide contraseñas.</li>
            </ul>
          </section>
        </div>

        {/* Prueba */}
        <section className="flex min-h-[620px] flex-col rounded-2xl border border-slate-200 bg-white">
          <div className="flex flex-wrap items-center gap-3 border-b border-slate-100 px-4 py-3">
            <p className="font-semibold text-slate-900">Probar a Nora</p>
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-700">
              No manda nada por WhatsApp ni crea tickets
            </span>
            <div className="ml-auto flex items-center gap-3">
              <label className="flex items-center gap-1.5 text-xs text-slate-600">
                <input type="checkbox" checked={fueraHorario} onChange={(e) => setFueraHorario(e.target.checked)} />
                Simular fuera de horario
              </label>
              <button
                type="button"
                onClick={() => setCharla([])}
                className="flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-100"
              >
                <RotateCcw className="h-3.5 w-3.5" /> Reiniciar
              </button>
            </div>
          </div>

          <div className="relative border-b border-slate-100 px-4 py-2">
            {cliente ? (
              <p className="text-xs text-slate-600">
                Simulando que escribe: <b>{cliente.nombre}</b>{" "}
                <button type="button" className="text-indigo-600 hover:underline" onClick={() => setCliente(null)}>
                  cambiar
                </button>
              </p>
            ) : (
              <>
                <input
                  value={buscar}
                  onChange={(e) => setBuscar(e.target.value)}
                  placeholder="Elegí un cliente para simular (opcional)…"
                  className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs focus:border-indigo-400 focus:outline-none"
                />
                {clientes.length > 0 && (
                  <div className="absolute left-4 right-4 z-10 mt-1 max-h-56 overflow-auto rounded-lg border border-slate-200 bg-white shadow-lg">
                    {clientes.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => {
                          setCliente(c);
                          setBuscar("");
                          setClientes([]);
                        }}
                        className="block w-full px-3 py-1.5 text-left text-xs hover:bg-slate-50"
                      >
                        {c.nombre}
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto bg-[#efeae2] px-4 py-4">
            {charla.length === 0 && (
              <p className="mx-auto mt-10 max-w-sm text-center text-sm text-slate-500">
                Escribí como si fueras un cliente. Por ejemplo: <i>“no me deja facturar”</i>, <i>“cómo hago una nota de crédito”</i> o{" "}
                <i>“quiero que el reporte de ventas tenga el vendedor”</i>.
              </p>
            )}
            {charla.map((m, i) => (
              <div key={i} className={`flex flex-col ${m.de === "cliente" ? "items-end" : "items-start"}`}>
                <div
                  className={`max-w-[75%] whitespace-pre-wrap rounded-2xl px-3 py-2 text-sm shadow-sm ${
                    m.de === "cliente" ? "rounded-br-sm bg-[#d9fdd3] text-slate-800" : "rounded-bl-sm bg-white text-slate-800"
                  }`}
                >
                  {m.de === "bot" && <span className="mb-0.5 block text-[11px] font-semibold text-indigo-600">Nora</span>}
                  {m.texto || <i className="text-slate-400">(sin texto)</i>}
                </div>
                {m.decision && (m.decision.tickets.length > 0 || m.decision.pasar_a_asesor) && (
                  <div className="mt-1.5 max-w-[75%] space-y-1.5">
                    {m.decision.tickets.map((t, k) => (
                      <div key={k} className="rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs text-indigo-900">
                        <p className="flex items-center gap-1.5 font-semibold">
                          <Ticket className="h-3.5 w-3.5" /> Abriría ticket: {t.titulo}
                        </p>
                        <p className="mt-0.5 text-indigo-700">
                          {CLASIF[t.clasificacion] ?? t.clasificacion}
                          {t.proyecto ? ` · ${t.proyecto}` : " · sin sistema elegido"}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap text-indigo-900/80">{t.descripcion}</p>
                      </div>
                    ))}
                    {m.decision.pasar_a_asesor && (
                      <div
                        className={`rounded-xl border px-3 py-2 text-xs ${
                          m.decision.pasar_a_asesor.urgente ? "border-rose-200 bg-rose-50 text-rose-900" : "border-amber-200 bg-amber-50 text-amber-900"
                        }`}
                      >
                        <p className="flex items-center gap-1.5 font-semibold">
                          {m.decision.pasar_a_asesor.urgente ? <AlertTriangle className="h-3.5 w-3.5" /> : <UserRound className="h-3.5 w-3.5" />}
                          Pasaría a un asesor{m.decision.pasar_a_asesor.urgente ? " (urgente)" : ""} · {m.decision.pasar_a_asesor.motivo}
                        </p>
                        <p className="mt-0.5">{m.decision.pasar_a_asesor.resumen}</p>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
            {pensando && (
              <div className="flex items-center gap-2 text-xs text-slate-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" /> El asistente está escribiendo…
              </div>
            )}
            <div ref={finRef} />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void enviar();
            }}
            className="flex items-center gap-2 border-t border-slate-100 p-3"
          >
            <input
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              placeholder="Escribí como cliente…"
              className="flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-400 focus:outline-none"
            />
            <button
              type="submit"
              disabled={pensando || !texto.trim()}
              className="flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40"
            >
              <Send className="h-4 w-4" /> Enviar
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
