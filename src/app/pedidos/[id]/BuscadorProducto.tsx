"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api/fetch-with-supabase-session";

export interface ProductoHit {
  id: string;
  nombre: string;
  sku: string;
  precio_venta: number;
  stock_actual: number;
  unidad_medida: string;
  imagen_url: string | null;
}

interface Props {
  value: string; // descripcion actual
  productoId: string | null;
  disabled?: boolean;
  placeholder?: string;
  onPickProducto: (p: ProductoHit) => void;
  onChangeTextoLibre: (v: string) => void;
}

const INPUT =
  "w-full rounded-md border border-slate-200 bg-white px-3 py-1.5 text-sm text-slate-700 placeholder:text-slate-400 focus:border-slate-400 focus:outline-none focus:ring-1 focus:ring-slate-300 disabled:bg-slate-50 disabled:text-slate-500";

export default function BuscadorProducto({
  value,
  productoId,
  disabled,
  placeholder,
  onPickProducto,
  onChangeTextoLibre,
}: Props) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<ProductoHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const boxRef = useRef<HTMLDivElement | null>(null);

  // cerrar con click afuera
  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (!boxRef.current) return;
      if (!boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const buscar = useCallback(async (term: string) => {
    setLoading(true);
    try {
      const res = await apiFetch(
        `/api/productos/search?q=${encodeURIComponent(term)}&limit=15`
      );
      const j = (await res.json()) as {
        success?: boolean;
        data?: { items?: ProductoHit[] };
      };
      setHits(j?.data?.items ?? []);
      setHighlight(0);
    } catch {
      setHits([]);
    } finally {
      setLoading(false);
    }
  }, []);

  // debounce
  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => void buscar(q), 180);
    return () => clearTimeout(t);
  }, [q, open, buscar]);

  const abrir = () => {
    if (disabled) return;
    setQ(productoId ? "" : value);
    setOpen(true);
  };

  const elegir = (p: ProductoHit) => {
    onPickProducto(p);
    setOpen(false);
    setQ("");
  };

  const fmt = (n: number) => Math.round(n).toLocaleString("es-PY");

  return (
    <div ref={boxRef} className="relative">
      <input
        className={INPUT}
        value={productoId ? value : open ? q : value}
        placeholder={placeholder ?? "Buscá por nombre, SKU o código de barras…"}
        disabled={disabled}
        onFocus={abrir}
        onChange={(e) => {
          const v = e.target.value;
          if (productoId) {
            // escribir desvincula el producto y vuelve a texto libre
            onChangeTextoLibre(v);
          } else {
            onChangeTextoLibre(v);
            setQ(v);
            setOpen(true);
          }
        }}
        onKeyDown={(e) => {
          if (!open) return;
          if (e.key === "ArrowDown") {
            e.preventDefault();
            setHighlight((h) => Math.min(hits.length - 1, h + 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setHighlight((h) => Math.max(0, h - 1));
          } else if (e.key === "Enter" && hits[highlight]) {
            e.preventDefault();
            elegir(hits[highlight]);
          } else if (e.key === "Escape") {
            setOpen(false);
          }
        }}
      />
      {productoId ? (
        <span className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700 ring-1 ring-emerald-200">
          vinculado
        </span>
      ) : null}
      {open && !disabled ? (
        <div className="absolute z-40 mt-1 w-[480px] max-w-[90vw] rounded-md border border-slate-200 bg-white shadow-lg">
          <div className="max-h-72 overflow-auto">
            {loading ? (
              <div className="px-3 py-2 text-xs text-slate-500">Buscando…</div>
            ) : hits.length === 0 ? (
              <div className="px-3 py-2 text-xs text-slate-500">
                Sin resultados. Podés dejar el texto libre y continuar.
              </div>
            ) : (
              hits.map((h, idx) => (
                <button
                  key={h.id}
                  type="button"
                  onMouseEnter={() => setHighlight(idx)}
                  onClick={() => elegir(h)}
                  className={`flex w-full items-center gap-2 px-2 py-1.5 text-left hover:bg-slate-50 ${
                    idx === highlight ? "bg-slate-50" : ""
                  }`}
                >
                  {h.imagen_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={h.imagen_url}
                      alt=""
                      className="h-8 w-8 flex-shrink-0 rounded object-cover bg-slate-100"
                    />
                  ) : (
                    <div className="h-8 w-8 flex-shrink-0 rounded bg-slate-100" />
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm text-slate-800">{h.nombre}</div>
                    <div className="text-[11px] text-slate-500">
                      {h.sku ? `SKU ${h.sku}` : "sin SKU"} · stock {fmt(h.stock_actual)}{" "}
                      {h.unidad_medida ?? ""}
                    </div>
                  </div>
                  <div className="text-right text-xs tabular-nums text-slate-700">
                    {fmt(h.precio_venta)}
                  </div>
                </button>
              ))
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
