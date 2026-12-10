"use client";

/**
 * /inventario/categorias-web — Categorías del catálogo de Neura Market: nombre, foto de portada
 * (con su encuadre), si se ven en la web y en el inicio, el orden y sus subcategorías.
 * El sitio las lee de `neura_market.nm_categorias` al cargar. El código (slug) que guardan los
 * productos no se cambia: renombrar solo cambia lo que se muestra.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, ChevronRight, Eye, EyeOff, Home, ImagePlus, Loader2, Pencil, Plus, Trash2, X } from "lucide-react";
import { apiFetch, apiForm } from "@/erp2/lib/api/client-fetch";
import { clienteConfig } from "@/erp2/cliente.config";
import { EncabezadoPagina } from "@/erp2/components/EncabezadoPagina";

const TEAL = clienteConfig.color;
const SITIO = "https://market.neura.com.py/";
const INPUT = "w-full rounded-xl border border-slate-200 px-3 py-2.5 text-sm outline-none transition hover:border-slate-300 focus:border-[var(--brand)] focus:ring-4 focus:ring-[var(--brand-100)]";
const BTN_ICONO = "inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-500 transition hover:bg-slate-100 hover:text-slate-800 disabled:opacity-30";

const ENCUADRES: [string, string][] = [
  ["50% 50%", "Centro"],
  ["50% 25%", "Arriba"],
  ["50% 75%", "Abajo"],
  ["25% 50%", "Izquierda"],
  ["75% 50%", "Derecha"],
];

type Cat = {
  id: string; padre_id: string | null; slug: string; nombre: string; foto_url: string | null; foto_path: string | null;
  foto_pos: string; orden: number; visible: boolean; en_inicio: boolean; productos: number;
};

const urlFoto = (u: string | null) => (!u ? null : /^https?:\/\//.test(u) ? u : SITIO + u.replace(/^\//, ""));

export default function CategoriasWeb() {
  const [cats, setCats] = useState<Cat[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [abierta, setAbierta] = useState<string | null>(null);
  const [nueva, setNueva] = useState("");

  const cargar = useCallback(async () => {
    try {
      const r = await apiFetch<{ categorias: Cat[] }>("/api/categorias-web");
      setCats(r.categorias);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron cargar las categorías");
    }
  }, []);
  useEffect(() => { void cargar(); }, [cargar]);

  const principales = useMemo(() => (cats ?? []).filter((c) => !c.padre_id), [cats]);
  const subsDe = useCallback((id: string) => (cats ?? []).filter((c) => c.padre_id === id), [cats]);

  async function hacer(clave: string, fn: () => Promise<unknown>) {
    setOcupado(clave);
    setError(null);
    try {
      await fn();
      await cargar();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo completar");
    } finally {
      setOcupado(null);
    }
  }
  const patch = (id: string, b: Record<string, unknown>) =>
    hacer(id, () => apiFetch(`/api/categorias-web/${id}`, { method: "PATCH", body: JSON.stringify(b) }));
  const crear = (nombre: string, padre_id: string | null) =>
    hacer(padre_id ?? "nueva", () => apiFetch("/api/categorias-web", { method: "POST", body: JSON.stringify({ nombre, padre_id }) }));
  const borrar = (c: Cat) => {
    if (!window.confirm(`¿Borrar "${c.nombre}"${c.padre_id ? "" : " y sus subcategorías"}? No se puede deshacer.`)) return;
    void hacer(c.id, () => apiFetch(`/api/categorias-web/${c.id}`, { method: "DELETE" }));
  };
  const renombrar = (c: Cat) => {
    const n = window.prompt("Nuevo nombre", c.nombre)?.trim();
    if (n && n !== c.nombre) void patch(c.id, { nombre: n });
  };

  return (
    <div className="space-y-5 pb-10 sm:space-y-6">
      <EncabezadoPagina
        volver={{ href: "/inventario/panel", label: "Inventario" }}
        kicker="Operaciones · Neura Market"
        titulo="Categorías web"
        subtitulo="Las categorías del catálogo de Neura Market: foto, orden, cuáles se ven y cuáles salen en el inicio. Los cambios se ven en la web al recargar."
      />

      {error ? (
        <p className="flex items-center justify-between gap-3 rounded-xl bg-rose-50 px-4 py-2.5 text-sm text-rose-700">
          {error}
          <button type="button" onClick={() => setError(null)} aria-label="Cerrar"><X className="h-4 w-4" /></button>
        </p>
      ) : null}

      <form
        onSubmit={(e) => { e.preventDefault(); if (nueva.trim()) void crear(nueva.trim(), null).then(() => setNueva("")); }}
        className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-end sm:p-5"
      >
        <label className="block flex-1">
          <span className="mb-1.5 block text-xs font-medium text-slate-600">Nueva categoría</span>
          <input value={nueva} onChange={(e) => setNueva(e.target.value)} placeholder="Ej: Celulares" className={INPUT} maxLength={80} />
        </label>
        <button type="submit" disabled={!nueva.trim() || !!ocupado}
          className="inline-flex h-11 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-semibold text-white disabled:opacity-50" style={{ backgroundColor: TEAL }}>
          {ocupado === "nueva" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Crear categoría
        </button>
      </form>

      {!cats ? (
        <p className="flex items-center gap-2 text-sm text-slate-400"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</p>
      ) : (
        <ul className="space-y-3">
          {principales.map((c, i) => (
            <FilaCategoria
              key={c.id}
              c={c}
              subs={subsDe(c.id)}
              primera={i === 0}
              ultima={i === principales.length - 1}
              abierta={abierta === c.id}
              ocupado={ocupado}
              onAbrir={() => setAbierta(abierta === c.id ? null : c.id)}
              patch={patch}
              hacer={hacer}
              crearSub={(n) => crear(n, c.id)}
              borrar={borrar}
              renombrar={renombrar}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function FilaCategoria({
  c, subs, primera, ultima, abierta, ocupado, onAbrir, patch, hacer, crearSub, borrar, renombrar,
}: {
  c: Cat; subs: Cat[]; primera: boolean; ultima: boolean; abierta: boolean; ocupado: string | null; onAbrir: () => void;
  patch: (id: string, b: Record<string, unknown>) => Promise<void>;
  hacer: (clave: string, fn: () => Promise<unknown>) => Promise<void>;
  crearSub: (nombre: string) => Promise<void>;
  borrar: (c: Cat) => void;
  renombrar: (c: Cat) => void;
}) {
  const archivo = useRef<HTMLInputElement>(null);
  const [sub, setSub] = useState("");
  const foto = urlFoto(c.foto_url);
  const esta = ocupado === c.id;

  function subirFoto(f: File | undefined) {
    if (!f) return;
    const form = new FormData();
    form.append("file", f);
    void hacer(c.id, () => apiForm(`/api/categorias-web/${c.id}/foto`, form));
  }

  return (
    <li className={`overflow-hidden rounded-2xl border bg-white shadow-sm ${c.visible ? "border-slate-200" : "border-dashed border-slate-300 opacity-75"}`}>
      <div className="flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
        {/* Foto de portada */}
        <div className="relative h-28 w-full shrink-0 overflow-hidden rounded-xl bg-gradient-to-br from-[#00244A] to-[#1F6FD1] sm:w-44">
          {foto ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={foto} alt={c.nombre} className="h-full w-full object-cover" style={{ objectPosition: c.foto_pos }} />
          ) : (
            <span className="absolute inset-0 flex items-center justify-center px-3 text-center text-xs text-white/80">Sin foto · la web muestra el fondo de marca</span>
          )}
          {esta ? <span className="absolute inset-0 flex items-center justify-center bg-white/60"><Loader2 className="h-5 w-5 animate-spin text-slate-600" /></span> : null}
        </div>

        <div className="min-w-0 flex-1 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-base font-semibold text-slate-900">{c.nombre}</h3>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-600">{c.productos} producto{c.productos === 1 ? "" : "s"}</span>
            {!c.visible ? <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] text-amber-700">Oculta en la web</span> : null}
            {c.en_inicio ? <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] text-sky-700">En el inicio</span> : null}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <input ref={archivo} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
              onChange={(e) => { subirFoto(e.target.files?.[0]); e.target.value = ""; }} />
            <button type="button" disabled={esta} onClick={() => archivo.current?.click()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-1.5 font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50">
              <ImagePlus className="h-4 w-4" /> {foto ? "Cambiar foto" : "Agregar foto"}
            </button>
            {foto ? (
              <>
                <select value={c.foto_pos} disabled={esta} onChange={(e) => void patch(c.id, { foto_pos: e.target.value })}
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-slate-700" aria-label="Encuadre de la foto">
                  {ENCUADRES.some(([v]) => v === c.foto_pos) ? null : <option value={c.foto_pos}>Encuadre actual</option>}
                  {ENCUADRES.map(([v, l]) => <option key={v} value={v}>Encuadre: {l}</option>)}
                </select>
                <button type="button" disabled={esta}
                  onClick={() => { if (window.confirm("¿Quitar la foto?")) void hacer(c.id, () => apiFetch(`/api/categorias-web/${c.id}/foto`, { method: "DELETE" })); }}
                  className="rounded-lg px-2 py-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-50">Quitar foto</button>
              </>
            ) : null}
          </div>
          <p className="text-[11px] text-slate-400">JPG, PNG o WebP, hasta 5 MB. Ideal horizontal (por ejemplo 1200 × 800).</p>
        </div>

        <div className="flex flex-wrap items-center gap-1 sm:flex-col sm:items-end">
          <div className="flex items-center gap-1">
            <button type="button" className={BTN_ICONO} disabled={esta} title={c.visible ? "Ocultar en la web" : "Mostrar en la web"} onClick={() => void patch(c.id, { visible: !c.visible })}>
              {c.visible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            </button>
            <button type="button" className={BTN_ICONO} disabled={esta} title={c.en_inicio ? "Sacar del inicio" : "Mostrar en el inicio"} onClick={() => void patch(c.id, { en_inicio: !c.en_inicio })}
              style={c.en_inicio ? { color: TEAL } : undefined}>
              <Home className="h-4 w-4" />
            </button>
            <button type="button" className={BTN_ICONO} disabled={esta} title="Cambiar nombre" onClick={() => renombrar(c)}><Pencil className="h-4 w-4" /></button>
            <button type="button" className={BTN_ICONO} disabled={esta || primera} title="Subir" onClick={() => void patch(c.id, { mover: "arriba" })}><ArrowUp className="h-4 w-4" /></button>
            <button type="button" className={BTN_ICONO} disabled={esta || ultima} title="Bajar" onClick={() => void patch(c.id, { mover: "abajo" })}><ArrowDown className="h-4 w-4" /></button>
            <button type="button" className={`${BTN_ICONO} hover:!text-rose-600`} disabled={esta || c.productos > 0}
              title={c.productos > 0 ? "Tiene productos: ocultala en vez de borrarla" : "Borrar"} onClick={() => borrar(c)}>
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
          <button type="button" onClick={onAbrir} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-sm text-slate-600 hover:bg-slate-100">
            {subs.length} subcategoría{subs.length === 1 ? "" : "s"}
            <ChevronRight className={`h-4 w-4 transition ${abierta ? "rotate-90" : ""}`} />
          </button>
        </div>
      </div>

      {abierta ? (
        <div className="border-t border-slate-100 bg-slate-50/60 px-4 py-3">
          <ul className="divide-y divide-slate-100">
            {subs.map((s, i) => (
              <li key={s.id} className={`flex items-center gap-2 py-1.5 ${s.visible ? "" : "opacity-60"}`}>
                <span className="min-w-0 flex-1 truncate text-sm text-slate-800">
                  {s.nombre} <span className="text-xs text-slate-400">· {s.productos}</span>
                  {!s.visible ? <span className="ml-2 text-[11px] text-amber-700">oculta</span> : null}
                </span>
                {ocupado === s.id ? <Loader2 className="h-4 w-4 animate-spin text-slate-400" /> : null}
                <button type="button" className={BTN_ICONO} title={s.visible ? "Ocultar en la web" : "Mostrar en la web"} onClick={() => void patch(s.id, { visible: !s.visible })}>
                  {s.visible ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                </button>
                <button type="button" className={BTN_ICONO} title="Cambiar nombre" onClick={() => renombrar(s)}><Pencil className="h-4 w-4" /></button>
                <button type="button" className={BTN_ICONO} disabled={i === 0} title="Subir" onClick={() => void patch(s.id, { mover: "arriba" })}><ArrowUp className="h-4 w-4" /></button>
                <button type="button" className={BTN_ICONO} disabled={i === subs.length - 1} title="Bajar" onClick={() => void patch(s.id, { mover: "abajo" })}><ArrowDown className="h-4 w-4" /></button>
                <button type="button" className={`${BTN_ICONO} hover:!text-rose-600`} disabled={s.productos > 0}
                  title={s.productos > 0 ? "Tiene productos: ocultala en vez de borrarla" : "Borrar"} onClick={() => borrar(s)}>
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
          <form onSubmit={(e) => { e.preventDefault(); if (sub.trim()) void crearSub(sub.trim()).then(() => setSub("")); }} className="mt-2 flex gap-2">
            <input value={sub} onChange={(e) => setSub(e.target.value)} placeholder={`Nueva subcategoría de ${c.nombre}`} maxLength={80}
              className="min-w-0 flex-1 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:border-slate-400" />
            <button type="submit" disabled={!sub.trim() || !!ocupado}
              className="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-sm font-semibold text-white disabled:opacity-50" style={{ backgroundColor: TEAL }}>
              <Plus className="h-4 w-4" /> Agregar
            </button>
          </form>
        </div>
      ) : null}
    </li>
  );
}
