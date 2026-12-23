"use client";

import { useState } from "react";
import { Package } from "lucide-react";

/** Miniatura de un producto en Pedidos. Sin foto (o si no carga) muestra un ícono. */
export function FotoProducto({ src, alt, size = 40 }: { src: string | null | undefined; alt: string; size?: number }) {
  const [fallo, setFallo] = useState(false);
  const caja = "shrink-0 overflow-hidden rounded-lg border border-slate-200 bg-white";
  if (!src || fallo) {
    return (
      <span className={`${caja} flex items-center justify-center bg-slate-50 text-slate-300`} style={{ width: size, height: size }}>
        <Package style={{ width: size * 0.45, height: size * 0.45 }} />
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading="lazy"
      onError={() => setFallo(true)}
      className={`${caja} object-contain`}
      style={{ width: size, height: size }}
    />
  );
}
