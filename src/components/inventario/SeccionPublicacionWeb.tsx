"use client";

/**
 * Sección "Publicación en Neura Market" del formulario de producto.
 *
 * Maneja los campos web (ver `productos.publicado_web` y aliados):
 *  - publicado_web + destacado (toggles)
 *  - marca (texto libre)
 *  - categoría_web / subcategoría_web (dropdowns en cadena)
 *  - slug (editable, con botón para regenerar desde el nombre)
 *  - descripcion_web (textarea)
 *  - foto_portada_url (opcional; si falta, la web usa la foto del producto)
 *  - galeria: fotos subidas a productos-imagenes vía /api/productos/[id]/galeria
 *    (subir/quitar persiste al instante; el orden se guarda con el formulario).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { CATEGORIAS_WEB, type CategoriaWeb } from "@/lib/inventario/categorias-web";
import { apiFetch } from "@/erp2/lib/api/client-fetch";
import { slugifyNombre } from "@/lib/inventario/slug";

export interface PublicacionWebEstado {
  publicado_web: boolean;
  destacado: boolean;
  marca: string;
  categoria_web: string;
  subcategoria_web: string;
  slug: string;
  descripcion_web: string;
  foto_portada_url: string;
  galeria: { path: string; url: string; orden: number }[];
}

export const PUBLICACION_WEB_INICIAL: PublicacionWebEstado = {
  publicado_web: false,
  destacado: false,
  marca: "",
  categoria_web: "",
  subcategoria_web: "",
  slug: "",
  descripcion_web: "",
  foto_portada_url: "",
  galeria: [],
};

interface Props {
  nombre: string;
  /** Sin id (alta) la galería no se puede subir todavía: el producto tiene que existir. */
  productoId?: string;
  valor: PublicacionWebEstado;
  onChange: (v: PublicacionWebEstado) => void;
}

/**
 * Categorías de Inventario → Categorías web (incluye las ocultas: un producto puede seguir en una).
 * Si la API falla, la lista fija de siempre.
 */
function useCategoriasWeb(): CategoriaWeb[] {
  const [lista, setLista] = useState<CategoriaWeb[]>(CATEGORIAS_WEB);
  useEffect(() => {
    let vivo = true;
    type Fila = { id: string; padre_id: string | null; slug: string; nombre: string; visible: boolean };
    apiFetch<{ categorias: Fila[] }>("/api/categorias-web")
      .then(({ categorias: filas }) => {
        if (!vivo || !filas?.length) return;
        const oculta = (f: Fila) => (f.visible ? "" : " (oculta)");
        setLista(
          filas.filter((f) => !f.padre_id).map((c) => ({
            id: c.slug,
            name: c.nombre + oculta(c),
            subs: filas.filter((f) => f.padre_id === c.id).map((x) => ({ id: x.slug, name: x.nombre + oculta(x) })),
          }))
        );
      })
      .catch(() => {});
    return () => { vivo = false; };
  }, []);
  return lista;
}

export default function SeccionPublicacionWeb({ nombre, productoId, valor, onChange }: Props) {
  const categorias = useCategoriasWeb();
  const subs = useMemo(() => categorias.find((c) => c.id === valor.categoria_web)?.subs ?? [], [categorias, valor.categoria_web]);
  // Las subidas son async y en serie: cada una tiene que partir del estado más reciente.
  const valorRef = useRef(valor);
  useEffect(() => {
    valorRef.current = valor;
  }, [valor]);

  function set<K extends keyof PublicacionWebEstado>(k: K, v: PublicacionWebEstado[K]) {
    onChange({ ...valor, [k]: v });
  }

  return (
    <fieldset className="rounded-lg border border-slate-200 p-4 space-y-3 bg-slate-50/40">
      <legend className="px-2 text-sm font-semibold text-slate-700">
        Publicación en Neura Market
      </legend>

      <div className="flex flex-wrap gap-4">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={valor.publicado_web}
            onChange={(e) => {
              const pub = e.target.checked;
              // Al despublicar, apagamos también destacado.
              onChange({
                ...valor,
                publicado_web: pub,
                destacado: pub ? valor.destacado : false,
                // Autogenera slug la primera vez que se marca publicar.
                slug: pub && !valor.slug ? slugifyNombre(nombre || "") : valor.slug,
              });
            }}
          />
          <span>Publicar en web</span>
        </label>
        <label
          className={`flex items-center gap-2 text-sm ${
            valor.publicado_web ? "" : "opacity-50"
          }`}
        >
          <input
            type="checkbox"
            disabled={!valor.publicado_web}
            checked={valor.destacado}
            onChange={(e) => set("destacado", e.target.checked)}
          />
          <span>Destacar en portada</span>
        </label>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="block text-slate-600 mb-1">Marca</span>
          <input
            type="text"
            className="w-full rounded border border-slate-300 px-2 py-1"
            value={valor.marca}
            onChange={(e) => set("marca", e.target.value)}
            placeholder="Ej: ASUS, EPSON, FTX…"
          />
        </label>
        <label className="block text-sm">
          <span className="block text-slate-600 mb-1">Categoría web</span>
          <select
            className="w-full rounded border border-slate-300 px-2 py-1 bg-white"
            value={valor.categoria_web}
            onChange={(e) =>
              onChange({ ...valor, categoria_web: e.target.value, subcategoria_web: "" })
            }
          >
            <option value="">— sin categoría —</option>
            {categorias.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          <span className="block text-slate-600 mb-1">Subcategoría web</span>
          <select
            className="w-full rounded border border-slate-300 px-2 py-1 bg-white"
            value={valor.subcategoria_web}
            disabled={!valor.categoria_web}
            onChange={(e) => set("subcategoria_web", e.target.value)}
          >
            <option value="">— sin subcategoría —</option>
            {subs.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block text-sm">
          <span className="block text-slate-600 mb-1">Slug (URL)</span>
          <div className="flex gap-1">
            <input
              type="text"
              className="flex-1 rounded border border-slate-300 px-2 py-1 font-mono text-xs"
              value={valor.slug}
              onChange={(e) => set("slug", e.target.value)}
              placeholder="producto-ejemplo-2kg"
            />
            <button
              type="button"
              className="text-xs rounded border border-slate-300 bg-white px-2 hover:bg-slate-100"
              onClick={() => set("slug", slugifyNombre(nombre || ""))}
              title="Regenerar desde el nombre"
            >
              Auto
            </button>
          </div>
        </label>
      </div>

      <label className="block text-sm">
        <span className="block text-slate-600 mb-1">Descripción (detalle público)</span>
        <textarea
          className="w-full rounded border border-slate-300 px-2 py-1"
          rows={3}
          value={valor.descripcion_web}
          onChange={(e) => set("descripcion_web", e.target.value)}
          placeholder="Qué trae, especificaciones, garantía, uso recomendado…"
        />
      </label>

      <label className="block text-sm">
        <span className="block text-slate-600 mb-1">Foto de portada distinta (opcional)</span>
        <input
          type="url"
          className="w-full rounded border border-slate-300 px-2 py-1"
          value={valor.foto_portada_url}
          onChange={(e) => set("foto_portada_url", e.target.value)}
          placeholder="Vacío = usa la foto del producto"
        />
        {valor.foto_portada_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={valor.foto_portada_url}
            alt="Portada"
            className="mt-2 h-20 w-20 rounded object-cover border border-slate-200"
          />
        )}
      </label>

      <p className="text-xs text-slate-500">
        En la web se muestra la foto del producto. Completá la portada solo si
        querés una imagen distinta.
      </p>

      <GaleriaWeb
        productoId={productoId}
        galeria={valor.galeria}
        onChange={(g) => onChange({ ...valorRef.current, galeria: g })}
      />

    </fieldset>
  );
}

type FotoGaleria = PublicacionWebEstado["galeria"][number];

function GaleriaWeb({
  productoId,
  galeria,
  onChange,
}: {
  productoId?: string;
  galeria: FotoGaleria[];
  onChange: (g: FotoGaleria[]) => void;
}) {
  const [subiendo, setSubiendo] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const galeriaRef = useRef(galeria);
  useEffect(() => {
    galeriaRef.current = galeria;
  }, [galeria]);

  const ordenar = (g: FotoGaleria[]) => g.map((f, i) => ({ ...f, orden: i }));

  async function subir(files: FileList | null) {
    if (!productoId || !files?.length) return;
    setError(null);
    const lista = Array.from(files);
    setSubiendo(lista.length);
    for (const f of lista) {
      try {
        const form = new FormData();
        form.append("file", f);
        const res = await fetch(`/api/productos/${productoId}/galeria`, {
          method: "POST",
          body: form,
          credentials: "include",
        });
        const json = await res.json();
        if (!res.ok || !json?.success) {
          setError(json?.error ?? `No se pudo subir ${f.name}`);
          break;
        }
        const g = ordenar([...galeriaRef.current, json.data.item as FotoGaleria]);
        galeriaRef.current = g;
        onChange(g);
      } catch {
        setError("Error de red al subir la foto");
        break;
      } finally {
        setSubiendo((n) => Math.max(0, n - 1));
      }
    }
    setSubiendo(0);
    if (fileRef.current) fileRef.current.value = "";
  }

  async function quitar(i: number) {
    const foto = galeria[i];
    setError(null);
    if (foto.path && productoId) {
      try {
        const res = await fetch(
          `/api/productos/${productoId}/galeria?path=${encodeURIComponent(foto.path)}`,
          { method: "DELETE", credentials: "include" }
        );
        const json = await res.json();
        if (!res.ok || !json?.success) {
          setError(json?.error ?? "No se pudo quitar la foto");
          return;
        }
      } catch {
        setError("Error de red al quitar la foto");
        return;
      }
    }
    onChange(ordenar(galeriaRef.current.filter((f) => f !== foto)));
  }

  function mover(i: number, delta: -1 | 1) {
    const j = i + delta;
    if (j < 0 || j >= galeria.length) return;
    const g = [...galeria];
    [g[i], g[j]] = [g[j], g[i]];
    onChange(ordenar(g));
  }

  return (
    <div className="text-sm">
      <span className="block text-slate-600 mb-1">Galería (fotos extra en la ficha web)</span>
      {!productoId ? (
        <p className="text-xs text-slate-500">Guardá el producto para poder subir fotos a la galería.</p>
      ) : (
        <>
          <div className="flex flex-wrap gap-2">
            {galeria.map((f, i) => (
              <div key={f.path || f.url} className="relative w-24">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={f.url}
                  alt={`Foto ${i + 1}`}
                  className="h-24 w-24 rounded border border-slate-200 object-cover bg-white"
                />
                <button
                  type="button"
                  onClick={() => quitar(i)}
                  aria-label={`Quitar foto ${i + 1}`}
                  className="absolute -top-2 -right-2 h-6 w-6 rounded-full bg-white border border-slate-300 text-red-600 text-xs shadow hover:bg-red-50"
                >
                  ✕
                </button>
                <div className="mt-1 flex justify-between">
                  <button
                    type="button"
                    disabled={i === 0}
                    onClick={() => mover(i, -1)}
                    aria-label="Mover a la izquierda"
                    className="px-2 text-slate-500 disabled:opacity-30"
                  >
                    ←
                  </button>
                  <button
                    type="button"
                    disabled={i === galeria.length - 1}
                    onClick={() => mover(i, 1)}
                    aria-label="Mover a la derecha"
                    className="px-2 text-slate-500 disabled:opacity-30"
                  >
                    →
                  </button>
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              disabled={subiendo > 0}
              className="h-24 w-24 rounded border-2 border-dashed border-slate-300 text-slate-500 text-xs hover:bg-slate-100 disabled:opacity-50"
            >
              {subiendo > 0 ? `Subiendo… (${subiendo})` : "+ Agregar fotos"}
            </button>
            <input
              ref={fileRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              className="hidden"
              onChange={(e) => subir(e.target.files)}
            />
          </div>
          <p className="mt-1 text-xs text-slate-400">
            JPG, PNG o WebP — máx. 5 MB c/u, hasta 10 fotos. Las fotos se guardan al subirlas; el orden, al guardar el producto.
          </p>
        </>
      )}
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
    </div>
  );
}

/** Traduce el estado del form al shape que espera la API (POST/PATCH). */
export function publicacionWebToApiBody(
  v: PublicacionWebEstado
): Record<string, unknown> {
  return {
    publicado_web: !!v.publicado_web,
    destacado: !!v.destacado && !!v.publicado_web,
    marca: v.marca.trim() || null,
    categoria_web: v.categoria_web || null,
    subcategoria_web: v.subcategoria_web || null,
    slug: v.slug.trim() || null,
    descripcion_web: v.descripcion_web || null,
    foto_portada_url: v.foto_portada_url.trim() || null,
    galeria: v.galeria,
  };
}

/** Mapea una respuesta de la API al estado del form. */
export function publicacionWebFromApi(p: Partial<{
  publicado_web: boolean;
  destacado: boolean;
  marca: string | null;
  categoria_web: string | null;
  subcategoria_web: string | null;
  slug: string | null;
  descripcion_web: string | null;
  foto_portada_url: string | null;
  galeria: { path: string; url: string; orden: number }[];
}>): PublicacionWebEstado {
  return {
    publicado_web: !!p.publicado_web,
    destacado: !!p.destacado,
    marca: p.marca ?? "",
    categoria_web: p.categoria_web ?? "",
    subcategoria_web: p.subcategoria_web ?? "",
    slug: p.slug ?? "",
    descripcion_web: p.descripcion_web ?? "",
    foto_portada_url: p.foto_portada_url ?? "",
    galeria: Array.isArray(p.galeria) ? p.galeria : [],
  };
}
