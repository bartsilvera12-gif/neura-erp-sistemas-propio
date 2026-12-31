"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowLeft, Wallet, MessagesSquare, UserRound, Ticket, CheckCircle2, BellRing, HelpCircle, Settings2, Loader2, AlertTriangle } from "lucide-react";
import { NoraIcon as Bot } from "@/components/atc-bot/NoraIcon";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";

type Resp = {
  ok: boolean;
  visible?: boolean;
  error?: string;
  activo: boolean;
  dias: number;
  gasto: { hoy: number; mes: number; total: number; periodo: number; porChat: number | null };
  chats: { atendidos: number; sinAsesor: number; derivados: number; mensajes: number; derivaciones: number; urgentes: number };
  tickets: { creados: number; porEstado: { estado: string; n: number }[]; ultimos: { id: string; numero: number; asunto: string; estado: string; created_at: string }[] };
  cierres: { total: number; porTipo: { tipo: string; n: number }[] };
  avisos: { enviados: number; confirmados: number; conProblema: number; esperando: number };
  preguntas: { enviadas: number; respondidas: number };
  derivacionesRecientes: { conversation_id: string; at: string; motivo: string; urgente: boolean; cliente: string }[];
  serie: { fecha: string; usd: number; chats: number; mensajes: number; derivados: number }[];
};

const usd = (n: number, dec = 2) => `US$ ${n.toLocaleString("es-PY", { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
const diaCorto = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}`;
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "—");
const hora = (iso: string) =>
  new Intl.DateTimeFormat("es-PY", { timeZone: "America/Asuncion", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }).format(new Date(iso));

const ESTADOS: Record<string, string> = {
  pendiente: "Pendiente",
  en_proceso: "En proceso",
  falta_informacion: "Falta información",
  listo_revision: "Listo para revisión",
  resuelto: "Resuelto",
  revision_cliente: "Revisión del cliente",
  cerrado: "Cerrado",
  reabierto: "Reabierto",
  cancelado: "Cancelado",
};

function Dato({ etiqueta, valor, pie, icono: Icono, tono }: { etiqueta: string; valor: string; pie?: string; icono: typeof Wallet; tono: string }) {
  return (
    <div className="rounded-xl border border-slate-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="mb-2 flex items-center gap-2">
        <Icono className={`h-4 w-4 ${tono}`} aria-hidden />
        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{etiqueta}</p>
      </div>
      <p className="text-[22px] font-semibold leading-none text-slate-800">{valor}</p>
      {pie ? <p className="mt-1.5 text-[12px] leading-snug text-slate-400">{pie}</p> : null}
    </div>
  );
}

function Caja({ titulo, children, accion }: { titulo: string; children: React.ReactNode; accion?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-slate-200/80 bg-white shadow-[0_1px_2px_rgba(15,23,42,0.04)]">
      <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
        <h2 className="text-sm font-semibold text-slate-800">{titulo}</h2>
        {accion}
      </div>
      <div className="p-5">{children}</div>
    </div>
  );
}

/**
 * Eje de días: cada etiqueta va en la misma columna que su barra (así nunca se corren), y se
 * muestran sólo cada tantas para que no se encimen cuando el gráfico es angosto.
 */
function EjeDias({ serie, maxEtiquetas }: { serie: Resp["serie"]; maxEtiquetas: number }) {
  const paso = Math.max(1, Math.ceil(serie.length / maxEtiquetas));
  return (
    <div className="mt-1.5 flex gap-1.5">
      {serie.map((s, i) => (
        <div key={s.fecha} className="relative h-3.5 min-w-0 flex-1">
          {(serie.length - 1 - i) % paso === 0 ? (
            <span className="absolute left-1/2 top-0 -translate-x-1/2 whitespace-nowrap text-[10px] text-slate-400">{diaCorto(s.fecha)}</span>
          ) : null}
        </div>
      ))}
    </div>
  );
}

/** Barras por día: chats atendidos (alto) y pasados a un asesor (parte naranja). */
function GraficoDias({ serie }: { serie: Resp["serie"] }) {
  const max = Math.max(1, ...serie.map((s) => s.chats));
  return (
    <div>
      <div className="flex h-40 items-end gap-1.5">
        {serie.map((s) => {
          const alto = (s.chats / max) * 100;
          const der = s.chats ? Math.min(100, (s.derivados / s.chats) * 100) : 0;
          return (
            <div
              key={s.fecha}
              className="group flex h-full min-w-0 flex-1 flex-col justify-end"
              title={`${diaCorto(s.fecha)} · ${s.chats} chats · ${s.derivados} pasados a asesor · ${s.mensajes} mensajes · ${usd(s.usd)}`}
            >
              <div className="flex w-full flex-col overflow-hidden rounded-t-md bg-indigo-400/90 group-hover:bg-indigo-500" style={{ height: `${alto}%`, minHeight: s.chats ? 4 : 0 }}>
                <div className="mt-auto w-full bg-orange-400" style={{ height: `${der}%` }} />
              </div>
            </div>
          );
        })}
      </div>
      <EjeDias serie={serie} maxEtiquetas={10} />
      <div className="mt-3 flex gap-4 text-[11px] text-slate-500">
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-indigo-400" /> Chats atendidos por Nora</span>
        <span className="inline-flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-orange-400" /> Pasados a un asesor</span>
      </div>
    </div>
  );
}

function GraficoGasto({ serie }: { serie: Resp["serie"] }) {
  const max = Math.max(0.01, ...serie.map((s) => s.usd));
  return (
    <div>
      <div className="flex h-28 items-end gap-1.5">
        {serie.map((s) => (
          <div key={s.fecha} className="flex h-full min-w-0 flex-1 flex-col justify-end" title={`${diaCorto(s.fecha)} · ${usd(s.usd)}`}>
            <div className="w-full rounded-t-md bg-emerald-400/90 hover:bg-emerald-500" style={{ height: `${(s.usd / max) * 100}%`, minHeight: s.usd ? 3 : 0 }} />
          </div>
        ))}
      </div>
      <EjeDias serie={serie} maxEtiquetas={5} />
    </div>
  );
}

export default function BotAtcDashboard() {
  const [dias, setDias] = useState(14);
  const [d, setD] = useState<Resp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    let vivo = true;
    const traer = () =>
      fetchWithSupabaseSession(`/api/atc-bot/dashboard?dias=${dias}`, { cache: "no-store" })
        .then((r) => r.json())
        .then((j: Resp) => {
          if (!vivo) return;
          if (!j?.ok) setError(j?.error || "No se pudo cargar el tablero.");
          else if (!j.visible) setError("Este tablero lo ven los agentes de Atención al Cliente y los administradores.");
          else {
            setError(null);
            setD(j);
          }
        })
        .catch(() => vivo && setError("No se pudo cargar el tablero."))
        .finally(() => vivo && setCargando(false));
    setCargando(true);
    traer();
    const t = setInterval(traer, 60_000);
    return () => {
      vivo = false;
      clearInterval(t);
    };
  }, [dias]);

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-6">
      <div className="flex flex-wrap items-center gap-3">
        <Link href="/dashboard/conversaciones" className="rounded-lg p-2 text-slate-500 hover:bg-slate-100" aria-label="Volver">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-100 text-indigo-600">
          <Bot className="h-5 w-5" />
        </div>
        <div>
          <h1 className="text-xl font-bold text-slate-900">Nora</h1>
          <p className="text-sm text-slate-500">
            Cómo viene atendiendo la asistente virtual de Atención al Cliente
            {d ? (
              <span className={`ml-2 rounded-full px-2 py-0.5 text-[11px] font-semibold ${d.activo ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                {d.activo ? "Encendido" : "Apagado"}
              </span>
            ) : null}
          </p>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <div className="flex gap-1 rounded-xl border border-slate-200 bg-slate-100/80 p-1">
            {[
              { n: 1, l: "Hoy" },
              { n: 7, l: "7 días" },
              { n: 14, l: "14 días" },
              { n: 30, l: "30 días" },
            ].map((o) => (
              <button
                key={o.n}
                type="button"
                onClick={() => setDias(o.n)}
                className={`rounded-lg px-2.5 py-1 text-xs font-semibold ${dias === o.n ? "bg-white text-slate-900 shadow-sm" : "text-slate-500 hover:text-slate-700"}`}
              >
                {o.l}
              </button>
            ))}
          </div>
          <Link
            href="/dashboard/conversaciones/bot-atc/configuracion"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Settings2 className="h-3.5 w-3.5" /> Configurar y probar
          </Link>
        </div>
      </div>

      {error ? (
        <div className="flex items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          <AlertTriangle className="h-4 w-4" /> {error}
        </div>
      ) : null}

      {!d && cargando ? (
        <div className="flex items-center justify-center gap-2 py-20 text-sm text-slate-500">
          <Loader2 className="h-4 w-4 animate-spin" /> Cargando…
        </div>
      ) : null}

      {d ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Dato etiqueta="Gasto hoy" valor={usd(d.gasto.hoy)} pie={`Este mes ${usd(d.gasto.mes)} · Total ${usd(d.gasto.total)}`} icono={Wallet} tono="text-emerald-500" />
            <Dato
              etiqueta="Chats atendidos"
              valor={String(d.chats.atendidos)}
              pie={`${d.chats.mensajes} mensajes de Nora${d.gasto.porChat != null ? ` · ${usd(d.gasto.porChat, 3)} por chat` : ""}`}
              icono={MessagesSquare}
              tono="text-indigo-500"
            />
            <Dato
              etiqueta="Resueltos sin asesor"
              valor={pct(d.chats.sinAsesor, d.chats.atendidos)}
              pie={`${d.chats.sinAsesor} de ${d.chats.atendidos} chats`}
              icono={CheckCircle2}
              tono="text-emerald-500"
            />
            <Dato
              etiqueta="Pasados a un asesor"
              valor={String(d.chats.derivados)}
              pie={`${d.chats.derivaciones} pedidos${d.chats.urgentes ? ` · ${d.chats.urgentes} urgentes` : ""}`}
              icono={UserRound}
              tono="text-orange-500"
            />
            <Dato etiqueta="Tickets cargados" valor={String(d.tickets.creados)} pie="Para desarrollo / Neurita" icono={Ticket} tono="text-sky-500" />
            <Dato etiqueta="Chats finalizados" valor={String(d.cierres.total)} pie="Cerrados por Nora al terminar el tema" icono={CheckCircle2} tono="text-slate-400" />
            <Dato
              etiqueta="Avisos de resueltos"
              valor={String(d.avisos.enviados)}
              pie={`${d.avisos.confirmados} confirmados · ${d.avisos.conProblema} con problema · ${d.avisos.esperando} esperando`}
              icono={BellRing}
              tono="text-violet-500"
            />
            <Dato
              etiqueta="Preguntas de Neurita"
              valor={String(d.preguntas.enviadas)}
              pie={`${d.preguntas.respondidas} respondidas por el cliente`}
              icono={HelpCircle}
              tono="text-amber-500"
            />
          </div>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <Caja titulo={d.dias === 1 ? "Hoy" : `Chats por día (últimos ${d.dias} días)`}>
              <GraficoDias serie={d.serie} />
            </Caja>
            <Caja titulo="Gasto por día">
              <GraficoGasto serie={d.serie} />
              <p className="mt-3 text-[12px] text-slate-500">
                En el período: <span className="font-semibold text-slate-700">{usd(d.gasto.periodo)}</span>
              </p>
            </Caja>
          </div>

          <div className="grid gap-5 lg:grid-cols-2">
            <Caja titulo="Últimos pases a asesor">
              {d.derivacionesRecientes.length ? (
                <ul className="divide-y divide-slate-100">
                  {d.derivacionesRecientes.map((r, i) => (
                    <li key={i} className="py-2.5">
                      <div className="flex items-center gap-2">
                        <span className="text-[13px] font-semibold text-slate-700">{r.cliente}</span>
                        {r.urgente ? <span className="rounded-full bg-rose-50 px-1.5 text-[10px] font-semibold text-rose-600">Urgente</span> : null}
                        <span className="ml-auto text-[11px] text-slate-400">{hora(r.at)}</span>
                      </div>
                      <p className="mt-0.5 line-clamp-2 text-[12px] text-slate-500">{r.motivo}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-slate-400">Sin pases a asesor en el período.</p>
              )}
            </Caja>
            <div className="space-y-5">
              <Caja titulo="Tickets que cargó">
                {d.tickets.ultimos.length ? (
                  <>
                    <div className="mb-3 flex flex-wrap gap-1.5">
                      {d.tickets.porEstado.map((e) => (
                        <span key={e.estado} className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">
                          {ESTADOS[e.estado] ?? e.estado}: <b>{e.n}</b>
                        </span>
                      ))}
                    </div>
                    <ul className="divide-y divide-slate-100">
                      {d.tickets.ultimos.map((t) => (
                        <li key={t.id} className="flex items-center gap-2 py-2">
                          <Link href={`/dashboard/soporte/tickets/${t.id}`} className="text-[13px] font-semibold text-[#2F7F83] hover:underline">
                            #{t.numero}
                          </Link>
                          <span className="line-clamp-1 flex-1 text-[12px] text-slate-600">{t.asunto}</span>
                          <span className="shrink-0 text-[11px] text-slate-400">{ESTADOS[t.estado] ?? t.estado}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                ) : (
                  <p className="text-sm text-slate-400">Sin tickets en el período.</p>
                )}
              </Caja>
              <Caja titulo="Cómo cerró los chats">
                {d.cierres.porTipo.length ? (
                  <ul className="space-y-1.5">
                    {d.cierres.porTipo.map((c) => (
                      <li key={c.tipo} className="flex items-center justify-between text-[13px]">
                        <span className="text-slate-600">{c.tipo}</span>
                        <span className="font-semibold text-slate-800">{c.n}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-sm text-slate-400">Todavía no cerró chats en el período.</p>
                )}
              </Caja>
            </div>
          </div>
          <p className="text-[11px] text-slate-400">
            El gasto se cuenta desde el 30/12/2026 (antes no se registraba). Se actualiza solo cada minuto.
          </p>
        </>
      ) : null}
    </div>
  );
}
