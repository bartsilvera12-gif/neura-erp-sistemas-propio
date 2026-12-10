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
 *  - foto_portada_url (opcional; si falta, la web usa la foto del producto) + galeria (URLs — el upload directo se agrega en PR
 *    siguiente usando el bucket productos-imagenes).
 *
 * El componente NO llama APIs: solo lee/escribe el estado que recibe por
 * props. La página contenedora decide cuándo persistir (POST / PATCH).
 */
import { useMemo } from "react";
import {
  CATEGORIAS_WEB,
  listSubcategoriasWeb,
} from "@/lib/inventario/categorias-web";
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
  valor: PublicacionWebEstado;
  onChange: (v: PublicacionWebEstado) => void;
}

export default function SeccionPublicacionWeb({ nombre, valor, onChange }: Props) {
  const subs = useMemo(() => listSubcategoriasWeb(valor.categoria_web), [valor.categoria_web]);

  function set<K extends keyof PublicacionWebEstado>(k: K, v: PublicacionWebEstado[K]) {
    onChange({ ...valor, [k]: v });
  }

  const galeriaUrls = valor.galeria.map((g) => g.url).join("\n");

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
            {CATEGORIAS_WEB.map((c) => (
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

      <label className="block text-sm">
        <span className="block text-slate-600 mb-1">
          Galería (una URL por línea)
        </span>
        <textarea
          className="w-full rounded border border-slate-300 px-2 py-1 font-mono text-xs"
          rows={3}
          value={galeriaUrls}
          onChange={(e) => {
            const urls = e.target.value
              .split(/\n+/)
              .map((u) => u.trim())
              .filter(Boolean);
            set(
              "galeria",
              urls.map((url, i) => ({ path: "", url, orden: i }))
            );
          }}
          placeholder={"https://…\nhttps://…"}
        />
      </label>

      <p className="text-xs text-slate-500">
        En la web se muestra la foto del producto. Completá la portada solo si
        querés una imagen distinta.
      </p>
    </fieldset>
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
