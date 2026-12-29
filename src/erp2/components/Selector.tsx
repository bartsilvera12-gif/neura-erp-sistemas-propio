"use client";

/**
 * Selector desplegable propio (reemplaza al <select> del navegador): lista con el mismo
 * estilo del sistema, la opción elegida tildada, buscador cuando hay muchas opciones y
 * manejo completo con teclado (flechas, Enter, Escape).
 */
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";

export type OpcionSelector = { valor: string; texto: string; detalle?: string };

const sinTildes = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

export function Selector({
  valor, opciones, onChange, id, etiqueta, vacio = "Elegí una opción", buscarDesde = 8,
}: {
  valor: string;
  opciones: OpcionSelector[];
  onChange: (valor: string) => void;
  id?: string;
  /** Nombre del campo para lectores de pantalla. */
  etiqueta: string;
  /** Texto cuando el valor no coincide con ninguna opción. */
  vacio?: string;
  /** A partir de cuántas opciones aparece el buscador. */
  buscarDesde?: number;
}) {
  const [abierto, setAbierto] = useState(false);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const caja = useRef<HTMLDivElement>(null);
  const boton = useRef<HTMLButtonElement>(null);
  const lista = useRef<HTMLDivElement>(null);
  const idLista = useId();
  const conBuscador = opciones.length >= buscarDesde;

  const visibles = useMemo(() => {
    const palabras = sinTildes(q).split(/\s+/).filter(Boolean);
    return palabras.length ? opciones.filter((o) => palabras.every((p) => sinTildes(`${o.texto} ${o.detalle ?? ""}`).includes(p))) : opciones;
  }, [q, opciones]);
  const actual = opciones.find((o) => o.valor === valor);
  const marcado = Math.min(sel, Math.max(visibles.length - 1, 0));

  const abrir = () => {
    setQ("");
    setSel(Math.max(opciones.findIndex((o) => o.valor === valor), 0));
    setAbierto(true);
  };
  const cerrar = (devolverFoco = true) => {
    setAbierto(false);
    if (devolverFoco) boton.current?.focus();
  };
  const elegir = (o: OpcionSelector) => {
    onChange(o.valor);
    cerrar();
  };

  // Cierra al tocar fuera.
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierto(false); };
    document.addEventListener("mousedown", fuera);
    return () => document.removeEventListener("mousedown", fuera);
  }, [abierto]);
  // La opción marcada siempre a la vista.
  useEffect(() => {
    if (abierto) lista.current?.querySelector<HTMLElement>(`[data-i="${marcado}"]`)?.scrollIntoView({ block: "nearest" });
  }, [abierto, marcado]);

  const tecla = (e: React.KeyboardEvent) => {
    if (!abierto) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) { e.preventDefault(); abrir(); }
      return;
    }
    if (e.key === "Escape") { e.preventDefault(); cerrar(); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setSel(Math.min(marcado + 1, visibles.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setSel(Math.max(marcado - 1, 0)); }
    else if (e.key === "Home") { e.preventDefault(); setSel(0); }
    else if (e.key === "End") { e.preventDefault(); setSel(visibles.length - 1); }
    else if (e.key === "Enter") { e.preventDefault(); if (visibles[marcado]) elegir(visibles[marcado]); }
    else if (e.key === "Tab") cerrar(false);
  };

  return (
    <div ref={caja} className="relative" onKeyDown={tecla}>
      <button ref={boton} id={id} type="button" role="combobox" aria-haspopup="listbox" aria-expanded={abierto} aria-controls={idLista} aria-label={etiqueta}
        onClick={() => (abierto ? cerrar() : abrir())}
        className={`flex w-full items-center justify-between gap-2 rounded-xl border bg-white px-3 py-2.5 text-left text-sm outline-none transition focus-visible:border-[var(--brand)] focus-visible:ring-2 focus-visible:ring-[var(--brand)]/15 ${abierto ? "border-[var(--brand)] ring-2 ring-[var(--brand)]/15" : "border-slate-200 hover:border-slate-300"}`}>
        <span className={`min-w-0 truncate ${actual ? "font-medium text-slate-800" : "text-slate-400"}`}>{actual?.texto ?? vacio}</span>
        <ChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${abierto ? "rotate-180" : ""}`} />
      </button>

      {abierto ? (
        <div className="absolute left-0 right-0 z-40 mt-1.5 min-w-[15rem] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xl">
          {conBuscador ? (
            <div className="relative border-b border-slate-100 p-2">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setSel(0); }} placeholder="Buscar…" aria-label={`Buscar en ${etiqueta}`} autoComplete="off"
                className="w-full rounded-lg bg-slate-50 py-2 pl-8 pr-2 text-sm outline-none focus:bg-slate-100" />
            </div>
          ) : null}
          <div ref={lista} id={idLista} role="listbox" aria-label={etiqueta} className="max-h-64 overflow-auto p-1.5">
            {visibles.length === 0 ? <p className="px-3 py-3 text-sm text-slate-500">No hay ninguna opción con “{q.trim()}”.</p> : null}
            {visibles.map((o, i) => {
              const elegida = o.valor === valor;
              return (
                <button key={o.valor} type="button" role="option" aria-selected={elegida} data-i={i} tabIndex={-1}
                  onMouseEnter={() => setSel(i)} onClick={() => elegir(o)}
                  className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm ${i === marcado ? "bg-slate-100" : ""}`}>
                  <span className="min-w-0 flex-1">
                    <span className={`block truncate ${elegida ? "font-semibold text-slate-900" : "text-slate-700"}`}>{o.texto}</span>
                    {o.detalle ? <span className="block truncate text-xs text-slate-400">{o.detalle}</span> : null}
                  </span>
                  {elegida ? <Check className="h-4 w-4 shrink-0 text-[var(--brand)]" /> : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
