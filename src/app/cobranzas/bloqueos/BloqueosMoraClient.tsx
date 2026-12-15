"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";

type Cliente = {
  cliente_id: string;
  cliente: string;
  servicio: string;
  cuotas_vencidas: number;
  deuda: number;
  promesa_fecha: string | null;
  corte: string;
  motivo?: "sin_promesa" | "promesa_incumplida";
  accion?: "bloquear" | "ya_bloqueado" | "sin_dominio" | "sin_proyecto" | "no_responde";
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

const fmtFecha = (s: string | null | undefined) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s ?? "");
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "—";
};
const fmtGs = (n: number) => `Gs. ${Math.round(n || 0).toLocaleString("es-PY")}`;

const ACCION: Record<NonNullable<Cliente["accion"]>, { texto: string; clase: string }> = {
  bloquear: { texto: "Se bloquea", clase: "bg-rose-50 text-rose-700 border-rose-200" },
  ya_bloqueado: { texto: "Ya bloqueado", clase: "bg-slate-100 text-slate-600 border-slate-200" },
  sin_dominio: { texto: "Falta cargar el dominio", clase: "bg-amber-50 text-amber-700 border-amber-200" },
  sin_proyecto: { texto: "Sin proyecto vinculado", clase: "bg-amber-50 text-amber-700 border-amber-200" },
  no_responde: { texto: "El sitio no tiene el bloqueo instalado", clase: "bg-amber-50 text-amber-700 border-amber-200" },
};

function Tabla({ filas, conAccion, vacio }: { filas: Cliente[]; conAccion: boolean; vacio: string }) {
  if (filas.length === 0) return <p className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-6 text-center text-sm text-slate-500">{vacio}</p>;
  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          <tr>
            <th className="px-3 py-2.5">Cliente</th>
            <th className="px-3 py-2.5">Servicio</th>
            <th className="px-3 py-2.5 text-right">Cuotas vencidas</th>
            <th className="px-3 py-2.5 text-right">Deuda</th>
            <th className="px-3 py-2.5">Promesa de pago</th>
            {conAccion ? <th className="px-3 py-2.5">Qué pasa</th> : <th className="px-3 py-2.5">Cubierto hasta</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {filas.map((c) => {
            const a = c.accion ? ACCION[c.accion] : null;
            return (
              <tr key={c.cliente_id}>
                <td className="px-3 py-2.5 font-medium text-slate-800">
                  {c.cliente}
                  {c.dominios && c.dominios.length > 0 ? <span className="block text-xs font-normal text-slate-400">{c.dominios.join(", ")}</span> : null}
                </td>
                <td className="px-3 py-2.5 text-xs text-slate-600">{c.servicio}</td>
                <td className="px-3 py-2.5 text-right tabular-nums text-slate-700">{c.cuotas_vencidas}</td>
                <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-rose-700 whitespace-nowrap">{fmtGs(c.deuda)}</td>
                <td className="px-3 py-2.5 text-xs text-slate-600 whitespace-nowrap">
                  {c.promesa_fecha ? fmtFecha(c.promesa_fecha) : "Sin promesa"}
                  {c.motivo === "promesa_incumplida" ? <span className="block text-rose-600">no se cumplió</span> : null}
                </td>
                {conAccion ? (
                  <td className="px-3 py-2.5">
                    {a ? <span className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${a.clase}`}>{a.texto}</span> : null}
                  </td>
                ) : (
                  <td className="px-3 py-2.5 text-xs text-slate-600 whitespace-nowrap">
                    {c.promesa_fecha && c.promesa_fecha >= c.corte ? `${fmtFecha(c.promesa_fecha)} (promesa)` : `${fmtFecha(c.corte)} (corte)`}
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export default function BloqueosMoraClient() {
  const [datos, setDatos] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(true);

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

  const simulacion = datos?.modo !== "activo";

  return (
    <div className="space-y-6 pb-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link href="/cobranzas" className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 no-underline hover:text-slate-800">
            <ArrowLeft className="h-3.5 w-3.5" /> Volver a Cobranzas
          </Link>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-slate-900">Bloqueos por falta de pago</h1>
          <p className="mt-1 max-w-3xl text-sm text-slate-500">
            Clientes de ERP y Web con cuota de mensualidad vencida. El día {datos?.dia_corte ?? 13} se bloquea a quien no tiene promesa de pago; con promesa, se
            bloquea al día siguiente de la fecha prometida si no pagó. Se desbloquea solo cuando el pago queda aprobado o cuando se carga una promesa de
            pago vigente.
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

      {datos ? (
        <div className={`rounded-xl border px-4 py-3 text-sm ${simulacion ? "border-amber-200 bg-amber-50 text-amber-800" : "border-rose-200 bg-rose-50 text-rose-800"}`}>
          {simulacion ? (
            <>
              <b>Modo simulación.</b> El sistema calcula y avisa, pero no bloquea a nadie. Lo que dice &quot;Se bloquea&quot; es lo que pasaría con el bloqueo activado.
            </>
          ) : (
            <>
              <b>Bloqueo automático activado.</b> Los clientes marcados &quot;Se bloquea&quot; quedan sin acceso en la próxima corrida (cada 15 minutos, desde las 08:00).
            </>
          )}
        </div>
      ) : null}

      {error ? <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p> : null}
      {cargando && !datos ? <p className="text-sm text-slate-400">Cargando…</p> : null}

      {datos ? (
        <>
          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-800">Les toca bloqueo hoy ({datos.caen_hoy.length})</h2>
            <Tabla filas={datos.caen_hoy} conAccion vacio="Hoy no le toca bloqueo a nadie." />
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-800">Caen mañana si no pagan ({datos.caen_manana.length})</h2>
            <Tabla filas={datos.caen_manana} conAccion vacio="Mañana no cae nadie nuevo." />
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-800">Con cuota vencida pero todavía cubiertos ({datos.cubiertos.length})</h2>
            <Tabla filas={datos.cubiertos} conAccion={false} vacio="No hay clientes cubiertos por promesa o por el corte." />
          </section>

          <section className="space-y-2">
            <h2 className="text-base font-semibold text-slate-800">Últimas corridas</h2>
            {datos.corridas.length === 0 ? (
              <p className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-6 text-center text-sm text-slate-500">Todavía no corrió ninguna vez.</p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
                {datos.corridas.map((c) => {
                  const d = c.detalle ?? {};
                  const n = (k: string) => (Array.isArray(d[k]) ? d[k].length : 0);
                  return (
                    <li key={c.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2.5">
                      <span className="font-medium text-slate-800">{fmtFecha(c.fecha)}</span>
                      <span className="text-slate-600">{c.tipo === "bloqueo" ? "Bloqueo del día" : "Aviso de la víspera"}</span>
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-slate-600">{c.modo === "activo" ? "Activo" : "Simulación"}</span>
                      <span className="text-xs text-slate-500">
                        {c.tipo === "bloqueo"
                          ? `${n("bloqueados")} ${c.modo === "activo" ? "bloqueados" : "se habrían bloqueado"} · ${n("no_se_pudo")} no se pudo · ${n("ya_bloqueados")} ya estaban`
                          : `${n("caen_manana")} caían al día siguiente`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      ) : null}
    </div>
  );
}
