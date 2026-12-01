"use client";

/**
 * Tableros › Totales: cuántos proyectos hay de cada tipo (SaaS / ERP, Web, Web + SaaS), de
 * siempre, sin filtro de fechas. Sale de `/api/proyectos/totales` (sin archivados ni cancelados).
 */
import { useEffect, useState } from "react";
import { Blocks, Globe, Layers, Server } from "lucide-react";
import type { ComponentType } from "react";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";

type Fila = { tipo_id: string; nombre: string; codigo: string | null; total: number; entregados: number; en_curso: number; pausados: number };
type Datos = { tipos: Fila[]; total: number; cancelados: number };

const TIPO: Record<string, { icon: ComponentType<{ className?: string }>; label: string; fondo: string; texto: string }> = {
  saas: { icon: Server, label: "Todos los ERP", fondo: "bg-violet-50", texto: "text-violet-600" },
  web: { icon: Globe, label: "Todas las páginas web", fondo: "bg-sky-50", texto: "text-sky-600" },
  web_saas: { icon: Blocks, label: "Todos los Web + ERP", fondo: "bg-orange-50", texto: "text-orange-600" },
};

const fmt = (n: number) => n.toLocaleString("es-PY");

export default function TotalesClient() {
  const [d, setD] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let vivo = true;
    fetchWithSupabaseSession("/api/proyectos/totales", { cache: "no-store" })
      .then(async (r) => {
        const j = (await r.json().catch(() => ({}))) as { success?: boolean; data?: Datos; error?: string };
        if (!vivo) return;
        if (!r.ok || !j.success || !j.data) setError(j.error ?? "No se pudieron cargar los totales");
        else setD(j.data);
      })
      .catch(() => vivo && setError("No se pudieron cargar los totales"));
    return () => {
      vivo = false;
    };
  }, []);

  if (error) return <p className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</p>;
  if (!d) return <p className="py-10 text-center text-sm text-slate-400">Cargando…</p>;

  return (
    <div className="space-y-4">
      <p className="text-[11px] text-slate-400">De siempre, sin filtro de fechas. No cuenta los proyectos archivados ni los cancelados.</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {d.tipos.map((t) => {
          const cfg = (t.codigo && TIPO[t.codigo]) || { icon: Layers, label: t.nombre, fondo: "bg-slate-100", texto: "text-slate-600" };
          const Icon = cfg.icon;
          return (
            <div key={t.tipo_id} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center gap-2.5">
                <span className={`flex h-9 w-9 items-center justify-center rounded-full ${cfg.fondo} ${cfg.texto}`}>
                  <Icon className="h-4 w-4" />
                </span>
                <span className="text-[13px] font-medium text-slate-600">{cfg.label}</span>
              </div>
              <p className="mt-3 text-4xl font-bold tabular-nums text-slate-900">{fmt(t.total)}</p>
              <p className="mt-1 text-[12px] text-slate-500">
                <span className="text-emerald-600">{fmt(t.entregados)} entregados</span>
                <span className="mx-1.5 text-slate-300">·</span>
                <span className="text-sky-600">{fmt(t.en_curso)} en curso</span>
                {t.pausados ? (
                  <>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span className="text-amber-600">{fmt(t.pausados)} pausados</span>
                  </>
                ) : null}
              </p>
            </div>
          );
        })}
        <div className="rounded-2xl border border-[#4FAEB2]/30 bg-[#4FAEB2]/5 p-5 shadow-sm">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#4FAEB2]/15 text-[#2F6E71]">
              <Layers className="h-4 w-4" />
            </span>
            <span className="text-[13px] font-medium text-slate-600">Total de proyectos</span>
          </div>
          <p className="mt-3 text-4xl font-bold tabular-nums text-slate-900">{fmt(d.total)}</p>
          <p className="mt-1 text-[12px] text-slate-500">{d.cancelados ? `${fmt(d.cancelados)} cancelados aparte` : "sin cancelados"}</p>
        </div>
      </div>
    </div>
  );
}
