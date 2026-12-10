"use client";

/**
 * Modal con línea de tiempo (Gestión Clientes): título "X · Cliente", subtítulo con botón
 * Actualizar, y los movimientos agrupados por día con un punto sobre la línea vertical.
 * Lo comparten "Historial cliente" y "Gastos asociados" para que se vean iguales.
 */
import { CapaModal, ALTO_MAX_MODAL } from "@/erp2/components/CapaModal";

const TZ = "America/Asuncion";

/** Clave de día (YYYY-MM-DD) en hora de Paraguay, para agrupar. */
export function claveDia(iso: string): string {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(iso)); }
  catch { return (iso ?? "").slice(0, 10); }
}
/** "28 de octubre de 2026" (hora de Paraguay). */
export function diaLargo(iso: string): string {
  try { return new Intl.DateTimeFormat("es-PY", { timeZone: TZ, day: "numeric", month: "long", year: "numeric" }).format(new Date(iso)); }
  catch { return (iso ?? "").slice(0, 10); }
}
/** "13:03" (hora de Paraguay). */
export function horaCorta(iso: string): string {
  try { return new Intl.DateTimeFormat("es-PY", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso)); }
  catch { return ""; }
}

/** Agrupa por día manteniendo el orden en que llegan los elementos. */
export function agruparPorDia<T>(items: T[], fecha: (t: T) => string): { dia: string; titulo: string; items: T[] }[] {
  const grupos: { dia: string; titulo: string; items: T[] }[] = [];
  for (const it of items) {
    const f = fecha(it);
    const k = claveDia(f);
    const ultimo = grupos[grupos.length - 1];
    if (ultimo && ultimo.dia === k) ultimo.items.push(it);
    else grupos.push({ dia: k, titulo: diaLargo(f), items: [it] });
  }
  return grupos;
}

export function LineaTiempoModal({
  titulo, clienteNombre, subtitulo, extra, cargando, error, vacio, onActualizar, onClose, children, z = "z-[110]",
}: {
  /** Capa del modal (por si se abre encima de otro modal). */
  z?: string;
  titulo: string;
  clienteNombre: string;
  subtitulo: string;
  /** Dato corto a la derecha del subtítulo (ej. un total). */
  extra?: React.ReactNode;
  cargando: boolean;
  error: string | null;
  /** Texto a mostrar cuando no hay nada (null = hay contenido). */
  vacio: string | null;
  onActualizar: () => void;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <CapaModal onClose={onClose} z={z}>
      <div className={`flex w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl ring-1 ring-black/5 ${ALTO_MAX_MODAL}`}>
        <div className="flex shrink-0 items-center justify-between gap-3 border-b border-slate-100 px-6 py-4">
          <h3 className="min-w-0 truncate text-base font-semibold text-slate-900">{titulo} · {clienteNombre}</h3>
          <button type="button" onClick={onClose} aria-label="Cerrar" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-400 transition hover:bg-slate-100 hover:text-slate-700">
            <svg className="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round"><path d="M18 6 6 18M6 6l12 12" /></svg>
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-baseline gap-3">
              <h4 className="text-[15px] font-semibold text-slate-800">{subtitulo}</h4>
              {extra ? <span className="truncate text-xs text-slate-500">{extra}</span> : null}
            </div>
            <button type="button" onClick={onActualizar} disabled={cargando}
              className="shrink-0 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-sm font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-50">
              {cargando ? "Actualizando…" : "Actualizar"}
            </button>
          </div>

          {error ? <p className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700">{error}</p> : null}
          {!error && cargando && vacio ? <p className="text-sm text-slate-400">Cargando…</p> : null}
          {!error && !cargando && vacio ? <p className="text-sm text-slate-500">{vacio}</p> : null}
          {!error && !vacio ? children : null}
        </div>
      </div>
    </CapaModal>
  );
}

/** Un día de la línea de tiempo: encabezado en mayúsculas + sus tarjetas sobre la línea. */
export function GrupoDia({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="mb-5 last:mb-0">
      <p className="mb-2 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">{titulo}</p>
      <ol className="ml-1.5 space-y-2.5 border-l border-slate-200 pl-5">{children}</ol>
    </section>
  );
}

/** Tarjeta de un movimiento: punto sobre la línea, etiqueta, hora a la derecha y el contenido. */
export function TarjetaLinea({
  etiqueta, etiquetaCls, punto = "bg-emerald-200", hora, derecha, onClick, children,
}: {
  etiqueta: string;
  etiquetaCls: string;
  /** Color del punto sobre la línea. */
  punto?: string;
  hora: string;
  /** Dato destacado a la derecha, junto a la hora (ej. un monto). */
  derecha?: React.ReactNode;
  onClick?: () => void;
  children?: React.ReactNode;
}) {
  const cuerpo = (
    <>
      <div className="flex items-start justify-between gap-3">
        <span className={`inline-flex rounded-full px-2.5 py-0.5 text-xs font-semibold ${etiquetaCls}`}>{etiqueta}</span>
        <div className="flex shrink-0 items-baseline gap-3">
          {derecha}
          <span className="text-xs tabular-nums text-slate-400">{hora}</span>
        </div>
      </div>
      {children ? <div className="mt-2 space-y-1 text-sm text-slate-700">{children}</div> : null}
    </>
  );
  const caja = "block w-full rounded-xl border border-slate-200 bg-white px-4 py-3 text-left shadow-sm";
  return (
    <li className="relative">
      <span className={`absolute -left-[26.5px] top-4 h-3 w-3 rounded-full ring-4 ring-white ${punto}`} aria-hidden />
      {onClick
        ? <button type="button" onClick={onClick} className={`${caja} transition hover:border-[#4FAEB2]/50 hover:bg-[#4FAEB2]/[0.04]`}>{cuerpo}</button>
        : <div className={caja}>{cuerpo}</div>}
    </li>
  );
}

/** Renglón "Etiqueta:  valor" dentro de una tarjeta. */
export function DatoLinea({ l, children }: { l: string; children: React.ReactNode }) {
  return (
    <p className="text-sm">
      <span className="mr-2 text-slate-400">{l}:</span>
      <span className="text-slate-700">{children}</span>
    </p>
  );
}
