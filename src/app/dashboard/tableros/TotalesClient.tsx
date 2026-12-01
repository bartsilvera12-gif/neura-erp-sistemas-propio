"use client";

/**
 * Tableros › Totales: cuántos proyectos hay de cada tipo (SaaS / ERP, Web, Web + SaaS), de
 * siempre, sin filtro de fechas. Sale de `/api/proyectos/totales` (sin archivados ni cancelados).
 */
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Blocks, Globe, Layers, Search, Server } from "lucide-react";
import type { ComponentType } from "react";
import { fetchWithSupabaseSession } from "@/lib/api/fetch-with-supabase-session";

type Fila = { tipo_id: string; nombre: string; codigo: string | null; total: number; entregados: number; en_curso: number; pausados: number };
type Proyecto = {
  id: string; titulo: string; tipo_id: string | null; cliente: string | null; tecnico: string | null;
  estado: string | null; estado_codigo: string | null; estado_color: string | null; ingreso: string | null; entrega: string | null;
};
type Datos = { tipos: Fila[]; total: number; cancelados: number; proyectos: Proyecto[] };

const TIPO: Record<string, { icon: ComponentType<{ className?: string }>; label: string; fondo: string; texto: string }> = {
  saas: { icon: Server, label: "Todos los ERP", fondo: "bg-violet-50", texto: "text-violet-600" },
  web: { icon: Globe, label: "Todas las páginas web", fondo: "bg-sky-50", texto: "text-sky-600" },
  web_saas: { icon: Blocks, label: "Todos los Web + ERP", fondo: "bg-orange-50", texto: "text-orange-600" },
};

const fmt = (n: number) => n.toLocaleString("es-PY");
const fecha = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—");
const sinTildes = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export default function TotalesClient() {
  const [d, setD] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const filtrados = useMemo(() => {
    const q = sinTildes(busca.trim());
    if (!d) return [];
    if (!q) return d.proyectos;
    return d.proyectos.filter((p) => sinTildes([p.titulo, p.cliente, p.tecnico, p.estado].filter(Boolean).join(" ")).includes(q));
  }, [d, busca]);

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
            <a key={t.tipo_id} href={`#lista-${t.tipo_id}`} className="block rounded-2xl border border-slate-200 bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md">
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
            </a>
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

      {/* Las tres listas: cada proyecto con su cliente, estado, técnico y fechas. */}
      <div className="relative max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar proyecto, cliente, técnico o estado…"
          className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-[#4FAEB2] focus:ring-2 focus:ring-[#4FAEB2]/20"
        />
      </div>
      {d.tipos.map((t) => {
        const cfg = (t.codigo && TIPO[t.codigo]) || { icon: Layers, label: t.nombre, fondo: "bg-slate-100", texto: "text-slate-600" };
        const Icon = cfg.icon;
        const filas = filtrados.filter((p) => p.tipo_id === t.tipo_id);
        return (
          <section key={t.tipo_id} id={`lista-${t.tipo_id}`} className="scroll-mt-4 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="flex items-center gap-2.5 border-b border-slate-100 px-5 py-3">
              <span className={`flex h-7 w-7 items-center justify-center rounded-full ${cfg.fondo} ${cfg.texto}`}>
                <Icon className="h-3.5 w-3.5" />
              </span>
              <h3 className="text-[13.5px] font-semibold text-slate-800">{cfg.label}</h3>
              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{fmt(filas.length)}</span>
            </div>
            {filas.length === 0 ? (
              <p className="px-5 py-6 text-center text-sm text-slate-400">{busca ? "Ninguno coincide con la búsqueda" : "Sin proyectos"}</p>
            ) : (
              <div className="max-h-[420px] overflow-auto">
                <table className="w-full min-w-[760px] text-left text-[12.5px]">
                  <thead className="sticky top-0 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="px-5 py-2">Proyecto</th>
                      <th className="px-3 py-2">Cliente</th>
                      <th className="px-3 py-2">Estado</th>
                      <th className="px-3 py-2">Técnico</th>
                      <th className="px-3 py-2">Ingreso</th>
                      <th className="px-3 py-2">Entrega</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filas.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <td className="px-5 py-2">
                          <Link href={`/dashboard/proyectos/${p.id}`} className="font-medium text-slate-800 hover:text-[#2F6E71] hover:underline">
                            {p.titulo}
                          </Link>
                        </td>
                        <td className="px-3 py-2 text-slate-600">{p.cliente ?? "—"}</td>
                        <td className="px-3 py-2">
                          {p.estado ? (
                            <span
                              className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11.5px] text-slate-700"
                            >
                              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: p.estado_color || "#94a3b8" }} />
                              {p.estado}
                            </span>
                          ) : "—"}
                        </td>
                        <td className="px-3 py-2 text-slate-600">{p.tecnico ?? "—"}</td>
                        <td className="px-3 py-2 tabular-nums text-slate-500">{fecha(p.ingreso)}</td>
                        <td className="px-3 py-2 tabular-nums text-slate-500">{fecha(p.entrega)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
