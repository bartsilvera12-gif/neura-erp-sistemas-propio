"use client";

/**
 * Lo de Neura Market de una categoría del inventario: foto de portada y su encuadre, si se ve
 * en la web, si sale en el inicio y el orden. Las subcategorías solo se muestran u ocultan
 * (en la web no llevan foto). Cada cambio se guarda al instante; la web lo ve al recargar.
 */
import { useRef, useState } from "react";
import { ImagePlus, Loader2, X } from "lucide-react";
import { apiFetch, apiForm } from "@/erp2/lib/api/client-fetch";
import { invalidar } from "@/erp2/lib/api/cache-cliente";
import { clienteConfig } from "@/erp2/cliente.config";
import type { Categoria } from "./categorias";

const TEAL = clienteConfig.color;
const SITIO = "https://market.neura.com.py/";
const ENCUADRES: [string, string][] = [
  ["50% 50%", "Centro"],
  ["50% 25%", "Arriba"],
  ["50% 75%", "Abajo"],
  ["25% 50%", "Izquierda"],
  ["75% 50%", "Derecha"],
];

/** Las fotos originales del sitio están guardadas como ruta (assets/...); las subidas, como URL. */
export const fotoCategoria = (u: string | null | undefined) => (!u ? null : /^https?:\/\//.test(u) ? u : SITIO + u.replace(/^\//, ""));
const urlFoto = fotoCategoria;

function Interruptor({ on, onChange, disabled, titulo, detalle }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; titulo: string; detalle: string }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 rounded-xl border border-slate-200 px-3.5 py-3">
      <span>
        <span className="block text-sm font-medium text-slate-800">{titulo}</span>
        <span className="block text-xs text-slate-500">{detalle}</span>
      </span>
      <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-[var(--brand)]" checked={on} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
    </label>
  );
}

export function MarketCategoria({ categoria, onClose, onCambio }: {
  categoria: Categoria;
  onClose: () => void;
  onCambio: (c: Categoria) => void;
}) {
  const [c, setC] = useState(categoria);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [orden, setOrden] = useState(String(categoria.orden_web ?? 0));
  const archivo = useRef<HTMLInputElement>(null);
  const esSub = !!c.parent_id;
  const foto = urlFoto(c.foto_url);
  const pos = c.foto_pos ?? "50% 50%";

  async function hacer(fn: () => Promise<Partial<Categoria>>) {
    setOcupado(true);
    setError(null);
    try {
      const cambios = await fn();
      const nueva = { ...c, ...cambios };
      setC(nueva);
      invalidar("/api/inventario/categorias");
      onCambio(nueva);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setOcupado(false);
    }
  }
  const guardar = (b: Partial<Categoria>) =>
    hacer(async () => {
      await apiFetch(`/api/inventario/categorias/${c.id}`, { method: "PATCH", body: JSON.stringify(b) });
      return b;
    });
  const subir = (f: File | undefined) => {
    if (!f) return;
    const form = new FormData();
    form.append("file", f);
    void hacer(() => apiForm<{ foto_url: string; foto_path: string }>(`/api/inventario/categorias/${c.id}/foto`, form));
  };
  const quitar = () => {
    if (!window.confirm("¿Quitar la foto de la categoría?")) return;
    void hacer(async () => {
      await apiFetch(`/api/inventario/categorias/${c.id}/foto`, { method: "DELETE" });
      return { foto_url: null, foto_path: null };
    });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div className="max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:max-w-lg sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-start justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">Neura Market</p>
            <h2 className="text-lg font-semibold text-slate-900">{c.nombre}</h2>
            {c.slug_web ? <p className="text-xs text-slate-400">En la web: …/{c.slug_web}</p> : null}
          </div>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"><X className="h-5 w-5" /></button>
        </div>

        {error ? <p className="mb-3 rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}

        <div className="space-y-3">
          {!esSub ? (
            <div>
              <div className="relative h-40 overflow-hidden rounded-xl bg-gradient-to-br from-[#00244A] to-[#1F6FD1]">
                {foto ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={foto} alt={c.nombre} className="h-full w-full object-cover" style={{ objectPosition: pos }} />
                ) : (
                  <span className="absolute inset-0 flex items-center justify-center px-4 text-center text-sm text-white/80">Sin foto: la web muestra el fondo de marca</span>
                )}
                {ocupado ? <span className="absolute inset-0 flex items-center justify-center bg-white/60"><Loader2 className="h-5 w-5 animate-spin text-slate-600" /></span> : null}
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                <input ref={archivo} type="file" accept="image/jpeg,image/png,image/webp" className="hidden"
                  onChange={(e) => { subir(e.target.files?.[0]); e.target.value = ""; }} />
                <button type="button" disabled={ocupado} onClick={() => archivo.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold text-white disabled:opacity-50" style={{ backgroundColor: TEAL }}>
                  <ImagePlus className="h-4 w-4" /> {foto ? "Cambiar foto" : "Agregar foto"}
                </button>
                {foto ? (
                  <>
                    <select value={pos} disabled={ocupado} onChange={(e) => void guardar({ foto_pos: e.target.value })}
                      className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-slate-700" aria-label="Encuadre de la foto">
                      {ENCUADRES.some(([v]) => v === pos) ? null : <option value={pos}>Encuadre actual</option>}
                      {ENCUADRES.map(([v, l]) => <option key={v} value={v}>Encuadre: {l}</option>)}
                    </select>
                    <button type="button" disabled={ocupado} onClick={quitar} className="rounded-lg px-2 py-1.5 text-rose-600 hover:bg-rose-50 disabled:opacity-50">Quitar</button>
                  </>
                ) : null}
              </div>
              <p className="mt-1 text-[11px] text-slate-400">JPG, PNG o WebP, hasta 5 MB. Mejor horizontal (por ejemplo 1200 × 800).</p>
            </div>
          ) : null}

          <Interruptor
            on={c.en_web !== false}
            disabled={ocupado}
            onChange={(v) => void guardar({ en_web: v })}
            titulo="Se ve en la web"
            detalle={esSub ? "Aparece dentro de su categoría en Neura Market." : "Aparece en el menú de categorías y en el catálogo de Neura Market."}
          />
          {!esSub ? (
            <Interruptor
              on={!!c.en_inicio}
              disabled={ocupado || c.en_web === false}
              onChange={(v) => void guardar({ en_inicio: v })}
              titulo="Destacada en el inicio"
              detalle="Sale en la barra de arriba y en las tarjetas grandes de la portada."
            />
          ) : null}
          <label className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 px-3.5 py-3">
            <span>
              <span className="block text-sm font-medium text-slate-800">Orden en la web</span>
              <span className="block text-xs text-slate-500">Las de número más bajo van primero.</span>
            </span>
            <input type="number" min={0} max={9999} value={orden} disabled={ocupado}
              onChange={(e) => setOrden(e.target.value)}
              onBlur={() => { const n = Number(orden); if (Number.isInteger(n) && n !== (c.orden_web ?? 0)) void guardar({ orden_web: n }); }}
              className="w-20 rounded-lg border border-slate-200 px-2 py-1.5 text-right text-sm" />
          </label>
          {!c.activo ? <p className="text-xs text-amber-700">Esta categoría está desactivada: no se ve en la web aunque esté marcada.</p> : null}
        </div>
      </div>
    </div>
  );
}
