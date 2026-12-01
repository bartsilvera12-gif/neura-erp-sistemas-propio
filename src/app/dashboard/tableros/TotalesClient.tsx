"use client";

/**
 * Tableros › Totales: cuántos proyectos hay de cada tipo (SaaS / ERP, Web, Web + SaaS), de
 * siempre, sin filtro de fechas. Sale de `/api/proyectos/totales` (sin archivados ni cancelados).
 */
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Blocks, Filter, Globe, Layers, Search, Server, X } from "lucide-react";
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
type Grupo = "entregados" | "en_curso" | "pausados";
const GRUPO_LABEL: Record<Grupo, string> = { entregados: "Entregados", en_curso: "En curso", pausados: "Pausados" };
/** Misma regla que los números de las tarjetas: entregado = "publicado", pausado = "pausado", el resto en curso. */
const grupoDe = (codigo: string | null): Grupo => (codigo === "publicado" ? "entregados" : codigo === "pausado" ? "pausados" : "en_curso");
/** Filtro elegido tocando un número de una tarjeta o un estado de la lista. */
type FiltroSel = { tipo: string | null; grupo?: Grupo; estado?: { codigo: string | null; nombre: string } };
const fecha = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—");
const sinTildes = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export default function TotalesClient() {
  const [d, setD] = useState<Datos | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busca, setBusca] = useState("");
  const [filtro, setFiltro] = useState<FiltroSel | null>(null);
  const filtrados = useMemo(() => {
    const q = sinTildes(busca.trim());
    if (!d) return [];
    return d.proyectos.filter((p) => {
      if (filtro?.grupo && grupoDe(p.estado_codigo) !== filtro.grupo) return false;
      if (filtro?.estado && p.estado_codigo !== filtro.estado.codigo) return false;
      if (q && !sinTildes([p.titulo, p.cliente, p.tecnico, p.estado].filter(Boolean).join(" ")).includes(q)) return false;
      return true;
    });
  }, [d, busca, filtro]);

  /** Elige el filtro y baja a la lista (la del tipo, o la primera si es para todos). */
  function elegir(f: FiltroSel) {
    setFiltro(f);
    requestAnimationFrame(() => {
      const el = document.getElementById(f.tipo ? `lista-${f.tipo}` : "listas-totales");
      el?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }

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
            <div
              key={t.tipo_id}
              role="button"
              tabIndex={0}
              onClick={() => elegir({ tipo: t.tipo_id })}
              onKeyDown={(e) => { if (e.key === "Enter") elegir({ tipo: t.tipo_id }); }}
              className={`block cursor-pointer rounded-2xl border bg-white p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${
                filtro?.tipo === t.tipo_id ? "border-[#4FAEB2] ring-2 ring-[#4FAEB2]/20" : "border-slate-200"
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span className={`flex h-9 w-9 items-center justify-center rounded-full ${cfg.fondo} ${cfg.texto}`}>
                  <Icon className="h-4 w-4" />
                </span>
                <span className="text-[13px] font-medium text-slate-600">{cfg.label}</span>
              </div>
              <p className="mt-3 text-4xl font-bold tabular-nums text-slate-900">{fmt(t.total)}</p>
              <p className="mt-1 text-[12px] text-slate-500">
                {(
                  [
                    ["entregados", t.entregados, "text-emerald-600"],
                    ["en_curso", t.en_curso, "text-sky-600"],
                    ["pausados", t.pausados, "text-amber-600"],
                  ] as [Grupo, number, string][]
                )
                  .filter(([g, n]) => g !== "pausados" || n > 0)
                  .map(([g, n, color], i) => (
                    <span key={g}>
                      {i > 0 ? <span className="mx-1.5 text-slate-300">·</span> : null}
                      <button
                        type="button"
                        onClick={(e) => { e.stopPropagation(); elegir({ tipo: t.tipo_id, grupo: g }); }}
                        className={`rounded ${color} hover:underline ${filtro?.tipo === t.tipo_id && filtro.grupo === g ? "font-semibold underline" : ""}`}
                        title={`Ver ${GRUPO_LABEL[g].toLowerCase()} de ${cfg.label}`}
                      >
                        {fmt(n)} {GRUPO_LABEL[g].toLowerCase()}
                      </button>
                    </span>
                  ))}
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

      {/* Las tres listas: cada proyecto con su cliente, estado, técnico y fechas. */}
      <div id="listas-totales" className="flex scroll-mt-4 flex-wrap items-center gap-2">
      <div className="relative w-full max-w-md">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          value={busca}
          onChange={(e) => setBusca(e.target.value)}
          placeholder="Buscar proyecto, cliente, técnico o estado…"
          className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-[#4FAEB2] focus:ring-2 focus:ring-[#4FAEB2]/20"
        />
      </div>
      {filtro && (filtro.grupo || filtro.estado || filtro.tipo) ? (
        <span className="inline-flex items-center gap-1.5 rounded-full border border-[#4FAEB2]/40 bg-[#4FAEB2]/10 py-1 pl-3 pr-1.5 text-[12px] font-medium text-[#2F6E71]">
          <Filter className="h-3.5 w-3.5" />
          {[
            filtro.tipo ? (() => { const t = d.tipos.find((x) => x.tipo_id === filtro.tipo); return t ? ((t.codigo && TIPO[t.codigo]?.label) || t.nombre) : null; })() : null,
            filtro.grupo ? GRUPO_LABEL[filtro.grupo] : null,
            filtro.estado ? filtro.estado.nombre : null,
          ].filter(Boolean).join(" · ")}
          <button type="button" onClick={() => setFiltro(null)} aria-label="Quitar filtro" className="rounded-full p-0.5 hover:bg-[#4FAEB2]/20">
            <X className="h-3.5 w-3.5" />
          </button>
        </span>
      ) : null}
      </div>
      {d.tipos.map((t) => {
        const cfg = (t.codigo && TIPO[t.codigo]) || { icon: Layers, label: t.nombre, fondo: "bg-slate-100", texto: "text-slate-600" };
        const Icon = cfg.icon;
        if (filtro?.tipo && filtro.tipo !== t.tipo_id) return null;
        const filas = filtrados.filter((p) => p.tipo_id === t.tipo_id);
        // Con un filtro de estado, las listas que quedan vacías no aportan: se ocultan.
        if ((filtro?.grupo || filtro?.estado) && !filtro.tipo && filas.length === 0) return null;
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
                            <button
                              type="button"
                              onClick={() => elegir({ tipo: filtro?.tipo ?? null, estado: { codigo: p.estado_codigo, nombre: p.estado ?? "" } })}
                              title={`Ver solo "${p.estado}"`}
                              className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11.5px] text-slate-700 transition hover:border-slate-400 ${
                                filtro?.estado?.codigo === p.estado_codigo ? "border-[#4FAEB2] bg-[#4FAEB2]/10" : "border-slate-200 bg-white"
                              }`}
                            >
                              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: p.estado_color || "#94a3b8" }} />
                              {p.estado}
                            </button>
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
